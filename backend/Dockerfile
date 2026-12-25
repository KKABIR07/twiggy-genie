# syntax=docker/dockerfile:1
FROM rust:1.96-slim-bookworm AS build
# OpenSSL talks to the mail server.
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked && cp target/release/twiggy-backend /twiggy-backend

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libssl3 ca-certificates && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 app
COPY --from=build /twiggy-backend /usr/local/bin/twiggy-backend
USER app
EXPOSE 3201
CMD ["twiggy-backend"]
