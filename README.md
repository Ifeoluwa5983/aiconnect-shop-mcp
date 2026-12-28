# Threadline: a shop's catalog, stock and orders over MCP, with an AI Connect chat

A small clothing shop whose backend serves its catalog, its stock and order tracking as MCP tools. The shop page
embeds [AI Connect](https://github.com/tensorpass/aiconnect)'s `<aiconnect-chat>`, so a visitor asks questions
such as "Do you have a blue hoodie in medium?", "Order me two black tees in M" or "Where is my order 1042?",
and the answer runs on the visitor's own AI account. The shop pays for no model.

![The shop page with the assistant](docs/screenshot-chat.png)

## What it shows

- **An MCP server over a real relational schema.** Products, variants (size and colour, each with its own stock),
  orders and order items in PostgreSQL. Stock lives on the variant, because the variant is what sells out.
- **Tools designed for a model, not just for a database.**
  - `list_filters` returns the exact categories, sizes and colours the shop uses, so the model doesn't guess
    "navy" when the shop says "blue".
  - `search_products` answers an unknown filter value with an error that lists the valid values, so the model
    retries instead of telling the visitor the shop has nothing.
  - `get_product` gives stock per size and colour, and the page's instructions tell the model to check it before
    saying something is in stock.
  - Prices are whole cents in the database and text such as `"45.00"` in results, so no floating point touches money.
- **Order tracking that leaks nothing.** `get_order_status` needs the order number *and* the email it was placed
  with, as a guest "track my order" page does. A wrong email and a missing order give the same answer, so the tool
  cannot be used to learn which orders exist or whose they are. A per-connection rate limit slows anyone trying
  to walk through order numbers.
- **Ordering that stays correct under load.** `place_order` is the one tool that changes data. The chat shows the
  visitor an approval card for every order (an AI Connect approval rule, so "Always approve" is never offered),
  but that card runs in the visitor's browser and a script can call `/api/mcp` directly, so the server enforces
  everything itself:
  - **No overselling.** The variants are locked with `SELECT ... FOR UPDATE` in one transaction, checked, then
    decremented. Ten buyers racing for the last item get one order and nine "0 left" answers. Rows are locked in
    id order so two orders for the same items cannot deadlock, and `CHECK (stock >= 0)` backs it up in the schema.
  - **All or nothing.** If one item is short, nothing is ordered and no stock moves.
  - **No double orders.** The same order (same email and items, in any order or case) within a minute is refused,
    as a double click or a retried request would send it. An advisory lock on the email makes two simultaneous
    identical requests run one after the other, so both cannot slip past the check.
  - **Reservations that expire.** A new order is `pending` and holds its stock for 30 minutes while the visitor
    pays. Unpaid orders past that are cancelled and their stock returned, so scripted orders cannot hold stock.
  - The price is copied onto each order line, so a later price change never rewrites an old order.
- **Every input validated twice.** The MCP SDK checks each call against the tool's schema (lengths, a slug pattern,
  a real email address) before any code runs, and every query is parameterised. Search words are matched
  literally, so `%` or `_` are not wildcards.
- **Stateless Streamable HTTP**, following AI Connect's [MCP tools guide](https://tensorpass.app/docs/guides/mcp-tools):
  a new server and transport per POST, `405` with `Allow: POST` for GET and DELETE, a 32 KB body limit, and the
  endpoint served from the page's own origin so no CORS is needed.

## Run it

You need Node.js 24 or later and PostgreSQL.

```bash
npm install
createdb aiconnect_shop
npm run db:setup          # tables and sample data
npm start                 # http://localhost:7110
```

Open the page, then connect an AI account in the chat: add the AI Wallet extension to Chrome, or sign in with
OpenRouter. Try order `1042` with `ada@example.com`. The sample data uses `example.com` addresses only.

`DATABASE_URL` and `PORT` change the defaults. Set `TRUST_PROXY=1` behind a reverse proxy, so the rate limiter
counts each visitor's real address.

## Tests

```bash
createdb aiconnect_shop_test
npm test                  # 27 tests
npm run typecheck
```

The tests load the schema and sample data into the test database, then check the queries directly and through
the real HTTP app with the official MCP client over Streamable HTTP, the same transport AI Connect's
`McpToolSource` uses from the browser. They cover the stock rules, unknown filter values, literal search words,
schema rejection of a malicious slug, identical answers for a wrong email and a missing order, the 405 answers
and the rate limit. The ordering tests race ten buyers for the last item and send the same order twice at once.
Removing the `FOR UPDATE` lock makes the race test fail, so it tests the lock and not luck.

## Layout

| Path | What it holds |
| --- | --- |
| `src/mcpServer.ts` | The five tools: their descriptions, schemas and results |
| `src/placeOrder.ts` | The order transaction: locks, duplicate check and reservations |
| `src/catalog.ts`, `src/orders.ts` | The SQL behind the tools |
| `src/app.ts` | Express: the MCP endpoint, the 405 answers and the page |
| `src/rateLimit.ts` | The per-connection limiter |
| `db/schema.sql`, `db/seed.sql` | Tables, constraints and sample data |
| `public/index.html` | The shop page with `<aiconnect-chat>` |
| `test/` | Query tests and end-to-end MCP tests |

## Next

- Payment: a pending order would get a payment link (Paystack or Stripe), and the payment webhook would mark it
  `paid`. Until then orders here stay `pending` and expire.
- Signed-in accounts, so a visitor's orders are tied to their session rather than to an email they type.
- A TensorPass site key, so visitors without AI Wallet get free answers.

## AI models

Built with the help of Claude Opus 5.5: it wrote the first draft of the code, tests and this README, which I
reviewed, ran and tested.

## License

Apache-2.0
