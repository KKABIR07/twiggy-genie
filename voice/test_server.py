"""Run with: python -m unittest. The speech engines are stubs, so only numpy is needed."""
import http.client
import io
import json
import subprocess
import sys
import threading
import unittest
import wave
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

for engine in ("onnx_asr", "onnxruntime", "sherpa_onnx"):
    sys.modules[engine] = mock.MagicMock()
import server  # noqa: E402

SLEEP = [sys.executable, "-c", "import time; time.sleep(60)"]


def wav(seconds: float = 1.0, rate: int = server.RATE) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(b"\0\0" * int(seconds * rate))
    return out.getvalue()


class VoiceTest(unittest.TestCase):
    def setUp(self) -> None:
        self.chances = {"en": 0.9}
        self.gate = threading.Event()  # Holds the engine busy until set.
        self.gate.set()
        self.working = threading.Event()

        def ask(url: str, _wav: bytes, **_fields: str) -> dict:
            self.working.set()
            self.gate.wait(10)
            return {"language_probabilities": self.chances} if url == "tiny" else {"text": " one dosa "}

        hindi = mock.Mock(**{"recognize.return_value": "नमस्ते"})
        bengali = mock.Mock(**{"is_ready.return_value": False, "get_result.return_value": "হ্যাঁ"})
        for name, value in {"TINY": "tiny", "SMALL": "small", "HINDI": hindi, "BENGALI": bengali,
                            "ask_whisper": ask, "children": []}.items():
            patch = mock.patch.object(server, name, value, create=True)
            patch.start()
            self.addCleanup(patch.stop)
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def call(self, method: str, path: str, body: bytes | None = None) -> tuple[int, dict]:
        connection = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=10)
        try:
            connection.request(method, path, body)
            response = connection.getresponse()
            return response.status, json.load(response)
        finally:
            connection.close()

    def test_each_language_goes_to_its_engine(self) -> None:
        for code, text in {"en": "one dosa", "ur": "नमस्ते", "bn": "হ্যাঁ"}.items():
            self.chances = {code: 0.9}
            language = {"ur": "hi"}.get(code, code)
            self.assertEqual(self.call("POST", "/hear?before=", wav()), (200, {"language": language, "text": text}))

    def test_bad_recordings_are_refused(self) -> None:
        self.assertEqual(self.call("POST", "/hear", b"x" * 100)[0], 400)
        self.assertEqual(self.call("POST", "/hear", wav(rate=8000))[0], 400)
        self.assertEqual(self.call("POST", "/other", wav())[0], 400)

    def test_health_follows_the_children(self) -> None:
        child = subprocess.Popen(SLEEP)
        self.addCleanup(child.kill)
        server.children.append(child)
        self.assertEqual(self.call("GET", "/")[0], 200)
        child.kill()
        child.wait()
        self.assertEqual(self.call("GET", "/")[0], 503)

    def test_process_exits_when_a_child_dies(self) -> None:
        code = ("import subprocess, sys, threading, time\nfrom unittest import mock\n"
                "for m in ('onnx_asr', 'onnxruntime', 'sherpa_onnx'): sys.modules[m] = mock.MagicMock()\n"
                "import server\nchild = subprocess.Popen([sys.executable, '-c', 'pass'])\n"
                "threading.Thread(target=server.exit_with, args=(child,), daemon=True).start()\ntime.sleep(30)")
        done = subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).parent, timeout=20, capture_output=True)
        self.assertEqual(done.returncode, 1)

    def test_a_child_that_cannot_start_fails_at_once(self) -> None:
        with mock.patch.object(server.subprocess, "Popen", return_value=mock.Mock(**{"poll.return_value": 1})):
            with self.assertRaises(RuntimeError):
                server.whisper(1, "missing.bin")

    def test_waiting_too_long_is_busy_and_the_place_is_freed(self) -> None:
        self.gate.clear()
        first = threading.Thread(target=self.call, args=("POST", "/hear", wav()))
        first.start()
        self.assertTrue(self.working.wait(5))
        with mock.patch.object(server, "MAX_WAIT", 0.1):
            for _ in range(server.MAX_WAITING + 3):
                self.assertEqual(self.call("POST", "/hear", wav()), (503, {"error": "busy"}))
        self.gate.set()
        first.join(5)
        self.assertEqual(self.call("POST", "/hear", wav())[0], 200)

    def test_a_full_queue_is_refused_without_waiting(self) -> None:
        self.gate.clear()
        with mock.patch.object(server, "places", threading.BoundedSemaphore(1)):
            first = threading.Thread(target=self.call, args=("POST", "/hear", wav()))
            first.start()
            self.assertTrue(self.working.wait(5))
            self.assertEqual(self.call("POST", "/hear", wav())[0], 503)
            self.gate.set()
            first.join(5)

    def test_waits_end_before_the_website_gives_up(self) -> None:
        self.assertLess(server.MAX_WAIT, 20)


if __name__ == "__main__":
    unittest.main()
