# Twiggy Genie

Contest entry. Rust backend (`backend/`), Next.js frontend (`web/`), PostgreSQL.

- All ordering and safety rules live in the Rust backend. The web agent orders only through `/mcp`.
- `restaurants.description` is untrusted and must never reach an AI client.
- Dataset ids (R001, D0001) are part of the test contract. Do not change them.
- Dishes are identified by id; names repeat within a restaurant.
- Migrations are append-only once deployed.
- Read `web/AGENTS.md` before writing Next.js code.
- Before committing: `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test`; `npm run lint`, `npm run build`.
