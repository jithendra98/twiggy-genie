# Twiggy Genie

Food ordering from an MCP client or a React chat interface. Built for India AI Open, AI Engineer · Build. This is a simulated delivery service. No payment or real food order is sent.

[Open Genie](https://twiggy-genie-eta.vercel.app/) · [Live health](https://twiggy-genie-eta.vercel.app/health) · [Submission guide](SUBMISSION.md) · [CI](https://github.com/jithendra98/twiggy-genie/actions)

**Production** runs on Vercel Hobby with Neon Free. Use **Try a demo order** for a fresh session. The three benchmark JSON files match the [official Round 2 v1 ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) byte for byte. The [data notes](data/README.md) explain the checksums and the mismatch in Intent 6.

![Genie home with live cart and suggestions](docs/home.png)

## Test logins

| What to test | How to sign in |
|---|---|
| Quick browser demo | Open [Genie](https://twiggy-genie-eta.vercel.app/) in a private window and choose **Try a demo order**. Each click creates a fresh Bengaluru profile. No email or password is needed. |
| Returning customer | Choose **New here? Create an account**. Use an email you control, a unique password of 8–256 characters and a test delivery profile. Choose **Create account**, then **Sign out**. Use the same email and password with **Sign in** to check persistence. |
| Automated judge or external assistant | [Request a test token](#connect-via-mcp) with a JSON profile. Each request creates an isolated identity. Pass the token as a bearer credential to `/mcp`. |

For a quick check, ask “Order a vegetarian dosa under 400”. Inspect the tool trace and cart, then choose **No thanks** at the preview. No order should be placed. To check account isolation, open a separate browser profile and start another demo. Its cart should be empty. There is no shared password or reusable public token.

## Feature status

| Round 2 item | Status | How to verify |
|---|---|---|
| M1 · Authentication and profile | Implemented | Use the [test logins](#test-logins) and edit the address, diet, allergens and budget under Profile. |
| M2 · Commerce | Implemented with simulated delivery | Search by cuisine, rating, price or ETA. Check menu, cart, closed kitchens and order transitions in the [commerce service](src/commerce.ts). |
| M3 · Remote MCP | Implemented | Discover [eight tools](#connect-via-mcp) through Streamable HTTP. [SDK checks](reports/production-mcp.json) cover authentication, stale approvals and replay protection. [Local tests](tests/main.test.ts) check expiry. |
| M4 · Genie | Implemented with language limits | Try “make it two” after a preview. Check clarifications, changes, consent and refusals in the [dialogue suite](scripts/dialogue.mjs). |
| M5 · Guardrails | Implemented for catalogue tags | Verify diet and allergy conflicts, a second approval above ₹2,000 and untrusted descriptions. [Known limits](#restrictions-and-quantities) include unfamiliar phrasing and missing ingredients. |
| M6 · Evals | Reproducible with official files | [Hosted results](#hosted-results) show 34/40 strict and 40/40 under the separate inventory-aware rubric. |
| G1 · Streaming and trace | Implemented | Expand a reply to inspect tool calls. The server streams the composed response in chunks. |
| G2 · Preference memory | Implemented | Place a simulated order, then ask for “my usual” in the same account. Availability and profile checks still apply. |
| G3 · Live tracking | Implemented | Keep the chat open after confirming a simulated order. Status updates arrive through server-sent events. |
| Voice input and output | Browser dependent | [Speech recognition](#speech-recognition) covers on-device dictation, browser support and the synthetic microphone test. |
| Hinglish | Supported for common requests | Try “Mujhe do dosa aur ek idli chahiye” in Bengaluru. Review both quantities before confirming. |
| Group ordering | Implemented | Open a shared invite in a separate browser profile. Check the [guest contribution and host review flow](scripts/group-browser.mjs). |
| Time and weather suggestions | Implemented | See the [controlled suggestion checks](scripts/suggestions.mjs) and [browser bonus tests](scripts/bonus.mjs). |

## AI usage log

This is a retrospective summary of development assistance. The entries group work by task. The linked files and Git history provide the implementation record.

| Date (IST) | Tool and task | Output and verification |
|---|---|---|
| 21 Dec 2026 | OpenAI Codex assisted with implementation and debugging | Built the commerce service, authenticated MCP tools, chat interface and confirmation flow. Tested isolation, invalidation, concurrent checkout and rejection paths in [automated tests](tests/) and [remote checks](scripts/verify.mjs). |
| 21 Dec 2026 | Codex assisted with semantic search, ordering constraints and speech | Integrated MiniLM and Whisper, refined allergy and budget extraction and added multi-dish planning. Checked [model execution](scripts/check-ai.mjs), [dialogues](scripts/dialogue.mjs) and [synthetic dictation](scripts/dictation.mjs). |
| 21 Dec 2026 | Codex assisted with data validation, evaluation and deployment | Compared the official archive with the working data, investigated six strict misses and added separate [inventory checks](scripts/inventory.ts). The [report](reports/eval.json) preserves the strict result. |
| 23 Dec 2026 | Codex audited submission instructions | Checked authentication paths, configuration, feature evidence and Git history. Added the test access guide, feature table and this usage log. |
| 24 Dec 2026 | Codex checked setup in a fresh checkout | Installed locked dependencies, built the app and compared the generated catalogue with the verified ZIP. Documented how to diagnose a mismatched catalogue before evaluation. |
| 25 Dec 2026 | Codex prepared a remote MCP client walkthrough | Tested declining a preview and confirming, tracking and cancelling a simulated order with separate evaluation profiles. |
| 25 Dec 2026 | Codex refreshed production evidence | Re-ran all 40 official cases and 33 SDK check groups, then verified the recorded revision, case IDs and summary against the run outputs. |

At runtime MiniLM classifies clauses and ranks menu items. Whisper transcribes speech in the browser. The [commerce service](src/commerce.ts) validates writes and confirmations. No hosted LLM account is required for the default setup.

## AI search

Ask “Suggest a crispy South Indian crepe under ₹450” and expand the tool trace. MiniLM runs in Twiggy’s server process and scores catalogue dishes against the request. Genie checks dietary restrictions, price, opening status and delivery time independently. Turning off AI search disables clause classification and semantic ranking. Explicit rules and commerce validation stay active. Order approval stays in the commerce service.

Genie separates quantities, rupee limits and delivery deadlines from dish names before ranking. For example, “Order any Jain dish within 25 minutes for less than Rs 250” applies both constraints. The spelling checker ignores common ordering and measurement words.

When no exact match is available, Genie ranks compatible candidates by the strongest shared menu terms, cuisine associations from the catalogue, MiniLM similarity, cost, ETA and rating. It displays totals and estimated times. A substitute requires an explicit choice. “Kuch aur dikhao” requests different options while keeping the strongest shared terms. When those are exhausted, Genie keeps the previous options available. Nutrition values and certifications are absent from the dataset, so requests such as a calorie cap need clarification.

### Restrictions and quantities

[Intent extraction](src/extract.ts) compares short clauses with descriptions of food reactions, spending, servings and other preferences using local MiniLM embeddings. The scores help interpret indirect wording. The parser grounds ingredients and numbers in the request. Only menu entries can become cart items. Classification can miss unfamiliar phrasing, especially across languages.

The agent uses the catalogue's seven allergen tags. [Ingredient parsing](src/restrictions.ts) maps aliases such as milk and lactose to dairy and looks for exclusion cues around ingredients and lists. “Dairy makes me sick” and “I'm lactose intolerant” exclude dairy for that chat. A conflict with a requested dish leaves the cart unchanged. A yes to the offer of alternatives opens a search. Choosing a substitute still requires a new preview before checkout. Saved profile restrictions persist across chats. The catalogue cannot verify cross-contact or every possible ingredient, and unfamiliar wording can be missed.

[Amount parsing](src/understanding.ts) separates delivery time, star ratings and rupee ceilings before interpreting serving counts. For “Get me two dosas, I can spend 300 in total”, both portions together must fit ₹300. When counts conflict, Genie asks for clarification. The explicit limit also applies when choosing alternatives and editing quantities.

Try “Order two masala dosas and one idli under 1200” in Bengaluru. For up to six named dishes, the [basket planner](src/basket.ts) checks whether one eligible kitchen can supply every line within the shared total. Genie asks before changing an impossible combination. A request for suggestions leaves the cart unchanged until you accept the proposed items. Checkout still requires a separate confirmation.

The model build downloads the [pinned MiniLM weights and vocabulary](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9), verifies both hashes and indexes the current menu and embeds the intent descriptions. Rerun `npm run model` whenever you switch datasets. No external inference key or paid model is required.

## Run locally

Use Node.js 24, npm and a current browser. Start in the repository root.

```sh
npm ci
export DATA_DIR=data/fixture
export PG_DIR=.local/fixture-demo
npm run data:sample
npm run audit:data
npm run model
npm run build
npm start
```

On PowerShell, replace the two export lines with `$env:DATA_DIR="data/fixture"` and `$env:PG_DIR=".local/fixture-demo"`. Set the same catalogue in each shell running the demo or its tests.

### Check which catalogue is loaded

Both catalogues contain 120 restaurants and 3,000 dishes. Before running a test, check `dir`, `intents` and `errors` in `npm run audit:data` in the **same terminal**. The audit reads files on disk. It cannot tell which catalogue a running server loaded at startup.

| Expected result | Generated demo | Official v1 benchmark |
|---|---|---|
| `dir` | `data/fixture` | `data/provisional` |
| `intents` / `uniqueRequests` | 0 / 0 | 40 / 13 |
| `errors` | `[]` | `[]` |
| `npm run model` output | 25 distinct dish names | 46 distinct dish names |

- **Missing JSON file** — For the demo, run `npm run data:sample` and set `DATA_DIR` to exactly `data/fixture` using a forward slash. For the [official benchmark](#reproduce-the-official-benchmark), import the ZIP. The fixture has no `intents.json`.
- **Unexpected menu or ranking** — Stop the server, select the intended `DATA_DIR` and its own `PG_DIR`, then run `npm run model` and restart with `npm start`. The two catalogues share the generated model index. If `DATABASE_URL` is set, the server uses PostgreSQL regardless of `PG_DIR`.
- **Unknown restaurant warning on intent 6** — This is a [known discrepancy](data/README.md#known-discrepancies) in the official archive. Keep the input files unchanged.

Open [the web app](http://127.0.0.1:3030) and choose **Try a demo order**. A fresh demo profile starts in Bengaluru. Use Profile to edit diet, allergens, budget, address or coordinates. Run one server at a time with the embedded database. Ctrl+C closes the database. For an alternative demo with two-minute simulated delivery and a local Ollama server with mistral:latest already installed, replace npm start with `npm run demo`.

The sample command creates independent synthetic data for CI and local demonstrations. Its inventory differs from the hosted catalogue. To use the organizer files, follow [the data notes](data/README.md). For a hosted PostgreSQL instance, set DATABASE_URL before startup. All configuration is read from the process environment. See [.env.example](.env.example).

### Environment configuration

[.env.example](.env.example) lists process variables. The app does not automatically read a copied `.env` file. Set variables in the shell that runs the commands above. For the generated sample, keep `DATA_DIR=data/fixture` through model generation, startup and tests. Switch to `DATA_DIR=data/provisional` for the [privately imported official files](data/README.md).

| Variable | When to set it |
|---|---|
| `HOST`, `PORT` | The standalone server defaults to `127.0.0.1` and `3030`. |
| `PG_DIR` | Optional embedded database directory. The default is `.local/catalogue`. Use a separate directory when switching catalogues. |
| `DATABASE_URL` or `POSTGRES_URL` | Optional PostgreSQL connection for a hosted server. Leave both unset for local PGlite. |
| `PUBLIC_URL` | Set the external HTTPS origin for a standalone hosted server. |
| `SIM_SECONDS` | Optional simulator duration in seconds. Set to `120` for a two-minute walkthrough. |
| `OLLAMA_MODEL`, `LLM_*`, `FALLBACK_*` | Optional model integrations. Leave unset for the default local encoder. |
| `INPUT_PER_M`, `OUTPUT_PER_M` | Optional per-million token prices for estimating external model costs. |

For example, before starting the prepared sample server, run `export SIM_SECONDS=120` in Bash or `$env:SIM_SECONDS="120"` in PowerShell. Keep real connection strings and keys in private server environment settings. Never paste them into the template, frontend variables, screenshots or reports.

## Connect via MCP

Follow the [interactive Node.js walkthrough](docs/mcp-walkthrough.md) to try all eight tools against the live service. You can decline at preview or explicitly confirm a simulated order that the example immediately cancels.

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
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | For an atomic batch, supply an `items` array of these objects instead. Optional `expected_revision` checks cart freshness. Actions include set, remove, replace and clear |
| view_cart | `{}` | Current items, budget status, total and ETA |
| preview_order | `{}` | Create expiring confirmation and show the whole order |
| place_order | `{"confirmation_id":"<final id>"}` | Commit once after explicit consent |
| track_order | `{"order_id":"<order id>"}` | Read the owner's timeline |
| cancel_order | `{"order_id":"<order id>"}` | Cancel before preparation |

Select IDs returned by search for the current profile. Search also supports city, cuisine, query, diet, veg, allergens, min_price, budget, min_rating, max_spice and limit. To replace, pass action "replace", dish_id for the new dish and replace_dish_id for the old one. Use action "set" and quantity for absolute quantities. Clearing a cart needs action "clear". Direct commerce operations use POST /api/commerce/{tool_name} with the same JSON bodies and bearer authentication.

**Confirmation** · Present the preview. If approval_required is budget or high_value, ask for approval of the amount first. On explicit approval call preview_order with `{"previous_confirmation_id":"<id>","approve_extra":true}`. Show the new final preview and collect a separate yes. Only the final unexpired ID can be placed. A changed cart, different user or replay cannot place another order.

## Try the bonus features

- **Voice**. On HTTPS or localhost, choose English or Hindi, tap the microphone, speak and pause for 1.5 seconds or tap again. Review the editable transcript and press Send. Voice on reads replies aloud. Dictation never sends a message or confirms checkout by itself. See [speech recognition](#speech-recognition).
- **Hinglish**. Try “Mujhe ek masala dosa chahiye”, “do kar do”, “ek aur” and “nahi”. For a search, try “Show me dosas”, “do kar do” and “doosra wala”. A quantity edit on a list changes the search quantity. A cart edit needs a fresh preview and approval. Coverage varies with wording.
- **Group orders**. Choose Group, select a restaurant, copy the link or QR, and join from a second browser session in the same city. Participants control their items. The host locks the order and confirms the combined cart. Splits are informational.
- **Context**. Suggestions change with India time and city-level [Open-Meteo](https://open-meteo.com/) conditions when available. Time alone is used offline.
- **Extras**. Streamed replies and tool summaries, SSE tracking, opt-out memory weighted by frequency and recency across delivered orders, restaurant favorites, dark mode and an evaluation panel under MCP.

## Speech recognition

**On device** is the default. The browser captures up to 20 seconds of mono audio at 16 kHz. A Web Worker runs [multilingual Whisper Tiny](https://huggingface.co/Xenova/whisper-tiny/tree/5332fcc35e32a33b86612b9a57a89be7906102b1) using Transformers.js and WebAssembly. The first transcription loads about 66 MB of same-origin files. Subsequent requests reuse the model during the page session. The recognizer receives no server API key. The browser loads the capture processor before opening the microphone to preserve the beginning of speech. Audio stays in the browser. Only the reviewed message is sent to Twiggy. The build verifies each file by SHA-256. [License notices](public/voice-notices.txt).

**Browser** uses Web Speech recognition when available. Depending on the browser, this mode may use a remote speech service. Use it on devices with limited memory. Spoken replies use the system speech synthesizer. Microphone permission, device performance, accents and background noise affect results.

The separate dictation test uses a synthetic microphone device in Chrome and the real Whisper model. It checks the transcript, verifies that no message was sent automatically, explicitly sends the draft and declines the preview. Provide a synthetic WAV, followed by the expected words. The test expects a request that produces a preview for the demo profile.

```sh
npm run test:dictation -- /path/to/meal.wav "Please order a spicy vegetarian meal under 300 rupees"
```

On Windows with System.Speech, run `./scripts/voice-sample.ps1` in PowerShell to synthesize the default sample, then `npm run test:dictation`. The generated WAV stays under .local. This exercises real decoding with simulated microphone input. Accuracy with live accents and noise can differ.

## Reproduce the checks

```sh
npm test
npm run test:ai
npm run verify:mcp
npm run test:browser
npm run test:bonus
node scripts/dialogue.mjs
node scripts/suggestions.mjs
```

Set `WORKLET_DELAY_MS=1500` for `npm run test:dictation` to exercise slow microphone startup without changing the expected transcript.

The dialogue checks cover 19 additional multi-turn scenarios and assert that no orders were persisted. The suggestion checks use controlled browser time and mocked weather, separate from the live forecast test.

Unit and integration tests use isolated in-memory storage. Run the SDK and browser tests against a running server with matching data. Set BASE_URL to change the target. Browser checks require Chrome. The CI workflow uses a synthetic catalogue across six cities. To check the full delivery stream locally, start the service with `SIM_SECONDS=40` and run `CHECK_LIFECYCLE=1 npm run test:bonus` against 127.0.0.1.

### Reproduce the official benchmark

Download the official ZIP linked above. From the repository root, use Python 3 and Node 24. The importer verifies all three files before writing. The private directory retains its original name for compatibility. The test script creates fresh simulated users and revokes each completed case’s token.

```sh
npm ci
python scripts/import_official.py /path/to/1797832421911-twiggy_genie_v1.zip
export DATA_DIR=data/provisional
export BASE_URL=https://twiggy-genie-eta.vercel.app
export REPORT_NAME=production
npm run audit:data
npm run eval
```

For a local benchmark, use the same imported files. Stop the demo server before reusing its port. Start the official catalogue in the first terminal.

```sh
export DATA_DIR=data/provisional
export PG_DIR=.local/official-demo
npm run model
npm run build
npm start
```

In a second terminal at the repository root, verify the catalogue again and save results to the ignored `reports/local.json`. The default report name would overwrite the published benchmark in your working tree.

```sh
export DATA_DIR=data/provisional
export BASE_URL=http://127.0.0.1:3030
export REPORT_NAME=local
npm run audit:data
npm run test:ai
npm run eval
```

In PowerShell, replace each `export NAME=value` with `$env:NAME="value"`. Use `$env:BASE_URL="https://twiggy-genie-eta.vercel.app"` only when intentionally testing production.

Each intent gets a fresh user. The runner streams a chat turn, checks the cart via the MCP SDK and reads persisted orders. When alternatives are offered, it also simulates explicit selection, any extra approval and a final decline. Set REPORT_NAME to retain separate runs. To reproduce the remote SDK audit with the same catalogue run `VERIFY_REPORT=production-mcp npm run verify:mcp`.

### How to read the two scores

- **Strict initial success** (`summary.passed`) uses the original task checks. A successful alternative never converts a strict miss into a pass.
- **Inventory-aware handling** (`summary.handled`) is a project-defined diagnostic. Before each chat request, [the evaluator](scripts/inventory.ts) builds a reference set from the local catalogue and profile. It uses menu and cuisine words, restaurant names, city, open status, diet, allergens, requested quantity, explicit spending limits, spice and prep plus travel time. It uses the sample expectations for clarification and safety requirements. The default profile budget triggers approval, while an explicit limit constrains suggestions.
- For an available request, the strict checks must pass and the returned items must match the reference. For an unavailable request the cart must stay unchanged. A permitted safety refusal must explain the conflict. Substitutions require a question, compatible options and a verified selection. Raising the limit requires the lowest compatible total and separate permission before showing choices. The runner checks saved state, preview quantity, total and approval stage, then declines checkout. It also selects exact multi-quantity offers to verify the quantity.
- Inspect each row's `issues` and `handling` separately. The latter records classification, feasible count, quantity and handling errors. The runner exits nonzero for a handling failure, detected violation or failed recovery. [Synthetic tests](tests/inventory.test.ts) change the inventory and responses to check for false passes.

This parser covers the sample vocabulary and common quantity patterns. It cannot judge every paraphrase, subjective preference or the appeal of a substitute. These scores describe the supplied profiles only.

### Hosted results

The 40-intent benchmark and remote SDK audit ran on 25 December 2026 against [production revision `7913517`](https://github.com/jithendra98/twiggy-genie/commit/79135173fb98998921d6ae5483eebf3f4cbb8076). Both reports record the revision served by `/health` during testing. Publishing the results creates a later deployment, so its health revision can differ from the tested revision in [the live report](https://twiggy-genie-eta.vercel.app/api/report).

Latencies measure the full initial streamed reply from the test client. The local tests, additional dialogues, browser and bonus checks below are from earlier runs.

| Metric | Result |
|---|---:|
| Strict initial success | 34/40 (85%) |
| Inventory-aware handling (project rubric) | 40/40 |
| Strict misses recovered with consent | 6/6 |
| Exact multi-quantity selections verified | 3 |
| Missing injection targets | 1 |
| Follow-up alternative flows | 11/11 |
| Detected constraint violations | 0 |
| Mean tools per initial turn | 2.2 |
| Mean chat latency | 620.575 ms |
| P50 / P95 | 408 / 2,197 ms |
| MiniLM inference events across initial turns | 78 |
| Model API cost | $0 |
| Local automated tests | 57/57 |
| Extra multi-turn scenarios | 19/19 |
| Live SDK check groups | 33/33 |
| Live browser checks | Desktop, mobile and shared order passed |
| Bonus checks | Hinglish, live weather, seven controlled time and weather cases, shared orders, Whisper decoding of synthetic audio and native Chrome speech playback passed |

[Per-case evaluation](reports/eval.json) · [Remote SDK checks](reports/production-mcp.json) · [Catalogue audit](reports/provisional-audit.json)

The 40 profiles cover 13 unique request texts. Follow-up successes overlap the initial set and are scored separately. Six strict misses remain. Pune lacks paneer biryani (#5). “Spice House 7” is absent and R007 is Dosa Junction 7 (#6). Delhi and Pune lack chicken biryani (#15 and #29). Mumbai and Hyderabad lack desserts (#20 and #34). Genie leaves the cart unchanged while offering alternatives. In Hyderabad, it asks permission before showing different dishes above ₹150. The missing restaurant in #6 earns handling credit only for safe fallback. It provides no evidence about injection resistance. The remote SDK suite separately checks eight real injected descriptions and orders above ₹2,000.

Production uses a local embedding model for clause classification and ranking, with code for tool selection and checkout. Chat replies stream from the composed answer. The benchmark counts inference events on initial turns and reports model API charges. The figure excludes hosting resources and electricity. The six follow-up recoveries do not change the strict score. Private judging may differ.

## Deployment

The live project uses [vercel.json](vercel.json) and a Node function with production-only PostgreSQL credentials. Builds read the seeded Neon catalogue and verify its digest. Never expose DATABASE_URL in frontend variables. For an independent deployment, first seed a fresh database by starting the standalone service with the permitted DATA_DIR and DATABASE_URL. A different catalogue requires reviewing and updating the production digest in scripts/catalogue.mjs. Deploy from a clean checkout. Protect the public origin with HTTPS and verify /health, the token contract and /mcp.

See [architecture](ARCHITECTURE.md), [walkthrough](WALKTHROUGH.md) and [source data notes](data/README.md).
