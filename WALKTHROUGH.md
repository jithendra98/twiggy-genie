# Five-minute walkthrough

1. Open [Genie](https://twiggy-genie-eta.vercel.app/) and choose **Try a demo order**. The default profile is vegetarian in Bengaluru. Open Profile, add peanut as an allergen and save. Explain that delivery is simulated.
2. Ask “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian”. Expand the tool calls. Point to price, address, listed allergens and ETA.
3. Say “make it two”. If the limit is exceeded, review the new amount. Reject the pending order, then ask for a fresh review. Only explicit consent after the final preview can place an order.
4. Open Orders. Show the timeline or cancel before preparation. Create a fresh chat and ask “Mujhe ek veg dosa chahiye, 500 ke andar”. Select On device for local Whisper transcription. Pause or tap again. Check the amount and dish before pressing Send. Enable spoken replies if desired.
5. Show Group, choose a restaurant, copy the invite and open it in a second browser profile in the same city. Add a compatible item, lock and review as host. A loopback URL works on the same computer only.
6. In MCP, generate a throwaway token privately. In an SDK client or Inspector connect to /mcp with the bearer header. Show listTools, search and view_cart. Show the rejected stale preview test. Avoid recording the token.
7. Show the report and limitations in the README. Mention that 40 input cases are variations of 13 texts.

## Reproduce an unavailable request

Use a fresh Pune profile and request ten paneer biryanis. Inspect the unchanged cart and the suggested alternatives. Choose a substitute above ₹2,000. The first yes approves the amount. Decline at the final review and check Orders. The initial request remains a miss in the strict results even when the substitute flow works.

## Questions

**Why is confirmation in code?** A model suggestion is not authority to spend. Transactions check the authenticated owner, the exact cart revision and contents, an unexpired final stage and single use. The conversational client must still ask the user.

**Ask or act?** A specific request with a compatible result can update the cart. Ambiguous references need one question. Changing a hard constraint needs permission. The user always sees a preview before checkout.

**What failed?** The first search implementation matched words across unrelated fields. In Delhi, “Biryani Express” could turn an unrelated chicken dish into a match for chicken biryani. A second failing Hinglish test exposed the same issue with “Dosa” in restaurant names. Full restaurant names are now matched separately. Exact dish requests with no suitable inventory return alternatives or an explanation. The strict benchmark still counts missing exact dishes as misses. See tests/main.test.ts and tests/flows.test.ts.

## Twenty-minute practice

- **0–4 minutes** · Show the official import, explain the three checksums and demonstrate an authenticated search.
- **4–8 minutes** · Trace a chat turn from web/main.tsx through src/app.ts, src/agent.ts and src/mcp.ts. Show a quantity change, a cheaper option and a refusal. Discuss when AI search is disabled or unavailable.
- **8–12 minutes** · Follow preview and placement through src/commerce.ts and src/schema.sql. Explain the row lock, snapshot, extra approval, expiry and consumed ID. Demonstrate the simultaneous checkout test.
- **12–16 minutes** · Show guest contributions, host review, voice drafting and the order status stream. Explain why dictation never sends automatically. The production test fed synthesized audio into Chrome, used the actual Whisper worker, checked the draft and declined checkout. Compare that with the browser fallback test, which injects a transcript.
- **16–20 minutes** · Open scripts/eval.ts and the report. Explain the strict score, separate alternative recovery and the official Intent 6 mismatch. A real regression appeared when fuzzy matching mistook a word in a general food request for a dish name. Skipping spelling suggestions for general meal requests fixed it. See the general-description regression in tests/flows.test.ts.
