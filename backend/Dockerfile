# syntax=docker/dockerfile:1
FROM rust:1.96-slim-bookworm AS build
WORKDIR /src
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked && cp target/release/twiggy-backend /twiggy-backend

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 app
COPY --from=build /twiggy-backend /usr/local/bin/twiggy-backend
USER app
EXPOSE 3201
CMD ["twiggy-backend"]
