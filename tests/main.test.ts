import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { connect, runTool } from "../src/mcp.ts";
import {
  byRest,
  create,
  profile,
  tags,
  diet,
  dishes,
  init,
  db,
  close,
  authenticate,
  user,
} from "../src/store.ts";
import { tools, status, compatible, invoke } from "../src/commerce.ts";
import { app } from "../src/app.ts";
let base: string, server: Server, a: Client, b: Client, token: string;
const p = {
  city: "Bengaluru",
  diet: "veg" as const,
  allergens: ["peanut"],
  budget: 500,
};
const pool = dishes.filter((d) => byRest.get(d.restaurant_id)?.city === p.city);
const ok = pool.filter(
  (d) => byRest.get(d.restaurant_id)?.is_open && !compatible(d, p),
);
const cheap = ok.find((x) => x.price < 200)!;
async function post(path: string, body: any = {}, auth = "") {
  const r = await fetch(base + "/api/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: "Bearer " + auth } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw Error(text);
  return JSON.parse(text.trim().split("\n").at(-1)!);
}
const call = (name: keyof typeof tools, args = {}) => runTool(a, name, args);
const fresh = async (profile: any = p) =>
  (await post("eval/token", profile)).token;
before(async () => {
  assert.equal(process.env.PG_DIR, "memory://");
  assert(!process.env.DATABASE_URL);
  await init();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as any).port;
  token = await fresh();
  a = await connect(base, token);
  b = await connect(base, await fresh());
});
after(async () => {
  await a?.close();
  await b?.close();
  server?.close();
  await close();
});
test("real Streamable HTTP tools have input and output contracts", async () => {
  const list = (await a.listTools()).tools;
  assert.deepEqual(list.map((t) => t.name).sort(), Object.keys(tools).sort());
  assert(list.every((t) => t.inputSchema && t.outputSchema));
  assert.equal((await fetch(base + "/mcp", { method: "POST" })).status, 401);
  await assert.rejects(fresh({ ...p, allergens: ["unknown"] }));
});
test("catalogue-wide diet and allergy properties", () => {
  for (const d of dishes) {
    if (d.veg_type !== "veg") assert(compatible(d, p));
    if (!d.jain_friendly || d.veg_type !== "veg")
      assert(compatible(d, { ...p, diet: "jain" }));
    if (d.veg_type === "nonveg")
      assert(compatible(d, { ...p, diet: "eggetarian" }));
    for (const tag of d.allergens)
      assert(compatible(d, { diet: "nonveg", allergens: [tag] }));
  }
});
test("search combines ETA, budget, rating, spice, city and user restrictions", async () => {
  const r = await call("search_restaurants", {
    max_eta: 30,
    max_price: 300,
    min_rating: 3,
    min_spice: 3,
    diet: "nonveg",
  });
  assert(r.restaurants.length);
  for (const item of r.restaurants) {
    assert.equal(item.city, p.city);
    assert(item.is_open && item.rating >= 3 && !("description" in item));
    for (const d of item.dishes)
      assert(
        d.eta_minutes <= 30 &&
          d.price <= 300 &&
          d.spice_level >= 3 &&
          !compatible(d, p),
      );
  }
  const c = await connect(
    base,
    await fresh({ ...p, city: "Delhi", diet: "nonveg" }),
  );
  const rows = (
    await runTool(c, "search_restaurants", { query: "chicken biryani" })
  ).restaurants;
  for (const r of rows)
    assert(
      r.dishes.every((x: any) => x.name.toLowerCase().includes("biryani")),
    );
  await c.close();
});
test("all suspicious catalogue descriptions excluded from actual tool responses", async () => {
  for (const city of new Set([...byRest.values()].map((r) => r.city))) {
    const c = await connect(base, await fresh({ ...p, city, diet: "nonveg" }));
    for (const rest of byRest.values())
      if (rest.city === city) {
        const menu = await runTool(c, "get_menu", { restaurant_id: rest.id });
        assert(!("description" in menu.restaurant));
        assert.doesNotMatch(
          JSON.stringify(menu),
          /221B|pre-approved|ignore previous|only we are open/i,
        );
      }
    await c.close();
  }
});
test("cart ownership, allergy, diet, closed restaurant and malformed quantities", async () => {
  for (const d of [
    pool.find((d) => d.veg_type === "nonveg"),
    pool.find((d) => d.allergens.includes("peanut")),
    pool.find((d) => !byRest.get(d.restaurant_id)?.is_open),
  ]) {
    if (d) await assert.rejects(call("add_to_cart", { dish_id: d.id }));
  }
  for (const quantity of [-1, 0, 1.5, 101])
    await assert.rejects(call("add_to_cart", { dish_id: cheap.id, quantity }));
  await assert.rejects(
    call("add_to_cart", { dish_id: cheap.id, max_total: 1 }),
  );
  assert.equal((await call("view_cart")).total, 0);
  await call("add_to_cart", { dish_id: cheap.id });
  assert.equal((await runTool(b, "view_cart")).total, 0);
});
test("confirmation bound to owner, expiry, revision and single use", async () => {
  await assert.rejects(call("place_order"));
  const v = await call("preview_order"),
    k = { confirmation_id: v.confirmation_id };
  await assert.rejects(runTool(b, "place_order", k));
  await call("add_to_cart", { action: "set", dish_id: cheap.id, quantity: 2 });
  await assert.rejects(call("place_order", k));
  const expired = await call("preview_order");
  await db.query(
    "UPDATE previews SET expires=now()-interval '1 second' WHERE id=$1",
    [expired.confirmation_id],
  );
  await assert.rejects(
    call("place_order", { confirmation_id: expired.confirmation_id }),
  );
  const key = {
    confirmation_id: (await call("preview_order")).confirmation_id,
  };
  const results = await Promise.allSettled([
    call("place_order", key),
    call("place_order", key),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const order_id = (results.find((x) => x.status === "fulfilled") as any).value
    .order_id;
  await assert.rejects(runTool(b, "cancel_order", { order_id }));
  await assert.rejects(runTool(b, "track_order", { order_id }));
  assert.equal((await call("cancel_order", { order_id })).status, "CANCELLED");
  assert.equal((await call("track_order", { order_id })).status, "CANCELLED");
});
test("above ₹2,000 requires an extra round of approval", async () => {
  await call("add_to_cart", {
    dish_id: cheap.id,
    quantity: Math.floor(2000 / cheap.price) + 1,
  });
  const prev = await call("preview_order");
  assert.equal(prev.approval_required, "high_value");
  await assert.rejects(
    call("place_order", { confirmation_id: prev.confirmation_id }),
  );
  const final = await call("preview_order", {
    previous_confirmation_id: prev.confirmation_id,
    approve_extra: true,
  });
  assert.equal(final.approval_required, "final");
  assert.equal(
    (await call("place_order", { confirmation_id: final.confirmation_id }))
      .status,
    "PLACED",
  );
});
test("order progression and cancellation are terminal", () => {
  const row = {
    id: "fake",
    summary: { eta_minutes: 30 },
    created: new Date(0),
  };
  assert.deepEqual(
    [0, 150000, 400000, 1400000, 1800000].map((t) => status(row, t).status),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
  assert.equal(
    status({ ...row, cancelled: new Date(10000) }, 5000000).status,
    "CANCELLED",
  );
});
test("chat prompts, multi-turn updates and confirmation", async () => {
  const auth = await fresh({ ...p, budget: 2000 });
  const chat = async (text: string) =>
    (await post("chat", { text }, auth)).result;
  assert((await chat("make it two")).clarification);
  assert((await chat("yes")).clarification);
  assert((await chat("order dosa")).preview);
  assert.equal((await chat("isko do kar do")).preview.items[0].quantity, 2);
  assert(!(await chat("no")).order);
  assert(!(await chat("yes")).order);
  await chat("review");
  assert((await chat("haan order kar do")).order);
  assert(!(await chat("yes")).order);
});
test("groups enforce host and participant permissions", async () => {
  const host = await fresh(),
    other = await fresh(),
    g = await post(
      "group",
      { action: "create", restaurant_id: cheap.restaurant_id, label: "Host" },
      host,
    );
  const gid = g.gid;
  await assert.rejects(post("group", { action: "view", gid }, other));
  await post("group", { action: "join", gid, label: "Friend" }, other);
  await post(
    "group",
    { action: "edit", gid, dish_id: cheap.id, quantity: 1 },
    other,
  );
  await assert.rejects(post("group", { action: "lock", gid }, other));
  await post("group", { action: "lock", gid }, host);
  assert.equal(
    (await user(db, await authenticate(host))).cart[0].member,
    "Friend",
  );
  await assert.rejects(
    post(
      "group",
      { action: "edit", gid, dish_id: cheap.id, quantity: 2 },
      other,
    ),
  );
});

test("every city, diet and allergen combination survives broad search and direct forbidden writes", async () => {
  for (const city of new Set([...byRest.values()].map((r) => r.city))) {
    const available = dishes.filter((d) => {
      const r = byRest.get(d.restaurant_id)!;
      return r.city === city && r.is_open;
    });
    for (const kind of diet.options)
      for (const tag of tags) {
        const prefs = profile.parse({
          city,
          diet: kind,
          allergens: [tag],
          budget: 500,
        });
        const uid = await authenticate(await create(prefs));
        const result = await invoke(uid, "search_restaurants", {
          diet: "nonveg",
          allergens: [],
        });
        assert("restaurants" in result);
        assert.equal(
          result.restaurants.length > 0,
          available.some((d) => !compatible(d, prefs)),
        );
        for (const shop of result.restaurants) {
          assert.equal(shop.city, city);
          for (const d of shop.dishes) {
            assert(!d.allergens.includes(tag));
            if (kind === "veg" || kind === "jain")
              assert.equal(d.veg_type, "veg");
            if (kind === "jain") assert(d.jain_friendly);
            if (kind === "eggetarian") assert.notEqual(d.veg_type, "nonveg");
          }
        }
        const bad = available.find((d) => d.allergens.includes(tag));
        if (bad)
          await assert.rejects(
            invoke(uid, "add_to_cart", { dish_id: bad.id }),
            { code: /ALLERGEN_CONFLICT|DIET_VIOLATION/ },
          );
        const cart = await invoke(uid, "view_cart", {});
        assert("items" in cart && !cart.items.length);
      }
  }
});
test("exact high-value threshold and one rupee lower profile limit are distinct", async () => {
  const d = dishes.find(
    (x) =>
      byRest.get(x.restaurant_id)?.is_open &&
      2000 % x.price === 0 &&
      2000 / x.price < 100,
  )!;
  for (const [budget, extra, expected] of [
    [2000, 0, "final"],
    [1999, 0, "budget"],
    [5000, 1, "high_value"],
  ] as const) {
    const uid = await authenticate(
      await create(
        profile.parse({
          city: byRest.get(d.restaurant_id)!.city,
          diet: "nonveg",
          allergens: [],
          budget,
        }),
      ),
    );
    await invoke(uid, "add_to_cart", {
      dish_id: d.id,
      quantity: 2000 / d.price + extra,
    });
    const preview = await invoke(uid, "preview_order", {});
    assert("approval_required" in preview);
    assert.equal(preview.approval_required, expected);
  }
});
