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

## Connect an MCP client

Get a test token. Each call creates a fresh user with that profile:

```sh
curl -X POST http://127.0.0.1:3201/api/eval/token -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Then point any Streamable HTTP client at `http://127.0.0.1:3201/mcp` with the header
`Authorization: Bearer <token>`. For example, with MCP Inspector:

```sh
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:3201/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

- `diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Cities: Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, Pune.
- Restaurants deliver only within their own city. Travel time is measured from the city centre.
- `place_order` needs a confirmation id from `preview_order`. Above Rs 2000 it returns a second id and orders only when that one is used.
- Order stages are simulated: accepted at 30 s, preparing at 2 min, out for delivery at 4 min, delivered at 6 min. Orders can be cancelled for the first 2 minutes.

Tests: `cargo test` in `backend/` while the database is running.
