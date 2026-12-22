# Twiggy Genie

An AI food-ordering agent. Work in progress.

- `backend/`: Rust (Axum, SQLx, rmcp). Commerce API, safety rules and MCP server.
- `web/`: Next.js. Website and the Genie chat agent.
- PostgreSQL stores everything.

## Run locally

Needs Docker, Rust and Node 22.

```sh
cp .env.example .env
docker compose up -d --wait
cd backend && cargo run      # http://127.0.0.1:3201/health
cd web && npm ci && npm run dev
```

Tests: `cargo test` in `backend/` while the database is running.
