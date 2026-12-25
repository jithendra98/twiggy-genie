# Twiggy Genie · AI Engineer Build

[Open the live demo](https://twiggy-genie-eta.vercel.app/) · [Public source](https://github.com/jithendra98/twiggy-genie) · [Service health](https://twiggy-genie-eta.vercel.app/health) · [Test workflow](https://github.com/jithendra98/twiggy-genie/actions)

## Connect an assistant

Use Streamable HTTP at `https://twiggy-genie-eta.vercel.app/mcp`. Create a new profile for each independent test.

```sh
curl -sS https://twiggy-genie-eta.vercel.app/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Pass the returned token as `Authorization: Bearer <token>`. Keep this header private. See the [Inspector commands and tool reference](README.md#connect-via-mcp).

## Two-minute review

1. Select **Try a demo order**. Ask “Order spicy vegetarian food under ₹300 within 30 minutes, no peanuts”. Check the tool trace and preview before answering.
2. Say “make it two”. If Genie requests a higher limit, approve only if desired. Decline checkout and check Orders. Then request a new preview and confirm to see the simulator.
3. Start a fresh chat with “Mujhe ek veg dosa chahiye, 500 ke andar”. Choose On device and tap the mic. Allow about 66 MB for the first speech model download. The microphone requires browser permission. Suggestions use local India time with weather when available.
4. Select Group and invite a second browser profile in the same city. Add an item as a guest, lock as host and review the total.

## Evidence

The [production benchmark](reports/eval.json) recorded 34/40 strict initial successes and 40/40 inventory-aware handling passes with zero detected violations. The handling score uses our own rubric. All six unavailable requests completed the separate alternative-choice test. Each recovery ends with a decline to check that no order was placed. The three official JSON files match the [audited v1 ZIP](data/README.md) byte for byte. Intent 6 names a restaurant absent from that archive.

The 40 initial turns produced 78 local MiniLM inference events across clause classification and menu ranking. One message can contain several clauses. All 57 automated tests and 19 additional dialogue checks passed. The hosted desktop, mobile and group checks passed. Chrome played a native spoken reply. The default on-device Whisper recognizer correctly transcribed a synthesized microphone stream in Chrome. The transcript waited for Send, opened a preview and was declined. The alternate browser speech mode is tested separately with a simulated transcript. Physical microphone quality varies.

The [remote SDK run](reports/production-mcp.json) covered all eight tools, simultaneous checkout, invalid and reused previews, account isolation, closed restaurants and all seven allergen categories. MCP Inspector independently discovered all eight tools and returned a structured empty cart for a fresh user.

[Architecture](ARCHITECTURE.md) · [Walkthrough and design questions](WALKTHROUGH.md) · [Reproduction instructions](README.md#reproduce-the-checks)

The service simulates orders on Vercel Hobby and Neon Free. MiniLM runs inside the server function. Expand the chat tool trace on a food search to see the model event. Speech recognition depends on browser support. No real payment or restaurant dispatch occurs.
