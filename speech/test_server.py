"""Run with: python -m unittest. The speech engine is a stub, so only numpy is needed."""
import http.client
import io
import json
import sys
import threading
import unittest
import wave
from http.server import ThreadingHTTPServer
from unittest import mock

import numpy as np

sys.modules["kokoro_onnx"] = mock.MagicMock()
import accent  # noqa: E402
import server  # noqa: E402


class SpeechTest(unittest.TestCase):
    def setUp(self) -> None:
        self.gate = threading.Event()  # Holds the engine busy until set.
        self.gate.set()
        self.working = threading.Event()

        def create(*_args: object, **_options: object) -> tuple:
            self.working.set()
            self.gate.wait(10)
            return np.zeros(2400, dtype=np.float32), 24_000

        self.engine = mock.Mock()
        self.engine.create.side_effect = create
        self.engine.tokenizer.phonemize.side_effect = lambda text, _language: text
        patch = mock.patch.object(server, "engine", self.engine, create=True)
        patch.start()
        self.addCleanup(patch.stop)
        server.speak.cache_clear()
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def say(self, text: str) -> tuple[int, bytes]:
        connection = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=10)
        try:
            connection.request("POST", "/speak", json.dumps({"text": text}))
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()

    def test_returns_a_wav_and_remembers_it(self) -> None:
        status, body = self.say("Hello there")
        self.assertEqual(status, 200)
        with wave.open(io.BytesIO(body)) as f:
            self.assertEqual((f.getframerate(), f.getnframes()), (24_000, 2400))
        self.assertEqual(self.say("Hello there"), (200, body))
        self.assertEqual(self.engine.create.call_count, 1)

    def test_bad_text_is_refused(self) -> None:
        self.assertEqual(self.say("")[0], 400)
        self.assertEqual(self.say("a" * 401)[0], 400)

    def test_an_engine_error_does_not_stop_the_server(self) -> None:
        works = self.engine.create.side_effect
        self.engine.create.side_effect = RuntimeError("no")
        self.assertEqual(self.say("One")[0], 500)
        self.engine.create.side_effect = works
        self.assertEqual(self.say("One")[0], 200)

    def test_busy_engine_refuses_new_words_but_serves_remembered_ones(self) -> None:
        self.assertEqual(self.say("Known")[0], 200)
        self.working.clear()
        self.gate.clear()
        first = threading.Thread(target=self.say, args=("Slow",))
        first.start()
        self.assertTrue(self.working.wait(5))
        with mock.patch.object(server, "MAX_WAIT", 0.1):
            for number in range(server.MAX_WAITING + 3):
                self.assertEqual(self.say(f"New {number}"), (503, b"busy"))
        self.assertEqual(self.say("Known")[0], 200)
        self.gate.set()
        first.join(5)
        self.assertEqual(self.say("New 0")[0], 200)

    def test_a_full_queue_is_refused_without_waiting(self) -> None:
        self.gate.clear()
        with mock.patch.object(server, "places", threading.BoundedSemaphore(1)):
            first = threading.Thread(target=self.say, args=("Slow",))
            first.start()
            self.assertTrue(self.working.wait(5))
            self.assertEqual(self.say("New")[0], 503)
            self.gate.set()
            first.join(5)

    def test_waits_end_before_the_website_gives_up(self) -> None:
        self.assertLess(server.MAX_WAIT, 15)

    def test_cannot_is_never_clipped(self) -> None:
        heard: list[str] = []
        accent.phonemes("I can\u2019t", lambda text, _language: heard.append(text) or text)
        self.assertEqual(heard, ["I cannot"])


if __name__ == "__main__":
    unittest.main()
