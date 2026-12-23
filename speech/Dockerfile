# syntax=docker/dockerfile:1
# Genie's voice: Kokoro 82M (Apache 2.0) with an Indian speaker. Runs on the CPU, faster than real time.
FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
ENV BASE=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
# These files could be replaced under the same address; the checksum stops the build if they are.
ADD --chmod=644 --checksum=sha256:6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb $BASE/kokoro-v1.0.int8.onnx model.onnx
ADD --chmod=644 --checksum=sha256:bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d $BASE/voices-v1.0.bin voices.bin
COPY accent.py server.py ./
USER app
EXPOSE 8090
CMD ["python", "-u", "server.py"]
