# Twiggy Genie

Food ordering from an MCP client or a React chat interface. Built for India AI Open, AI Engineer · Build. This is a simulated delivery service. No payment or real food order is sent.

**Status** · Local build tested. No hosted service is connected yet. The benchmark uses a [provisional public catalogue](data/README.md). It has not been authenticated against the organizer release.

![Genie home with live cart and suggestions](docs/home.png)

## Run locally

Use Node.js 24, npm and a current browser. Start in the repository root.

```sh
npm ci
npm run data:sample
npm run audit:data
npm run build
npm start
```

Open [the web app](http://127.0.0.1:3030) and choose **Try a demo order**. A fresh demo profile starts in Bengaluru. Use Profile to edit diet, allergens, budget, address or coordinates. Run one server at a time with the embedded database. Ctrl+C closes the database. For an alternative demo with two-minute simulated delivery and a local Ollama server with mistral:latest already installed, replace npm start with `npm run demo`.

The sample command downloads only the three JSON files from the public copy, checks recorded blob identities and stores them in a gitignored folder. Obtain permission before redistributing data. To use the organizer files, follow [the data notes](data/README.md). For a hosted PostgreSQL instance, set DATABASE_URL before startup. All configuration is read from the process environment. See [.env.example](.env.example).

## Connect via MCP

The service listens on **http://127.0.0.1:3030/mcp** using Streamable HTTP. A remotely hosted assistant requires a reachable HTTPS base URL. Local MCP Inspector and the SDK work directly with the loopback address.

Create a fresh evaluation identity with the exact challenge contract. Use one of veg, jain, eggetarian or nonveg.

```sh
curl -X POST http://127.0.0.1:3030/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. In the MCP client set the Authorization header to `Bearer <token>`. Existing app users can open MCP to issue or revoke a seven-day token. Keep tokens private.

### Inspector CLI example in PowerShell

```powershell
$base = 'http://127.0.0.1:3030'
$auth = Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header "Authorization: Bearer $($auth.token)" --method tools/list
npx @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header "Authorization: Bearer $($auth.token)" --method tools/call --tool-name view_cart
```

Verified locally with [MCP Inspector](https://github.com/modelcontextprotocol/inspector) for all eight tool names and structured view_cart output. The automated SDK tests also execute searches, cart operations, previews, placement, tracking and cancellation over HTTP.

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
npm run test:browser
npm run eval
```

Unit and integration tests use an isolated in-memory database and no model provider. Browser and evaluation runs need a live service. Set BASE_URL to override the loopback address. Browser tests use installed Chrome via Playwright. The eval runner creates 40 isolated profiles, sends real chat requests, inspects the resulting carts through the SDK and checks persisted orders. The benchmark covers the initial turn. Follow-up approval, cancellation, multi-turn behavior and concurrency are tested separately. Reports are written to reports/eval.json. Use REPORT_NAME to retain alternate runs.

### Recorded local run · 21 December 2026

| Metric | Result |
|---|---:|
| Provisional intent success | 34/40 (85%) |
| Observed constraint violations | 0 |
| Mean tool calls | 2.15 |
| Mean end-to-end chat latency | 958 ms |
| P50 / P95 | 327 / 489 ms |
| Slowest case | 18,385 ms |
| Local Mistral extractions | 2 |
| Paid model API cost | $0 |
| Automated tests | 18/18 |
| Browser flows | 1280×820, 390×844 and two-session group checkout review passed |

[Individual results](reports/eval.json) · [Catalogue audit](reports/provisional-audit.json) · [Earlier baseline](reports/baseline.json)

The recorded run used npm run demo, CPU inference, simulated delivery and streamed replies. Most requests used deterministic rules. The two model calls took much longer than the common path. The baseline used different streaming and model settings, so timings are not comparable. Local cost excludes hardware and electricity. For remote models, set INPUT_PER_M and OUTPUT_PER_M in dollars per million tokens. Missing rates yield null for metered calls.

Six cases remain unresolved. #5 has no matching Pune paneer biryani. #6 references Spice House 7 while R007 is Dosa Junction 7. #15 and #29 lack the requested chicken biryani. #20 and #34 lack the requested dessert category. Alternatives are kept separate from exact successes. The test suite independently checks high-value approval and absence of injection strings across all 120 menus. These results are not a hidden-test score or a prediction of contest points.

## Deployment

Build a single Node service using `npm ci && npm run build`. Provision the permitted data directory before startup, set DATA_DIR, HOST=0.0.0.0, PORT, PUBLIC_URL to the exact HTTPS origin, and DATABASE_URL for persistent PostgreSQL. Run `npm start`. The Dockerfile expects a mounted data directory. It excludes local credentials, databases and data from the image. Verify GET /health, POST /api/eval/token and the public /mcp endpoint from a separate client. Keep streaming responses unbuffered and configure TLS and rate limits at the edge. No hosted URL has been verified.

See [architecture](ARCHITECTURE.md), [walkthrough](WALKTHROUGH.md) and [source data notes](data/README.md).
