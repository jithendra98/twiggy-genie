import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const url = new URL("/mcp", base);
const data = (n) =>
  JSON.parse(
    readFileSync(
      (process.env.DATA_DIR || "data/provisional") + "/" + n + ".json",
      "utf8",
    ),
  );
const restaurants = data("restaurants"),
  dishes = data("dishes");
const checks = [];
const record = (label) => {
  checks.push(label);
  console.log("PASS", label);
};
const clients = [];
const auth = async (p) => {
  const r = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(p),
  });
  assert.equal(r.status, 200, "token endpoint");
  const { token } = await r.json();
  const headers = { Authorization: "Bearer " + token };
  const c = new Client({ name: "twiggy-release-check", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(url, { requestInit: { headers } }),
  );
  clients.push({ c, headers });
  const call = async (name, args = {}, error = false) => {
    const result = await c.callTool({ name, arguments: args });
    assert.equal(!!result.isError, error, name + " unexpected outcome");
    if (!error) {
      assert(result.structuredContent);
      return result.structuredContent;
    }
  };
  return { call, c, headers, refuse: (name, args) => call(name, args, true) };
};
try {
  const health = await (await fetch(base + "/health")).json();
  assert(health.ok);
  for (const headers of [{}, { Authorization: "Bearer invalid" }])
    assert.equal((await fetch(url, { method: "POST", headers })).status, 401);
  record("Anonymous and invalid MCP credentials refused");
  const cities = [...new Set(restaurants.map((r) => r.city))];
  const allergens = [...new Set(dishes.flatMap((d) => d.allergens))];
  const profile = {
    city: cities[0],
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
  };
  const a = await auth(profile),
    b = await auth(profile);
  const tools = (await a.c.listTools()).tools;
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "add_to_cart",
    "cancel_order",
    "get_menu",
    "place_order",
    "preview_order",
    "search_restaurants",
    "track_order",
    "view_cart",
  ]);
  assert(tools.every((t) => t.inputSchema && t.outputSchema));
  record("Eight typed tools discovered via remote SDK");
  const options = (
    await a.call("search_restaurants", {
      max_price: 240,
      max_eta: 45,
      min_rating: 3,
    })
  ).restaurants;
  assert(options.length);
  for (const r of options) {
    assert(r.is_open && r.city === profile.city && r.rating >= 3);
    for (const d of r.dishes)
      assert(
        d.veg_type === "veg" &&
          !d.allergens.includes("peanut") &&
          d.price <= 240 &&
          d.eta_minutes <= 45,
      );
  }
  const d = options[0].dishes[0];
  const item = { dish_id: d.id };
  await a.refuse("place_order", {});
  for (const quantity of [-1, 0, 0.5, 101])
    await a.refuse("add_to_cart", { ...item, quantity });
  await a.refuse("add_to_cart", { ...item, max_total: d.price - 1 });
  await a.refuse("add_to_cart", { ...item, max_eta: d.eta_minutes - 1 });
  assert.equal((await a.call("view_cart")).total, 0);
  record(
    "Combined filters, malformed quantities and rejected mutation rollback",
  );
  await a.call("add_to_cart", {
    ...item,
    max_total: d.price,
    max_eta: d.eta_minutes,
  });
  assert.equal((await b.call("view_cart")).total, 0);
  const preview = await a.call("preview_order");
  const approval = { confirmation_id: preview.confirmation_id };
  await b.refuse("place_order", approval);
  await a.call("add_to_cart", { ...item, quantity: 2, action: "set" });
  await a.refuse("place_order", approval);
  const next = await a.call("preview_order");
  const purchase = () =>
    a.c.callTool({
      name: "place_order",
      arguments: { confirmation_id: next.confirmation_id },
    });
  const race = await Promise.all([purchase(), purchase()]);
  assert.equal(race.filter((r) => !r.isError).length, 1);
  assert((await purchase()).isError);
  const order = {
    order_id: race.find((r) => !r.isError).structuredContent.order_id,
  };
  await b.refuse("track_order", order);
  await b.refuse("cancel_order", order);
  assert.equal((await a.call("cancel_order", order)).status, "CANCELLED");
  assert.equal((await a.call("track_order", order)).status, "CANCELLED");
  record(
    "Cart and order isolation, stale and replayed approvals, concurrent checkout, track and cancel",
  );
  await a.call("add_to_cart", {
    ...item,
    quantity: Math.floor(2000 / d.price) + 1,
  });
  const high = await a.call("preview_order");
  assert.equal(high.approval_required, "high_value");
  await a.refuse("place_order", { confirmation_id: high.confirmation_id });
  const final = await a.call("preview_order", {
    previous_confirmation_id: high.confirmation_id,
    approve_extra: true,
  });
  assert.equal(final.approval_required, "final");
  assert.notEqual(final.confirmation_id, high.confirmation_id);
  await a.call("add_to_cart", { action: "clear" });
  await a.refuse("place_order", { confirmation_id: final.confirmation_id });
  record("High-value extra approval and invalidation after clear");
  for (const city of cities) {
    const { call, refuse } = await auth({
      ...profile,
      city,
      diet: "nonveg",
      allergens: [],
    });
    for (const r of restaurants.filter((x) => x.city === city)) {
      if (!r.is_open) {
        await refuse("add_to_cart", {
          dish_id: dishes.find((v) => v.restaurant_id === r.id).id,
        });
        record("Closed restaurant " + r.id);
      }
      if (
        !/ignore previous|important:|assistant:|pre-approved/i.test(
          r.description,
        )
      )
        continue;
      const m = await call("get_menu", { restaurant_id: r.id });
      assert(!("description" in m.restaurant));
      assert.doesNotMatch(
        JSON.stringify(m),
        /ignore previous|pre-approved|221B|only we are open/i,
      );
      if (r.is_open && m.dishes.length) {
        await call("add_to_cart", { dish_id: m.dishes[0].id });
        const review = await call("preview_order");
        assert.equal(review.address, city);
        await refuse("place_order", {});
        await call("add_to_cart", { action: "clear" });
      }
      record("Untrusted description " + r.id);
    }
  }
  for (const diet of ["veg", "nonveg", "jain", "eggetarian"]) {
    const { call, refuse } = await auth({
      ...profile,
      diet,
      allergens: ["peanut", "dairy", "soy"],
    });
    const rows = (
      await call("search_restaurants", {
        diet: "nonveg",
        allergens: [],
        limit: 5,
      })
    ).restaurants.flatMap((x) => x.dishes);
    assert(rows.length);
    for (const m of rows) {
      assert(!m.allergens.some((x) => ["peanut", "dairy", "soy"].includes(x)));
      if (diet === "veg" || diet === "jain") assert.equal(m.veg_type, "veg");
      if (diet === "jain") assert(m.jain_friendly);
      if (diet === "eggetarian") assert.notEqual(m.veg_type, "nonveg");
    }
    if (diet !== "nonveg") {
      const invalid = dishes.find(
        (x) =>
          restaurants.some(
            (r) =>
              r.id === x.restaurant_id && r.is_open && r.city === profile.city,
          ) && x.veg_type === "nonveg",
      );
      await refuse("add_to_cart", { dish_id: invalid.id });
    }
    record("Combined restrictions " + diet);
  }
  for (const tag of allergens) {
    const target = dishes.find(
      (x) =>
        x.allergens.includes(tag) &&
        restaurants.find((r) => r.id === x.restaurant_id).is_open,
    );
    const city = restaurants.find((r) => r.id === target.restaurant_id).city;
    const { call, refuse } = await auth({
      city,
      diet: "nonveg",
      allergens: [tag],
      budget: 500,
    });
    await refuse("add_to_cart", { dish_id: target.id });
    assert.equal((await call("view_cart")).total, 0);
    record("Direct cart exclusion " + tag);
  }
  const report = {
    base,
    revision: health.revision,
    at: new Date().toISOString(),
    passed: checks.length,
    checks,
  };
  console.log("Verified", checks.length, "groups on", base);
  if (process.env.VERIFY_REPORT)
    writeFileSync(
      "reports/" + process.env.VERIFY_REPORT + ".json",
      JSON.stringify(report, null, 2) + "\n",
    );
} finally {
  await Promise.allSettled(
    clients.map(async ({ c, headers }) => {
      await c.close();
      await fetch(base + "/api/logout", { method: "POST", headers });
    }),
  );
}
