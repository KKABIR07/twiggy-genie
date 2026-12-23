"""Writes down speech in English, Hindi or Bengali.

POST /hear?before=hi with a 16 kHz mono WAV returns {"language": "hi", "text": "..."}.
`before` is the language of the last message; it settles very short or unclear recordings.
"""
import io
import json
import os
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import uuid
import wave
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnx_asr
import onnxruntime
import sherpa_onnx

THREADS = 4
RATE = 16_000
MAX_BYTES = 44 + RATE * 2 * 22
# The website gives up after 20 seconds, so a request starts within 12 or not at all.
MAX_WAIT = 12
MAX_WAITING = 6
# Close relatives that the language check confuses with the three we support.
FAMILY = {"en": "en", "hi": "hi", "ur": "hi", "ne": "hi", "pa": "hi", "mr": "hi", "sa": "hi", "bn": "bn", "as": "bn"}
# Nudges English spelling of dish names. Sometimes repeated by the model, so it must never
# contain a yes, an allergy, a price or a quantity.
ENGLISH_STYLE = "Looking at Indian food on Twiggy: paneer, biryani, dosa, thali, idli, curry."


children: list[subprocess.Popen] = []


def whisper(port: int, model: str) -> str:
    child = subprocess.Popen(
        ["whisper-server", "--model", model, "--host", "127.0.0.1", "--port", str(port), "--threads", str(THREADS)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    children.append(child)
    url = f"http://127.0.0.1:{port}"
    for _ in range(120):
        if child.poll() is not None:
            break
        try:
            urllib.request.urlopen(url, timeout=2).read()
            return url
        except OSError:
            time.sleep(0.25)
    raise RuntimeError(f"{model} did not start")


def exit_with(child: subprocess.Popen) -> None:
    """Without whisper nothing works, so stop everything and let Docker start afresh."""
    code = child.wait()
    print(f"whisper stopped with code {code}, exiting", flush=True)
    os._exit(1)


def ask_whisper(url: str, wav: bytes, **fields: str) -> dict:
    mark = uuid.uuid4().hex
    fields = {"response_format": "verbose_json", "temperature": "0", "temperature_inc": "0", **fields}
    parts = [f'--{mark}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts.append(f'--{mark}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n\r\n'.encode() + wav)
    parts.append(f"\r\n--{mark}--\r\n".encode())
    request = urllib.request.Request(
        url + "/inference", b"".join(parts), {"Content-Type": f"multipart/form-data; boundary={mark}"})
    return json.load(urllib.request.urlopen(request, timeout=15))


def load() -> None:
    global TINY, SMALL, HINDI, BENGALI
    TINY = whisper(8081, "/models/tiny.bin")
    SMALL = whisper(8082, "/models/small.bin")
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = THREADS
    HINDI = onnx_asr.load_model("nemo-conformer-ctc", "/models/hi", quantization="int8", sess_options=options)
    BENGALI = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens="/models/bn/tokens.txt", encoder="/models/bn/encoder.onnx", decoder="/models/bn/decoder.onnx",
        joiner="/models/bn/joiner.onnx", num_threads=THREADS)


one_at_a_time = threading.Lock()
places = threading.BoundedSemaphore(1 + MAX_WAITING)


class Busy(Exception):
    """Too many people are asking at once."""


@contextmanager
def turn():
    """Waits for the engine, but never so long that the website has already given up."""
    if not places.acquire(blocking=False):
        raise Busy
    try:
        if not one_at_a_time.acquire(timeout=MAX_WAIT):
            raise Busy
        try:
            yield
        finally:
            one_at_a_time.release()
    finally:
        places.release()


def language_of(wav: bytes, seconds: float, before: str) -> str:
    chances = ask_whisper(TINY, wav, language="auto", detect_language="true").get("language_probabilities") or {}
    score = {"en": 0.0, "hi": 0.0, "bn": 0.0}
    for code, chance in chances.items():
        if code in FAMILY:
            score[FAMILY[code]] += chance
    if before in score:
        # One short word says little about its language, so then the conversation decides more.
        score[before] = (score[before] + 0.05) * (3 if seconds < 1.5 else 1.4)
    return max(score, key=score.get) if sum(score.values()) > 0.05 else "en"


def hear(wav: bytes, before: str) -> dict:
    with wave.open(io.BytesIO(wav)) as f:
        if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("needs 16 kHz mono 16-bit WAV")
        samples = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float32) / 32768
    seconds = len(samples) / RATE
    if seconds < 0.2:
        return {"language": before or "en", "text": ""}
    with turn():
        language = language_of(wav, seconds, before)
        if language == "hi":
            text = HINDI.recognize(samples, sample_rate=RATE)
        elif language == "bn":
            stream = BENGALI.create_stream()
            stream.accept_waveform(RATE, samples)
            stream.accept_waveform(RATE, np.zeros(RATE * 6 // 10, dtype=np.float32))
            stream.input_finished()
            while BENGALI.is_ready(stream):
                BENGALI.decode_stream(stream)
            text = BENGALI.get_result(stream)
        else:
            # Whisper looks at 30 seconds by default. Looking only as far as needed is much faster.
            window = min(1500, max(512, int(seconds * 60) + 1))
            text = ask_whisper(SMALL, wav, language="en", audio_ctx=str(window), prompt=ENGLISH_STYLE)["text"]
    return {"language": language, "text": text.strip()}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def reply(self, status: int, body: dict) -> None:
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if all(child.poll() is None for child in children):
            self.reply(200, {"status": "ok"})
        else:
            self.reply(503, {"status": "whisper stopped"})

    def do_POST(self) -> None:
        url = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if url.path != "/hear" or not 44 < length <= MAX_BYTES:
            self.close_connection = True
            return self.reply(400, {"error": "bad request"})
        before = urllib.parse.parse_qs(url.query).get("before", [""])[0]
        try:
            self.reply(200, hear(self.rfile.read(length), before))
        except (ValueError, wave.Error, EOFError) as error:
            self.reply(400, {"error": str(error)})
        except Busy:
            self.reply(503, {"error": "busy"})
        except ConnectionError:  # The website stopped listening, or whisper died and we are about to exit.
            self.close_connection = True
        except Exception as error:  # Keep serving; the site asks the user to type instead.
            print("could not transcribe:", repr(error))
            self.reply(500, {"error": "failed"})

    def log_message(self, *_args) -> None:
        """What people say is personal, so nothing about it is logged."""


if __name__ == "__main__":
    load()
    for whisper_server in children:
        threading.Thread(target=exit_with, args=(whisper_server,), daemon=True).start()
    print("ready")
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
