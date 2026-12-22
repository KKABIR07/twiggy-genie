# syntax=docker/dockerfile:1
# Our own speech recognition (Whisper small, about 1 second per sentence on 4 ARM cores).
# Recordings are processed in memory and never leave the server.
FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git cmake g++ make ca-certificates curl
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp /src
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF \
 && cmake --build /build -j 3 --target whisper-server
RUN curl -fsSL -o /model.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q8_0.bin

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 app
COPY --from=build /build/bin/whisper-server /usr/local/bin/
COPY --from=build /model.bin /model.bin
USER app
EXPOSE 8080
CMD ["whisper-server", "--model", "/model.bin", "--host", "0.0.0.0", "--port", "8080", "--threads", "4"]
