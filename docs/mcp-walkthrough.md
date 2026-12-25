# Verify a simulated MCP order

Run `npm ci` from the repository root with Node 24. Save the example below as `.local/mcp-demo.mjs` (create the folder if needed). The official MCP SDK is already a project dependency. No database setup or real payment is needed.

1. Run `node .local/mcp-demo.mjs`. Review the dish, total and ETA. Press Enter to decline. The script clears the test cart and exits without placing an order.
2. Run it again and type `yes` after reviewing the preview. The script uses the fresh confirmation ID once, tracks the simulated order, cancels it immediately and checks the final status. A successful run ends with `CANCELLED`.

```js
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createInterface } from "node:readline/promises";
import assert from "node:assert/strict";

const base = "https://twiggy-genie-eta.vercel.app";
const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
const res = await fetch(base + "/api/eval/token", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(profile)
});
assert.ok(res.ok, "Could not create a test profile");
const { token } = await res.json();
const headers = { Authorization: "Bearer " + token };
const client = new Client({ name: "twiggy-demo", version: "1" });
async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError && result.structuredContent, name + " failed");
  return result.structuredContent;
}
try {
  await client.connect(new StreamableHTTPClientTransport(
    new URL("/mcp", base), { requestInit: { headers } }
  ));
  const filters = { max_price: profile.budget, max_eta: 45 };
  const { restaurants } = await call("search_restaurants", filters);
  const kitchen = restaurants.find(r => r.is_open && r.dishes.length);
  assert.ok(kitchen, "No matching kitchen");
  const menu = await call("get_menu", { ...filters, restaurant_id: kitchen.id });
  const dish = menu.dishes[0];
  assert.ok(dish && dish.veg_type === "veg" && !dish.allergens.includes("peanut"));
  await call("add_to_cart", {
    dish_id: dish.id, quantity: 1, max_total: profile.budget, max_eta: filters.max_eta
  });
  const cart = await call("view_cart");
  const preview = await call("preview_order");
  assert.equal(preview.approval_required, "final");
  assert.equal(preview.total, cart.total);
  assert.equal(preview.items.length, 1);
  assert.equal(preview.items[0].id, dish.id);
  assert.ok(preview.total <= profile.budget && preview.eta_minutes <= filters.max_eta);
  console.log(kitchen.name, preview.items[0].name, "INR", preview.total, preview.eta_minutes, "min");
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await input.question("Place and immediately cancel this simulated order? ");
  input.close();
  if (answer.trim().toLowerCase() === "yes") {
    const { order_id } = await call("place_order", { confirmation_id: preview.confirmation_id });
    try {
      console.log((await call("track_order", { order_id })).status);
    } finally {
      await call("cancel_order", { order_id });
    }
    const final = await call("track_order", { order_id });
    assert.equal(final.status, "CANCELLED");
    console.log(final.status);
  } else {
    await call("add_to_cart", { action: "clear" });
    assert.equal((await call("view_cart")).items.length, 0);
    console.log("Declined. Cart cleared.");
  }
} finally {
  await client.close();
  await fetch(base + "/api/logout", { method: "POST", headers });
}
```

The example keeps the token in memory. If the cart changes or approval expires, start a new run and review the new preview. A client must never approve a changed order automatically.

### What to check during the walkthrough

- The client obtains a new identity from `POST /api/eval/token`. The server applies that user's diet and allergens to the catalogue. The client chooses IDs from live results, so the dish and price can vary.
- The client checks the preview against the cart and requested limits. This example stops if the server asks for an extra budget or high-value approval.
- Only an explicit `yes` sends the preview's `confirmation_id` to `place_order`. The returned `order_id` identifies the order for tracking and cancellation. Cancellation is available only before preparation starts.
- To see how the server rejects stale, cross-user or reused confirmations, read the [SDK tests](../scripts/verify.mjs) and [checkout implementation](../src/commerce.ts).
