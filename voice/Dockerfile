# syntax=docker/dockerfile:1
# Genie's ears. A tiny Whisper recognises the language, then a specialist writes it down:
#   English: Whisper small (MIT). Hindi: AI4Bharat IndicConformer (MIT). Bengali: Zipformer (Apache 2.0).
# Recordings are processed in memory and never leave the server.
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS build
RUN apt-get update && apt-get install -y --no-install-recommends git cmake g++ make ca-certificates bzip2
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp /src \
 && test "$(git -C /src rev-parse HEAD)" = 96ec4d9823e9d0211944172da35f9f29134af990
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF \
 && cmake --build /build -j 3 --target whisper-server
# Exact revisions, and the build stops if a file is not the expected one.
ENV WHISPER=https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1
ADD --chmod=644 --checksum=sha256:49c8fb02b65e6049d5fa6c04f81f53b867b5ec9540406812c643f177317f779f $WHISPER/ggml-small-q8_0.bin /models/small.bin
ADD --chmod=644 --checksum=sha256:c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca $WHISPER/ggml-tiny-q8_0.bin /models/tiny.bin
ENV HINDI=https://huggingface.co/OpenVoiceOS-Model-Exports/ai4bharat-indicconformer-hi-onnx/resolve/8960b8611af5b8c375d442d52907360176410c8b
ADD --chmod=644 --checksum=sha256:4bfb1d53736f8b675b784d6ece61f5b8e7ae73ca2c0ed4c232e9135ac44ab909 $HINDI/config.json /models/hi/config.json
ADD --chmod=644 --checksum=sha256:152e58dc9469feb8f74fb006245616ad7cd91b3f7a5ace72ec53f970db10c981 $HINDI/vocab.txt /models/hi/vocab.txt
ADD --chmod=644 --checksum=sha256:c2044177b6d44494fe40be755466845a4c7bd1b5a5d1f6a15b33b2b4ba6011cd $HINDI/model.int8.onnx /models/hi/model.int8.onnx
ADD --checksum=sha256:1bc89d81ee33ba7ddef8454736aeeb55e3cc1593274272485c6da342202b4b18 https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-bn-vosk-2026-02-09.tar.bz2 /tmp/bn.tar.bz2
RUN mkdir /models/bn && tar xjf /tmp/bn.tar.bz2 --strip-components=1 -C /models/bn && chmod -R a+rX /models

FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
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
