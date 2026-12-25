# Twiggy Genie

Contest entry. Rust backend (`backend/`), Next.js frontend (`web/`), PostgreSQL.

- All ordering and safety rules live in the Rust backend. The web agent orders only through `/mcp`.
- `restaurants.description` is untrusted and must never reach an AI client.
- Dataset ids (R001, D0001) are part of the test contract. Do not change them.
- Dishes are identified by id; names repeat within a restaurant.
- Unknown MCP arguments are refused, never ignored. Add an alias or a coercion in `mcp.rs` with a test when a real client needs one.
- A new way to say yes, or to state an allergy, goes in `web/src/lib/guard.ts` with a test phrase. When unsure, it is not a yes.
- A change to the eval grader needs a bad reply in `web/evals/cases.test.ts` that it catches.
- Contact emails and phone numbers stay out of MCP results, receipts, logs and prompts. Website guests must give them; `/api/eval/token` must not ask.
- Migrations are append-only once deployed.
- Read `web/AGENTS.md` before writing Next.js code.
- Before committing: `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test`; `npm run lint`, `npm run build`.
