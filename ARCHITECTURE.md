# Architecture

```
Claude, Cursor, Inspector ──── bearer token ────┐
                                                ▼
Browser ── cookie ──► Next.js ── MCP ──► Rust: /mcp ──┐
                       │ Genie agent                  ├──► commerce.rs ──► PostgreSQL
                       └── REST (cart, tracking) ─────┘     rules.rs
```

One idea shapes the design: **the model may be wrong, so it is never the thing that keeps an order safe.** Every client, including our own agent, goes through the same Rust functions.

## Parts

| Path | Job |
|---|---|
| `backend/src/rules.rs` | Diet, allergens, travel time. Pure functions |
| `backend/src/commerce.rs` | Search, cart, preview, orders. The only code that changes a cart or places an order |
| `backend/src/mcp.rs` | The eight tools. Forwards to `commerce` |
| `backend/src/auth.rs`, `profile.rs` | Accounts, tokens, profile |
| `backend/src/group.rs` | Shared carts |
| `voice/` | Speech recognition for English, Hindi and Bengali. Reachable only by the website |
| `speech/` | Kokoro text to speech. Reachable only by the website |
| `web/src/lib/genie.ts` | The agent: prompt, MCP client and the checks around each tool |
| `web/src/lib/guard.ts` | Reads limits and a clear yes from what the user typed |
| `web/evals/` | End-to-end evals |

## Where each guardrail lives

| Risk | Enforced by |
|---|---|
| Allergen or diet | Backend, at add, preview and place. Allergies stated only in chat are added by `guard.ts` to every search, cart and preview call, so one mentioned late still blocks a dish already in the cart. They are shown as chips the user can remove |
| Ordering without consent | Backend needs a confirmation id. Genie also needs a clear yes, typed after the user saw that preview. A message counts only if nothing is left once yes words and fillers are removed, so "ok, make it two" gets a new preview |
| More than ₹2,000 | The first `place_order` returns a new id. Genie cannot use an id created in the same turn, so a second reply is required |
| Injected restaurant text | Descriptions are never returned by any tool or API. No tool can change the address |
| Misheard voice | Speech becomes ordinary chat text the user can see, and goes through the same yes check. Silence and noise are dropped. The engine's spelling hint contains no yes, allergy or amount, because it sometimes repeats that hint |
| Closed restaurant, other city | Backend, at add, preview and place |
| Seeing another user's data | The user comes from the token, never from an argument. Other users' orders look missing |
| "Under ₹300" | Caps the search price, and Genie's preview is refused if the cart is above it in that turn |

## Confirmation ids

An id is 256 random bits. Only its hash is stored, with the user, cart version, total and expiry. `place_order` locks the user's cart row, then checks that the id belongs to this user, is unused and unexpired, and that the cart version and total still match. It then rechecks every rule before inserting the order. Any cart or profile change raises the version, which voids earlier ids. Simultaneous calls queue on the lock, so only one can succeed, and a unique index on the order backs that up.

## Data model

```mermaid
erDiagram
    users ||--|| profiles : "diet, allergens, city, budget"
    users ||--o{ tokens : "session or MCP"
    users ||--o| contacts : "email, phone"
    users ||--o| carts : has
    users ||--o{ confirmations : "single use, 10 minutes"
    users ||--o{ orders : places
    users ||--o{ group_links : shares
    group_links ||--o{ group_adds : "who added what"
    restaurants ||--o{ dishes : sells
    restaurants ||--o{ orders : receives
    carts ||--o{ cart_items : holds
    dishes ||--o{ cart_items : "is in"
    confirmations ||--o| orders : allows
    orders ||--|{ order_items : "name and price when ordered"
    orders ||--o| feedback : "1 to 5 stars"
    orders ||--o| order_contacts : "contact when ordered"
    order_contacts ||--o{ order_mail : "emails to send"
    orders ||--o{ rate_links : "from the delivered email"
```

The tables are in [backend/migrations](backend/migrations). A cart has a `version` that rises with every change, which is what voids an old confirmation. Passwords use Argon2. Tokens, confirmation ids and group codes are stored only as SHA-256 hashes, which is enough because they are long and random.

Order status is calculated from `placed_at` instead of being updated by a worker. It survives restarts and cannot get stuck.

## Order emails

Placing an order copies the buyer's contact to `order_contacts` and adds two rows to `order_mail`, in the same transaction. A task in the backend sends each when it is due, so a slow or broken mail server never delays or fails an order. A failed email is tried five times. A cancelled order gets one email that says so, and nothing after it. A crash in the moment between sending and saving can repeat an email; it then carries the same message id.

The delivered email has a private link for rating that one order without signing in. Its secret comes after the `#`, so it is not in any server log when the page opens, and only its hash is stored.

Emails and phone numbers never appear in MCP results, receipts, logs or anything given to the model. Because anyone can type any address, an address gets at most 20 emails a day, everyone together 180, and one internet address can save 100 contacts a day.

## Choices and trade-offs

- **Rust for the backend.** The type system makes it hard to forget an error case, and one small process serves both the API and MCP.
- **The agent uses MCP even though it is our own.** Our site then tests the same path as outside clients.
- **Stateless MCP.** No sessions, so a restart does not disconnect anyone.
- **Search filters in memory.** A city has about 500 dishes. A much larger catalogue would need this in SQL.
- **Limits per address as well as per user.** Guests are free to create, so a limit per user alone would let one script use up everyone's share of the model.
- **Rate limits in memory.** Correct for one process; several would need a shared store.
- **Chat history lives in the browser tab.** Files, unfinished steps and very long histories are dropped. Tampering gains nothing, because ids are checked in the database for that user.

## Known limits

- An outside MCP client can call `preview_order` and `place_order` back to back. The server enforces the steps, but it cannot see whether a person agreed. Only Genie can check that.
- Yes and allergy detection use word lists in English, Hindi and Bengali. An unusual yes gets asked again; an unusual way of stating an allergy relies on the model until it is on the list, so the profile is the safe place for allergies.
- Contact emails are not verified, so an order email can reach someone who did not order. Each one says why it came and that the order is simulated.
- Everyone's travel time is measured from the city centre, because there is no geocoder.
- People who share one internet address also share its chat limit (80 messages in 10 minutes).
- `/api/eval/token` is open, as the contest requires. It is rate limited and creates only isolated test users.
- Database backups are on the same server as the database.
