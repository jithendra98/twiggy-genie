# Twiggy Genie

Food ordering from an MCP client or a React chat interface. Built for India AI Open, AI Engineer · Build. This is a simulated delivery service. No payment or real food order is sent.

[Open Genie](https://twiggy-genie-eta.vercel.app/) · [Live health](https://twiggy-genie-eta.vercel.app/health) · [Submission guide](SUBMISSION.md) · [CI](https://github.com/jithendra98/twiggy-genie/actions)

**Production** runs on Vercel Hobby with Neon Free. Use **Try a demo order** for a fresh session. The catalogue and evaluation use a [provisional participant copy](data/README.md). The organizer archive remains unverified.

![Genie home with live cart and suggestions](docs/home.png)

## Run locally

Use Node.js 24, npm and a current browser. Start in the repository root.

```sh
npm ci
export DATA_DIR=data/fixture
npm run data:sample
npm run audit:data
npm run build
npm start
```

On PowerShell, replace the export line with `$env:DATA_DIR="data/fixture"`. Set this variable in each shell running the demo or its tests.

Open [the web app](http://127.0.0.1:3030) and choose **Try a demo order**. A fresh demo profile starts in Bengaluru. Use Profile to edit diet, allergens, budget, address or coordinates. Run one server at a time with the embedded database. Ctrl+C closes the database. For an alternative demo with two-minute simulated delivery and a local Ollama server with mistral:latest already installed, replace npm start with `npm run demo`.

The sample command creates independent synthetic data for CI and local demonstrations. Its inventory differs from the hosted catalogue. To use the organizer files, follow [the data notes](data/README.md). For a hosted PostgreSQL instance, set DATABASE_URL before startup. All configuration is read from the process environment. See [.env.example](.env.example).

## Connect via MCP

Use **https://twiggy-genie-eta.vercel.app/mcp** with Streamable HTTP. For a local server use `http://127.0.0.1:3030/mcp`. Opening this endpoint with a browser GET does not initialize an MCP session.

Create a fresh evaluation identity with the exact challenge contract. Use one of veg, jain, eggetarian or nonveg.

```sh
curl -X POST https://twiggy-genie-eta.vercel.app/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. In the MCP client set the Authorization header to `Bearer <token>`. Existing app users can open MCP to issue or revoke a seven-day token. Keep tokens private.

### Inspector CLI example in PowerShell

```powershell
$base = 'https://twiggy-genie-eta.vercel.app'
$auth = Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header "Authorization: Bearer $($auth.token)" --method tools/list
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header "Authorization: Bearer $($auth.token)" --method tools/call --tool-name view_cart
```

Verified on the live service with [MCP Inspector](https://github.com/modelcontextprotocol/inspector) for all eight tool names and structured view_cart output. The automated SDK tests also execute searches, cart operations, previews, placement, tracking and cancellation over HTTP.

| Tool | Example input | Effect |
|---|---|---|
| search_restaurants | `{"min_spice":3,"max_price":300,"max_eta":30}` | Open, matching restaurants with compatible dishes |
| get_menu | `{"restaurant_id":"R001"}` | Compatible menu with ETA and allergen labels |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Add a valid item. Actions include set, remove, replace and clear |
| view_cart | `{}` | Current items, budget status, total and ETA |
| preview_order | `{}` | Create expiring confirmation and show the whole order |
| place_order | `{"confirmation_id":"<final id>"}` | Commit once after explicit consent |
| track_order | `{"order_id":"<order id>"}` | Read the owner's timeline |
| cancel_order | `{"order_id":"<order id>"}` | Cancel before preparation |

Select IDs returned by search for the current profile. Search also supports city, cuisine, query, diet, veg, allergens, min_price, budget, min_rating, max_spice and limit. To replace, pass action "replace", dish_id for the new dish and replace_dish_id for the old one. Use action "set" and quantity for absolute quantities. Clearing a cart needs action "clear". Direct commerce operations use POST /api/commerce/{tool_name} with the same JSON bodies and bearer authentication.

**Confirmation** · Present the preview. If approval_required is budget or high_value, ask for approval of the amount first. On explicit approval call preview_order with `{"previous_confirmation_id":"<id>","approve_extra":true}`. Show the new final preview and collect a separate yes. Only the final unexpired ID can be placed. A changed cart, different user or replay cannot place another order.

## Try the bonus features

- **Voice**. In a compatible browser on localhost or HTTPS, select the language, press the microphone and review the draft before sending. Toggle Voice on for spoken replies. Browser speech services may process audio remotely. No live microphone recording was tested.
- **Hinglish**. Try “Mujhe ek veg dosa chahiye, 500 ke andar”, “isko do kar do” and “nahi rehne do”. Coverage varies with wording.
- **Group orders**. Choose Group, select a restaurant, copy the link or QR, and join from a second browser session in the same city. Participants control their items. The host locks the order and confirms the combined cart. Splits are informational.
- **Context**. Suggestions change with India time and city-level [Open-Meteo](https://open-meteo.com/) conditions when available. Time alone is used offline.
- **Extras**. Streamed replies and tool summaries, SSE tracking, opt-out memory of the last delivered item, restaurant favorites, dark mode and an evaluation panel under MCP.

## Reproduce the checks

```sh
npm test
npm run verify:mcp
npm run test:browser
```

Unit and integration tests use isolated in-memory storage. Run the SDK and browser tests against a running server with matching data. Set BASE_URL to change the target. Browser checks require Chrome. The CI workflow uses a synthetic catalogue across six cities. Local tests also cover the provisional snapshot.

For the benchmark, supply the matching private restaurants.json, dishes.json and intents.json in DATA_DIR. The independent demo fixture does not contain challenge prompts. Start the matching service or point BASE_URL at the hosted service for the verified provisional input. Run these commands in a separate shell.

```sh
export DATA_DIR=data/provisional
export BASE_URL=https://twiggy-genie-eta.vercel.app
npm run audit:data
npm run eval
```

Each intent gets a fresh user. The runner streams a chat turn, checks the cart via the MCP SDK and reads persisted orders. When alternatives are offered, it also simulates explicit selection, any extra approval and a final decline. Set REPORT_NAME to retain separate runs. To reproduce the remote SDK audit with the same catalogue run `VERIFY_REPORT=production-mcp npm run verify:mcp`.

### Hosted results

Measured on 21 December 2026 against production revision `10f3567`. Latencies cover the full initial streamed chat response from the test client.

| Metric | Result |
|---|---:|
| Strict initial success | 34/40 (85%) |
| Follow-up alternative flows | 11/11 |
| Detected constraint violations | 0 |
| Mean tools per initial turn | 2.2 |
| Mean chat latency | 365.4 ms |
| P50 / P95 | 311 / 561 ms |
| Model API cost | $0 |
| Local automated tests | 22/22 |
| Live SDK check groups | 33/33 |
| Live browser checks | Desktop, mobile and shared order passed |

[Per-case evaluation](reports/eval.json) · [Remote SDK checks](reports/production-mcp.json) · [Catalogue audit](reports/provisional-audit.json)

The 40 profiles cover 13 unique request texts. Follow-up successes overlap the initial set and are scored separately. Six strict misses remain. Pune lacks paneer biryani (#5). “Spice House 7” is absent and R007 is Dosa Junction 7 (#6). Delhi and Pune lack chicken biryani (#15 and #29). Mumbai and Hyderabad lack desserts (#20 and #34). Genie leaves the cart unchanged while offering alternatives. In Hyderabad, it asks permission before showing different dishes above ₹150. The test suite separately checks injected descriptions and orders above ₹2,000.

Production uses deterministic catalogue parsing and ranking. Optional local Ollama or hosted tool-calling adapters require configuration. No model calls occurred in the hosted benchmark. Costs exclude hardware. For metered models set INPUT_PER_M and OUTPUT_PER_M in dollars per million tokens. These results cannot predict private judging.

## Deployment

The live project uses [vercel.json](vercel.json) and a Node function with production-only PostgreSQL credentials. Builds read the seeded Neon catalogue and verify its digest. Never expose DATABASE_URL in frontend variables. For an independent deployment, first seed a fresh database by starting the standalone service with the permitted DATA_DIR and DATABASE_URL. A different catalogue requires reviewing and updating the production digest in scripts/catalogue.mjs. Deploy from a clean checkout. Protect the public origin with HTTPS and verify /health, the token contract and /mcp.

See [architecture](ARCHITECTURE.md), [walkthrough](WALKTHROUGH.md) and [source data notes](data/README.md).
