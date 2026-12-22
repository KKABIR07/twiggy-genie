# syntax=docker/dockerfile:1
# Genie's ears. A tiny Whisper recognises the language, then a specialist writes it down:
#   English: Whisper small (MIT). Hindi: AI4Bharat IndicConformer (MIT). Bengali: Zipformer (Apache 2.0).
# Recordings are processed in memory and never leave the server.
FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git cmake g++ make ca-certificates curl bzip2
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp /src
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF \
 && cmake --build /build -j 3 --target whisper-server
RUN mkdir -p /models/hi /models/bn && cd /models \
 && W=https://huggingface.co/ggerganov/whisper.cpp/resolve/main \
 && curl -fsSL -o small.bin $W/ggml-small-q8_0.bin && curl -fsSL -o tiny.bin $W/ggml-tiny-q8_0.bin \
 && H=https://huggingface.co/OpenVoiceOS-Model-Exports/ai4bharat-indicconformer-hi-onnx/resolve/main \
 && for f in config.json vocab.txt model.int8.onnx; do curl -fsSL -o hi/$f $H/$f; done \
 && curl -fsSL https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-bn-vosk-2026-02-09.tar.bz2 \
    | tar xj --strip-components=1 -C bn && chmod -R a+rX /models

FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=build /build/bin/whisper-server /usr/local/bin/
COPY --from=build /models /models
COPY server.py .
USER app
EXPOSE 8080
CMD ["python", "-u", "server.py"]
