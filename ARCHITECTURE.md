# Twiggy Genie architecture

## Boundaries

```mermaid
flowchart LR
  A[External assistant] -->|Bearer| M
  W[React app] -->|HTTP cookie| E[Express]
  E --> G[Genie orchestrator]
  G -->|intent classification and ranking| S[Local MiniLM encoder]
  G -->|optional slot extraction| L[Optional model adapter]
  G --> C[Official MCP client]
  E -->|UI tool buttons| C
  C -->|HTTP locally or linked transport on Vercel| M[Official MCP server]
  M --> B[Commerce service]
  E -->|Commerce endpoints| B
  E -->|Order updates| W
  B --> P[(PostgreSQL)]
  E --> P
```

The React frontend and Express service share one origin. The service hosts stateless Streamable HTTP at /mcp. Each POST authenticates a bearer token and creates a request-local transport. The SDK returns JSON over Streamable HTTP. The optional server-initiated MCP GET stream is disabled. The separate /api/events stream carries order updates.

Commerce operations are shared between MCP and /api/commerce/:name. The web agent uses the official SDK over loopback HTTP locally. On Vercel an in-process SDK transport pair connects each request to the same MCP server factory with the authenticated identity. This avoids a public HTTP round trip for each tool call. External assistants always use bearer-authenticated Streamable HTTP. The website's /api/tools/:name proxy uses the same client. Profile, authentication, conversation state, history, weather and collaborative sessions have dedicated application endpoints.

## Storage and identity

- Local development uses PGlite with a single writer. On Vercel, DATABASE_URL or the POSTGRES_URL fallback selects a PostgreSQL connection pool using the same SQL. Stop local development with Ctrl+C and allow the service to close. Never share an embedded database directory between processes.
- User email is unique. Passwords use salted scrypt. Access tokens contain random opaque values. Only SHA-256 digests, user, type and expiry are stored. Browser sessions use an HttpOnly SameSite cookie. Vercel enables Secure cookies and allows the HTTPS host origin. A standalone HTTPS server uses PUBLIC_URL. Token management and profile edits require the matching session.
- Evaluation creates a fresh user and isolated bearer token without email. Demo sessions do not have a password. These expire after seven days. Long-lived deployments need retention and cleanup policies for test rows.
- Catalogue JSON is parsed into allowlisted typed objects, seeded into restaurants and dishes, and indexed in memory for read operations. Untrusted descriptions are discarded. Catalogue changes require a restart. No untrusted data supplies tool names, credentials or approval state.
- Users own a versioned JSONB cart, profile and conversation slots. Orders reference the owner and a unique consumed preview and retain immutable item, address, total and ETA snapshots. Groups and members are separate tables. Invitations use random six-hour links. Each guest can edit only their items. A host lock creates a cart with contributor attribution. The host's restrictions apply to the whole cart as well as each contributor's restrictions to their items.

## Safety and confirmation

All callers use one validation layer. A requested filter can narrow the stored diet and allergy policy. It cannot widen that policy. Jain requires a vegetarian and Jain-friendly dish. Eggetarian excludes non-vegetarian dishes. Allergen checks use catalogue labels, normalized aliases and conservative ingredient hints. Missing metadata is rejected by schema. This is a simulation with no cross-contact assurances.

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie
  participant S as MCP and commerce service
  G->>S: add_to_cart
  G->>S: preview_order
  S-->>G: snapshot, stage, ID, expiration
  opt Over budget or above ₹2,000
    G->>U: Approve this amount?
    U->>G: Yes
    G->>S: preview_order with previous ID and approval
    S-->>G: New final ID
  end
  G->>U: Show final items, address, total and ETA
  U->>G: Explicit yes
  G->>S: place_order with final ID
  S->>S: Lock owner, validate, consume, insert, empty cart
  S-->>G: Order ID
```

Preview IDs expire in five minutes. Cart mutation increments the revision and invalidates pending IDs. The final transaction requires user, revision, full server-computed snapshot, stage and expiry to match. A unique constraint and row lock prevent duplicate placement. Concurrent independent requests cannot consume one ID twice. An external assistant must collect real user consent. A bearer protocol can validate the sequence and the caller but cannot observe speech or guarantee the honesty of the client. Genie only treats explicit affirmations with pending state as approval.

## Agent decisions

The server maintains conversation state and serializes chat turns per user in a single process. Common constraints, follow-ups and confirmations use deterministic parsing. For less structured searches, optional Ollama structured extraction or an OpenAI-compatible tool-calling endpoint proposes a food keyword, quantity, spice, budget and ETA. Code validates slots, performs the actual MCP calls and renders verified data. There is no model authority to approve a charge. Replies use streamed messages and live tool events. Text is progressively rendered from the composed answer.

An ambiguous referent prompts one clarification. If no result matches, the agent can present alternatives and waits for a choice. Explicit limits block overspending. Changes to amounts require renewed approval. Preference memory ranks items across up to 20 delivered orders in the latest 25 records. Repeated choices accumulate weight with a discount for older orders. The selected dish is rechecked against the current menu and restrictions. Memory is opt-out. Character bigram TF-IDF over the catalogue proposes spelling corrections. Confirming a correction opens a search. It cannot place an order. New chat resets temporary constraints and leaves the cart in place. The assistant is not a general translator. Unusual language or unsupported food vocabulary can require rephrasing.

### Extracting constraints and combining dishes

[The extractor](src/extract.ts) splits the request into clauses and compares their normalized MiniLM vectors with [descriptions of four roles](src/intent-roles.ts). It uses the highest cosine score and its margin over the next role. These scores are heuristics. The model can flag a possible food reaction, identify a spending statement or prompt clarification. Ingredient aliases, amounts and dish names still have to come from the text and catalogue. The per-turn cache bounds model work to twelve distinct spans for classification. Explicit parsing remains available if the model fails.

For two to six named items, [the basket planner](src/basket.ts) builds one table per eligible kitchen. Each bit marks a requested line that has been filled. For each menu entry the planner can skip it or use it for one matching line. For each subset it retains the lowest subtotal, using the sum of dish ratings to break ties. This takes at most 64 subsets per menu and considers the existing cart total. An impossible combination leaves the cart unchanged.

A suggested basket requires consent to add before checkout. The MCP tool `add_to_cart` accepts an optional `items` array of dish IDs and quantities together with `expected_revision`. Commerce checks the snapshot under a user lock, validates each item and saves the whole cart in a single transaction. A failed check rolls back all changes. A successful batch still requires a fresh checkout preview.

## ETA, prices and delivery

Distances use Haversine with Earth radius 6,371 km. Travel time is rounded up at an assumed 20 km/h. Preparation is the slowest item in a single restaurant cart. The default destination is a fixed city center unless the user supplies both coordinates. Users can select browser geolocation with permission or enter the delivery coordinates manually. The address string alone is not geocoded. Prices are in rupees rounded to paise precision. No invented tax, fee or discount is applied.

The lifecycle is derived from persisted timestamps. Acceptance, preparation, dispatch and delivery occur at 8%, 20%, 68% and 100% of duration. Cancellation is allowed before preparation and is terminal. SIM_SECONDS overrides the duration for demos. Keep this setting stable for the lifetime of outstanding orders. SSE pushes status changes checked every three seconds. Group members refresh their shared list every 2.5 seconds.

## Operational limits

The hosted demo uses Vercel Hobby and Neon Free. Static files come from the Vite build. A Node function handles /health, /api/* and /mcp. The build reads allowlisted restaurant and dish fields from the already seeded Neon catalogue and verifies the snapshot digest. No raw intent file is deployed. Schema and seed initialization run on service startup. Event streams close after 45 seconds on Vercel to allow browser reconnection. Cold starts and database wake-up can affect latency.

Cart writes and checkout use database transactions across instances. Conversation serialization and rate limits are per process. Keep one active chat per profile. Multiple simultaneous chats could overwrite conversation preferences. A scaled deployment would need shared sequencing and rate limits, retention policies and monitoring. The hosted demo runs MiniLM in the Node function. The AI search toggle controls semantic ranking. The separately configured development adapters are optional. No cloud model account is needed.

## Local inference

1. During the build, scripts/model.ts verifies a pinned ONNX model and vocabulary by SHA-256. It embeds each distinct dish name after removing the serving-size suffix. The index never uses restaurant descriptions or evaluation prompts.
2. src/semantic.ts tokenizes the request with WordPiece, truncates to 64 tokens including special tokens, runs one CPU WebAssembly thread, mean-pools the hidden states and normalizes the vector. The function reuses the session and catalogue index on warm requests.
3. src/agent.ts uses cosine similarity alongside rating, price, delivery time, spice and recent preferences. Exact food constraints and profile restrictions filter candidates. Explicit cheapest, fastest and rating requests set the primary sort. Fuzzy semantic suggestions require the user to choose before a cart mutation.
4. Explicit confirmation uses the pending preview. Quantity and follow-up messages can still require clause classification. Commerce revalidates all writes and owns the single-use confirmation transaction. A model failure leaves catalogue search available and produces a visible notice. The dedicated inference test checks for a real model event so fallback alone cannot pass it.

## Voice and conversation state

The default microphone path uses an AudioWorklet and a dedicated Whisper worker. At 16 kHz the worklet emits 100 ms blocks. An energy threshold rejects silence. Recording finishes on a pause, a manual stop or a 20-second limit. Media tracks close before transcription. The worker loads same-origin assets with remote model loading disabled. Cancelling an in-flight transcription terminates that worker. The alternate browser recognition mode accepts final results or the last interim text on end. Both paths write an editable draft. They share the ordinary Send, preview and consent flow.

The parser converts spoken amounts and durations before resolving quantity, price and ETA. Refinements preserve the previous request’s dish terms and serving count when the cart revision still matches. Explicit removals resolve against the named cart item. Ambiguous edits ask for clarification. These transformations use language rules and runtime menu data, without loading evaluation cases.
