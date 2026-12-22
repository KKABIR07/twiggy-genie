# syntax=docker/dockerfile:1
# Genie's voice: Kokoro 82M (Apache 2.0) with an Indian speaker. Runs on the CPU, faster than real time.
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
ENV BASE=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
RUN curl -fsSL -o model.onnx $BASE/kokoro-v1.0.int8.onnx && curl -fsSL -o voices.bin $BASE/voices-v1.0.bin && chmod a+r model.onnx voices.bin
COPY accent.py server.py ./
USER app
EXPOSE 8090
CMD ["python", "-u", "server.py"]
