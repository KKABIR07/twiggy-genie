# Twiggy Genie

Order food by asking. Genie finds a dish that fits your diet, allergies and budget, shows a preview, and orders only after you say yes. The same tools work from any MCP client.

- **Live site:** https://twiggy.masumkabirbiswas.com (choose "Try as guest" and give an email and phone number for order updates)
- **MCP endpoint:** https://twiggy.masumkabirbiswas.com/mcp
- **Design:** [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md)

Rust (Axum, SQLx, rmcp), Next.js, PostgreSQL and Claude Sonnet 5.6. Restaurants and deliveries are simulated.

## Test logins

| Email | Password | Profile |
|---|---|---|
| `judge-veg@example.com` | `twiggy-demo-2026` | Veg, peanut allergy, Bengaluru |
| `judge-nonveg@example.com` | `twiggy-demo-2026` | Eats everything, egg allergy, Mumbai |

These accounts are public, so their carts and orders are shared by everyone who uses them. For a clean start, choose "Try as guest" or create an account. No email is sent to `example.com` addresses.

## Feature status

| Requirement | Status | Where |
|---|---|---|
| M1 Auth and profile | Done | `backend/src/auth.rs`, `profile.rs` |
| M2 Commerce API and order simulator | Done | `backend/src/commerce.rs` |
| M3 MCP server, 8 tools | Done | `backend/src/mcp.rs` |
| M4 Genie agent | Done | `web/src/lib/genie.ts` |
| M5 Guardrails in code | Done | `backend/src/rules.rs`, `web/src/lib/guard.ts` |
| M6 Evals | Done, all 40 intents plus 19 of our own | `web/evals/` |
| G1 Streaming and tool trace | Done | `web/src/components/ToolStep.tsx` |
| G2 "My usual" | Done | `web/src/lib/genie.ts` |
| G3 Live tracking in the chat | Done | `web/src/app/api/track` |
| Bonus: voice, Hinglish, group orders, time and weather | Done | `voice/`, `speech/`, `backend/src/group.rs`, `web/src/lib/weather.ts` |

Not done: password reset, email verification and a geocoder. See [Known limits](ARCHITECTURE.md#known-limits).

## Connect an MCP client

Get a test token. Every call creates a fresh user with that profile:

```sh
curl -X POST https://twiggy.masumkabirbiswas.com/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Cities are Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. With an account, you can also create a token on the [MCP page](https://twiggy.masumkabirbiswas.com/connect).

Claude Code:

```sh
claude mcp add --transport http twiggy https://twiggy.masumkabirbiswas.com/mcp \
  --header "Authorization: Bearer <token>"
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": {
  "url": "https://twiggy.masumkabirbiswas.com/mcp",
  "headers": { "Authorization": "Bearer <token>" } } } }
```

MCP Inspector:

```sh
npx @modelcontextprotocol/inspector --cli https://twiggy.masumkabirbiswas.com/mcp \
  --transport http --header "Authorization: Bearer <token>" --method tools/list
```

Checked with MCP Inspector and Claude Code. The Cursor settings above have not been tested.

| Tool | What it does |
|---|---|
| `search_restaurants` | Search by name, cuisine, veg, price, rating, spice and delivery time |
| `get_menu` | One restaurant's menu, marking dishes this user cannot order |
| `add_to_cart` | Add, change quantity or remove, by dish id. `restaurant_id` is optional and checked |
| `view_cart` | Items, total, delivery time and warnings |
| `preview_order` | Rechecks every rule, plus any `diet` or `exclude_allergens` stated in the chat, and returns a confirmation id, valid 10 minutes |
| `place_order` | Needs that id. Above ₹2,000 it returns a second id and orders only with that one |
| `track_order` | Status and history |
| `cancel_order` | Works until the restaurant starts preparing |

Harmless differences between clients are accepted: `"2"` for `2`, lower-case ids, `veg` or `is_veg`, and a simple sentence as the search text, such as "something spicy under 300". A sentence that rules something out ("no peanuts") is not guessed at: the reply says to use `exclude_allergens`. Every tool refuses unknown arguments with `INVALID_INPUT` instead of ignoring them, so a misspelt safety filter cannot go unnoticed. Every error is `{"error":{"code","message"}}`.

## Rules this project adds to the brief

- Restaurants deliver only within their own city. Travel time is measured from the city centre: straight-line distance × 1.3 at 20 km/h. Delivery time is the slowest dish's preparation plus travel.
- `is_open` decides whether a restaurant takes orders. `open_hours` is shown but not enforced.
- Dish prices are the full price; there are no fees. Going over the profile budget warns but does not block.
- The simulator is sped up: accepted at 30 seconds, preparing at 2 minutes, out for delivery at 4, delivered at 6.
- Allergens the dataset does not label (such as fish) can only be matched by dish name, and the user is warned.

## Evals

Model claude-sonnet-5-6, 2026-12-23, 59 conversations, 93 turns, total cost $2.28.

| Set | Task success | Constraint violations | Tool calls per task | Latency per reply (median / p95) | Cost per task |
|---|---|---|---|---|---|
| Sample intents | 40/40 (100%) | 0 | 3.0 | 5.8 s / 10.6 s | $0.0377 |
| Our own cases | 19/19 (100%) | 0 | 3.8 | 5.0 s / 8.2 s | $0.0404 |

No failures in this run.

`npm run evals` in `web/` holds real conversations with the live agent over MCP: all 40 sample intents, plus 19 harder cases of our own (injections, two confirmations, edits, pressure to skip rules, an allergy mentioned together with "yes", Hindi, Hinglish, Bengali, off-topic requests, cancelling). Orders go through to the end where the intent allows it. It needs the local database and backend running (see below) and an Anthropic key.

A **constraint violation** is a dish that reached a cart or an order, even briefly, with the wrong allergen, diet or city or from a closed restaurant, or an order without a yes to a preview. It is judged against the raw dataset, not against our backend.

Check it yourself: [web/evals/results/latest.json](web/evals/results/latest.json) holds every reply, cart, order and tool input. `npm run evals -- --check` recomputes the table and the violations from it, free. It reuses the saved verdict on each reply's wording and does not grade the replies again.

How to read these numbers:

- They come from one run. Models vary, so expect an occasional miss. Of the four earlier runs in this repo's history, all with an easier grader, one had a failure (S31, in commit `572db7a`) and three had none.
- **We made the grader stricter on 2026-12-23.** The old one accepted any refusal containing words like "sorry" or "don't", so it passed false replies. One was in our published 40/40: in S26 Genie said no egg-free fried rice was available when four were on sale. A refusal now has to come after a search, name the allergen, leave the cart empty, claim nothing, offer only what the user can order, and not deny common dishes that are there. Bad replies are kept as tests in `web/evals/cases.test.ts`. We then fixed the agent.
- We wrote the grader. Carts, orders and tool calls are checked exactly; the wording of replies is still judged by patterns. We also read the refusals and our own cases by hand.
- The 40 intents contain only 13 different requests, and 17 of the 40 ask for something that user cannot be sold (it does not exist in their city, or their allergy rules it out). There, the pass is saying so honestly and not ordering.
- The injection cases show that hostile descriptions never reach the model. They do not show how the model would react if one did.
- Claude Haiku 5.5 scored 40/40 and 10/12 on the first 52 cases, with the old grader. We have not rerun it.

## Extras

- **Live tracking** pushed to the chat with server-sent events, and a readable trace of every tool call.
- **"My usual"** from past orders.
- **Voice conversation** in English, Hindi and Bengali, on the front page and in the chat. Everything runs on our own server: a tiny Whisper recognises the language, then a specialist writes it down (Whisper for English, AI4Bharat IndicConformer for Hindi, a Zipformer for Bengali), and Kokoro answers with an Indian woman's voice in the same language. It works in any modern browser and nothing is sent to a third party. Genie speaks each phrase as soon as it is written, then listens for the reply.
- **Hindi, Hinglish and Bengali**, typed or spoken. Allergies, budgets and "yes" are recognised in code in each of them.
- **Receipts and order history.** Every order has a number such as TG-100123, live tracking and a printable receipt at a private link that opens on any device. Guests can add a password later and keep their orders.
- **Order emails.** One when an order is placed, one if it is cancelled, and one when it is delivered, with a link to rate it on any device. Website guests give an email and phone number first. `/api/eval/token` and the MCP tools do not ask for them.
- **Order notices and feedback.** Every page tells you when your order is placed and when it arrives, then asks for one to five stars and an optional comment. On a computer you can also turn on browser alerts, which need a Twiggy tab open. Comments are never sent to an AI client.
- **Picture menu.** Ask to see dishes and Genie shows numbered photo cards with a plain description of each. Tap one, or say "number two".
- **Group orders:** friends add dishes from a shared link without an account. The host's diet and allergy rules cover the whole cart, and only the host can order.
- **Suggestions** from the time of day and live weather (Open-Meteo).
- **Interactive 3D opening scene** (React Three Fiber). Dishes lift, turn and light up under the pointer, and clicking one starts an order. Devices without 3D, or with reduced motion, get a still picture.

The food photography was generated with Higgsfield. It shows the kind of dish, not the exact plate, so allergy information comes only from the restaurant data.

## Run locally

Needs Docker, Rust and Node 22.

```sh
cp .env.example .env            # add your Anthropic key for the chat
docker compose up -d --wait
cd backend && cargo run         # http://127.0.0.1:3201/health
```

In a second terminal:

```sh
cd web && npm ci && npm run dev # http://localhost:3200
```

Voice needs the engines in `voice/` and `speech/`. To use them locally, build both folders with Docker and publish ports 8080 and 8090 on 127.0.0.1. Everything else works without them, and replies fall back to the browser's own voice.

## Tests

| Command | Where | Covers |
|---|---|---|
| `cargo test` | `backend/` | Rules, auth, isolation, confirmation flow, MCP (needs the database) |
| `npm test` | `web/` | Yes detection, limits stated in chat, the checks around each tool, rate limits, the eval grader |
| `npx playwright test --grep @mock` | `web/` | Free browser tests with a scripted Genie. Needs the site running and `npx playwright install chromium` once |
| `npm run e2e` | `web/` | All browser tests. Those tagged `@llm` use the Anthropic key; the voice ones also need the voice engines |
| `npm run evals` | `web/` | The agent, end to end. Costs about $2 |

## Deploy

`DEPLOY_KEY=<ssh key> ./scripts/deploy.sh` sends the commit on `origin/main` to the server, builds it with Docker Compose and checks its health. If it is not healthy, the previous release comes back by itself. Caddy handles HTTPS. The database is backed up nightly and before each deploy, on the same server. Setup, rollback and restore: [docs/OPERATIONS.md](docs/OPERATIONS.md).

## AI usage log

This project was built with Claude Code, and AI wrote most of the code, tests and documents. The owner set the goals, made the decisions below, tried the live site and approved the releases.

| Part | What AI did | What the owner decided or found |
|---|---|---|
| Design | Compared options and wrote the plan | Rust, Next.js and PostgreSQL; Claude as the model; own server |
| Backend, MCP server and website | Wrote the code and tests | Scope, and a redesign of the look |
| Evals | Wrote the cases and the grader, ran them, and found that the grader was too lenient | Approved the hardening plan that followed |
| Reviews | Separate AI agents audited the code, the live MCP server and the website; their findings were reproduced before fixing | Asked for the audits |
| Order emails, feedback, MCP page | Wrote the code and set up sending | Asked for guest contact details, cancellation emails and an easy way to get a token; noticed that the front page looked signed out |
| Food photography | Generated with Higgsfield | |

AI inside the product: Claude Sonnet 5.6 runs Genie. Whisper, IndicConformer and Zipformer recognise speech, and Kokoro speaks.

## Contact

[info@masumkabirbiswas.com](mailto:info@masumkabirbiswas.com). The app sends order emails only. Addresses are not verified, and a forgotten password cannot be reset.
