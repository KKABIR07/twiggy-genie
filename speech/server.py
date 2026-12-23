"""Turns short text into speech. POST /speak {"text": "..."} returns a WAV file."""
import io
import json
import re
import threading
import wave
from contextlib import contextmanager
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from kokoro_onnx import Kokoro

from accent import phonemes

VOICE = "hf_alpha"  # Indian woman
SPEED = 1.05
MAX_CHARS = 400
# The website gives up after 15 seconds, so a request starts within 10 or not at all.
MAX_WAIT = 10
# One reply is several phrases, all asked for at once.
MAX_WAITING = 16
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


@lru_cache(maxsize=200)
def speak(text: str) -> bytes:
    with turn():
        if re.search(r"[\u0980-\u09FF]", text):
            # Same Indian woman, given Bengali sounds.
            sounds = engine.tokenizer.phonemize(text, "bn")
            samples, rate = engine.create(sounds, voice=VOICE, speed=0.98, is_phonemes=True)
        elif re.search(r"[\u0900-\u097F]", text):
            samples, rate = engine.create(text, voice=VOICE, speed=SPEED, lang="hi")
        else:
            sounds = phonemes(text, engine.tokenizer.phonemize)
            samples, rate = engine.create(sounds, voice=VOICE, speed=SPEED, is_phonemes=True)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def reply(self, status: int, kind: str, body: bytes) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        self.reply(200, "text/plain", b"ok")

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", 0))
            if self.path != "/speak" or not 0 < length <= 10_000:
                raise ValueError("bad request")
            text = " ".join(str(json.loads(self.rfile.read(length))["text"]).split())
            if not text or len(text) > MAX_CHARS:
                raise ValueError("text must be 1 to 400 characters")
        except (ValueError, KeyError, TypeError) as error:
            self.close_connection = True
            return self.reply(400, "text/plain", str(error).encode())
        try:
            self.reply(200, "audio/wav", speak(text))
        except Busy:
            self.reply(503, "text/plain", b"busy")
        except ConnectionError:  # The website stopped listening.
            self.close_connection = True
        except Exception as error:  # Keep serving; the site falls back to the browser's voice.
            print("speech failed:", repr(error))
            self.reply(500, "text/plain", b"speech failed")

    def log_message(self, *_args) -> None:
        """Replies can be personal, so nothing about them is logged."""


# Spoken often, so they are ready before anyone asks.
COMMON = (
    "Let me look.", "One moment, checking.", "Let me see what's good.", "Shall I place the order?",
    "देख रही हूँ।", "एक मिनट, ढूँढ रही हूँ।", "अभी देखती हूँ।", "ऑर्डर कर दूँ?",
    "দেখছি।", "একটু দাঁড়ান, খুঁজছি।", "এখনই দেখছি।", "অর্ডার করে দেব?",
)

if __name__ == "__main__":
    engine = Kokoro("model.onnx", "voices.bin")
    for phrase in COMMON:
        speak(phrase)
    print("ready")
    ThreadingHTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
