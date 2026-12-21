# Twiggy Genie architecture

## Boundaries

```mermaid
flowchart LR
  A[External assistant] -->|Bearer| M
  W[React app] -->|HTTP cookie| E[Express]
  E --> G[Genie orchestrator]
  G -->|intent slots| L[Optional local or hosted model]
  G --> C[Official MCP client]
  E -->|UI tool buttons| C
  C -->|Streamable HTTP| M[Official MCP server]
  M --> B[Commerce service]
  E -->|Commerce endpoints| B
  E -->|Order updates| W
  B --> P[(PostgreSQL)]
  E --> P
```

The React frontend and Express service share one origin. The service hosts stateless Streamable HTTP at /mcp. Each POST authenticates a bearer token and creates a request-local transport. The SDK returns JSON over Streamable HTTP. The optional server-initiated MCP GET stream is disabled. The separate /api/events stream carries order updates.

Commerce operations are shared between MCP and /api/commerce/:name. The web agent uses the SDK over loopback HTTP for catalogue, cart and order operations. The website's /api/tools/:name proxy uses the same client. Profile, authentication, conversation state, history, weather and collaborative sessions have dedicated application endpoints.

## Storage and identity

- Local development uses PGlite with a single writer. DATABASE_URL selects a PostgreSQL connection pool using the same SQL. Stop local development with Ctrl+C and allow the service to close. Never share an embedded database directory between processes.
- User email is unique. Passwords use salted scrypt. Access tokens contain random opaque values. Only SHA-256 digests, user, type and expiry are stored. Browser sessions use an HttpOnly SameSite cookie. PUBLIC_URL with HTTPS enables Secure cookies and sets the allowed public origin. Token management and profile edits require the matching session.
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

An ambiguous referent prompts one clarification. If no result matches, the agent can present alternatives and waits for a choice. Explicit limits block overspending. Changes to amounts require renewed approval. Preference memory considers the most recent delivered item and is opt-out. New chat resets temporary constraints and leaves the cart in place. The assistant is not a general translator. Unusual language or unsupported food vocabulary can require rephrasing.

## ETA, prices and delivery

Distances use Haversine with Earth radius 6,371 km. Travel time is rounded up at an assumed 20 km/h. Preparation is the slowest item in a single restaurant cart. The default destination is a fixed city center unless the user supplies both coordinates. The address string alone is not geocoded. Prices are in rupees rounded to paise precision. No invented tax, fee or discount is applied.

The lifecycle is derived from persisted timestamps. Acceptance, preparation, dispatch and delivery occur at 8%, 20%, 68% and 100% of duration. Cancellation is allowed before preparation and is terminal. SIM_SECONDS overrides the duration for demos. Keep this setting stable for the lifetime of outstanding orders. SSE pushes status changes checked every three seconds. Group members refresh their shared list every 2.5 seconds.

## Operational limits

Use one Node process for this demo. Multiple replicas would need shared conversation serialization, shared rate limits, a stable simulator schedule and database-backed catalogue refresh. Public deployments require an HTTPS endpoint, persistent PostgreSQL and a permitted dataset. The free local model is not available to remote servers automatically. The local integration and browser results do not measure hosted performance.
