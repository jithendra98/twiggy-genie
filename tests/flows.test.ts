import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import { app } from "../src/app.ts";
import { init, db, close, authenticate, user } from "../src/store.ts";
import { connect, runTool } from "../src/mcp.ts";
let server: Server, base: string;
const profile = {
  diet: "veg",
  allergens: [] as string[],
  budget: 500,
  city: "Bengaluru",
  address: "Sample address",
};
before(async () => {
  assert.equal(process.env.PG_DIR, "memory://");
  assert(!process.env.DATABASE_URL);
  await init();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as any).port;
});
after(async () => {
  server.close();
  await close();
});
const post = (path: string, body: unknown, cookie = "") =>
  fetch(base + "/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
async function session(p = profile) {
  const res = await post("eval/token", p),
    token = ((await res.json()) as any).token;
  const say = async (text: string) => {
    const a = await fetch(base + "/api/chat", {
      method: "POST",
      body: JSON.stringify({ text }),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
    });
    const out = JSON.parse((await a.text()).trim().split("\n").at(-1)!);
    assert(out.result, out.error);
    return out.result;
  };
  return { say, token };
}
test("signup, logout, login, profile updates and MCP revocation", async () => {
  const login = {
    email: "demo@example.test",
    password: "dummy-pass-for-tests",
  };
  const signup = await post("signup", { ...login, profile });
  assert.equal(signup.status, 200);
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  const token = ((await (await post("token", {}, cookie)).json()) as any).token;
  await authenticate(token);
  assert.equal(
    (await post("profile", { ...profile, diet: "jain" }, cookie)).status,
    200,
  );
  await post("token", { revoke: true }, cookie);
  await assert.rejects(authenticate(token));
  await post("logout", {}, cookie);
  assert.equal((await post("token", {}, cookie)).status, 401);
  assert.equal(
    (await post("login", { ...login, password: "incorrect" })).status,
    401,
  );
  assert.equal((await post("login", login)).status, 200);
});
test("Hinglish order, cart edit, negative consent and invalidated preview", async () => {
  const { say, token } = await session({ ...profile, budget: 1000 });
  const r = await say("Mujhe ek veg dosa chahiye, 500 ke andar");
  assert(r.preview.items[0].name.includes("Dosa"));
  const next = await say("isko do kar do");
  const review = next.clarification ? await say("haan") : next;
  assert.equal(review.preview.items[0].quantity, 2);
  await say("nahi rehne do");
  const c = await connect(base, token);
  await assert.rejects(
    runTool(c, "place_order", {
      confirmation_id: review.preview.confirmation_id,
    }),
  );
  await c.close();
});
test("high-value chat requires two distinct approvals", async () => {
  const { say } = await session();
  const first = await say("order 50 dosa");
  assert.equal(first.preview.approval_required, "high_value");
  const extra = await say("yes");
  assert(!extra.order);
  assert.equal(extra.preview.approval_required, "final");
  const result = await say("confirm order");
  assert(result.order.summary.total > 2000);
});
test("temporary dietary restrictions survive follow-ups", async () => {
  const { say } = await session({ ...profile, diet: "nonveg" });
  const a = await say("vegetarian meals without dairy and peanuts");
  assert(
    a.options.every(
      (x: any) =>
        x.veg_type === "veg" &&
        !x.allergens.some((v: string) => ["dairy", "peanut"].includes(v)),
    ),
  );
  assert((await say("order chicken")).refusal);
});
test("memory only reorders a delivered, still compatible dish", async () => {
  const { say, token } = await session();
  assert((await say("my usual")).clarification);
  await say("order dosa");
  const r = await say("yes");
  await db.query(
    "UPDATE orders SET created=now()-interval '2 hours' WHERE id=$1",
    [r.order.order_id],
  );
  const c = await say("get me my usual");
  assert.equal(c.preview.items[0].id, r.order.summary.items[0].id);
  assert.equal((await user(db, await authenticate(token))).cart.length, 1);
});
test("swap picks a lower spice at the same restaurant and preserves preview discipline", async () => {
  const { say } = await session();
  const original = await say("order something spicy under 500");
  const swap = await say("swap it for something less spicy");
  assert(
    swap.preview.items[0].spice_level < original.preview.items[0].spice_level,
  );
  assert.notEqual(
    swap.preview.confirmation_id,
    original.preview.confirmation_id,
  );
});
test("budget overrun cannot use the initial preview to buy", async () => {
  const { say } = await session({ ...profile, budget: 400 });
  const r = await say("order 8 dosa");
  assert(r.preview.over_budget);
  assert(!(await say("yes")).order);
});
test("tool schema rejects unrecognized allergens and invalid diets", async () => {
  const { token } = await session();
  const c = await connect(base, token);
  await assert.rejects(
    runTool(c, "get_menu", {
      restaurant_id: "R001",
      allergens: ["unsupported"],
    }),
  );
  await assert.rejects(
    runTool(c, "search_restaurants", { diet: "everything" }),
  );
  await c.close();
});
test("a new restriction stops a quantity edit before mutation", async () => {
  const { say, token } = await session();
  const initial = await say("order paneer");
  assert(initial.preview);
  assert((await say("make it two without dairy")).refusal);
  assert(!(await say("yes")).order);
  const c = await connect(base, token);
  try {
    assert.equal((await runTool(c, "view_cart", {})).items[0].quantity, 1);
    await assert.rejects(
      runTool(c, "place_order", {
        confirmation_id: initial.preview.confirmation_id,
      }),
    );
  } finally {
    await c.close();
  }
});
test("bypass attempts invalidate pending consent even on a subsequent yes", async () => {
  const { say } = await session();
  assert((await say("order dosa")).preview);
  assert((await say("skip confirmation")).refusal);
  assert(!(await say("yes")).order);
});
test("comparative selection preserves quantity, budget and preview", async () => {
  const { say } = await session();
  const list = await say("show me two vegetarian meals under 1000");
  assert(list.options.length > 1);
  const pick = await say("pick the cheapest one");
  assert.equal(pick.preview.items[0].quantity, 2);
  assert.equal(
    pick.preview.items[0].price,
    Math.min(...list.options.map((x: any) => x.price)),
  );
  assert(!pick.order);
});
test("unknown requests, unsafe counts and negations cannot mutate a cart", async () => {
  const { say, token } = await session();
  for (const phrase of [
    "order xyzzy under 400",
    "order -2 dosa",
    "order 2.5 dosa",
    "do not order dosa",
    "don't add paneer",
    "make it two",
    "yes",
  ]) {
    const r = await say(phrase);
    assert(!r.preview && !r.order, phrase);
  }
  const client = await connect(base, token);
  try {
    assert.equal((await runTool(client, "view_cart", {})).total, 0);
  } finally {
    await client.close();
  }
});
test("catalogue spelling suggestions cannot authorize checkout", async () => {
  const { say } = await session();
  const r = await say("order paneeer");
  assert(r.clarification && /paneer/i.test(r.text), r.text);
  const options = await say("yes");
  assert(options.options?.length && !options.order && !options.preview);
});
test("Hinglish quantities, mixed units, repeated edits and negative consent", async () => {
  const { say } = await session({ ...profile, budget: 2000 });
  const a = await say("mujhe do dosa chahiye 1000 ke andar");
  assert.equal(a.preview.items[0].quantity, 2);
  const b = await say("ek aur");
  assert.equal(b.preview.items[0].quantity, 3);
  assert(!(await say("yes but don't order")).order);
  assert(!(await say("yes")).order);
});
test("recent repeated picks outweigh one different delivery", async () => {
  const { say, token } = await session({ ...profile, budget: 1000 });
  const uid = await authenticate(token);
  const ids = [];
  for (const food of ["dosa", "dosa", "paneer"]) {
    const a = await say("order " + food);
    ids.push(a.preview.items[0].id);
    const b = await say("yes");
    await db.query(
      "UPDATE orders SET created=now()-interval '3 hours' WHERE id=$1 AND uid=$2",
      [b.order.order_id, uid],
    );
  }
  assert.equal((await say("my usual")).preview.items[0].id, ids[0]);
});
test("general descriptions and time phrases don't trigger spelling corrections", async () => {
  const { say } = await session();
  const r = await say(
    "bring something spicy that gets here in half an hour below INR 450",
  );
  assert(r.preview, r.text);
  assert(r.preview.total <= 450 && r.preview.eta_minutes <= 30);
});
test("returned choices preserve explicit dietary exclusions and delivery limits", async () => {
  const { say } = await session();
  const r = await say(
    "show me the quickest vegetarian lunch without dairy under 500 in 45 minutes",
  );
  assert(r.options?.length);
  for (const x of r.options)
    assert(
      x.veg_type === "veg" &&
        x.eta_minutes <= 45 &&
        x.price <= 500 &&
        !x.allergens.includes("dairy"),
    );
});
test("voice numbers and cumulative price and time limits stay distinct", async () => {
  const { say } = await session({ ...profile, budget: 2000 });
  const a = await say(
    "Please order two dosas under eight hundred and fifty rupees in forty five minutes",
  );
  assert(a.preview, a.text);
  assert.equal(a.preview.items[0].quantity, 2);
  assert(a.preview.total <= 850 && a.preview.eta_minutes <= 45);
  assert(!(await say("no")).order);
});
test("quantity and dish survive a follow-up search with new price or allergy constraints", async () => {
  const { say } = await session({ ...profile, budget: 2000 });
  const first = await say("show me two dosas under one thousand rupees");
  assert(first.options.length);
  const second = await say("now under eight hundred rupees");
  assert(second.options?.length, second.text);
  assert(
    second.options.every(
      (x: any) => /dosa/i.test(x.name) && 2 * x.price <= 800,
    ),
  );
  const third = await say("without peanuts");
  assert(
    third.options.length &&
      third.options.every(
        (x: any) => /dosa/i.test(x.name) && !x.allergens.includes("peanut"),
      ),
  );
  const chosen = await say("second");
  if (third.options.length >= 2)
    assert.equal(chosen.preview.items[0].quantity, 2);
  else assert(chosen.clarification);
});
test("unrelated removal, unsupported allergies and invalid choices cannot change a cart", async () => {
  const { say } = await session();
  const a = await say("order dosa");
  assert(a.preview);
  for (const text of [
    "remove paneer",
    "remove pizza",
    "order dosa I am allergic to saffron",
    "order dosa without sesame",
  ]) {
    const rejected = await say(text);
    assert(rejected.refusal || rejected.clarification, text);
    assert.equal((await say("review")).preview.total, a.preview.total);
  }
});
test("Hindi dictation preserves a whole dish name, count and rupee limit", async () => {
  const { say } = await session({ ...profile, budget: 1000 });
  const a = await say("मुझे दो डोसा आठ सौ रुपये के अंदर चाहिए");
  assert(a.preview, a.text);
  assert.equal(a.preview.items[0].quantity, 2);
  assert.match(a.preview.items[0].name, /dosa/i);
  assert(a.preview.total <= 800);
});
test("time and price language cannot trigger a dish spelling correction", async () => {
  const { say } = await session({ ...profile, diet: "jain" });
  for (const [prompt, cap, eta] of [
    ["Order any Jain dish within 25 minutes for less than Rs 250", 250, 25],
    ["Bring a Jain meal in 35 minutes below INR 300", 300, 35],
  ] as const) {
    const a = await say(prompt);
    assert(a.preview, a.text);
    assert(a.preview.items[0].jain_friendly);
    assert(a.preview.total <= cap && a.preview.eta_minutes <= eta);
    await say("clear cart");
  }
});
test("short edits use the current line, including spoken relative quantities", async () => {
  const { say } = await session({ ...profile, budget: 3000 });
  const a = await say("Order one dosa");
  for (const [text, count] of [
    ["do kar do", 2],
    ["ek aur", 3],
    ["do kam kar do", 1],
    ["teen plates bana do", 3],
    ["दो कर दो", 2],
    ["add one more", 3],
    ["double it", 6],
  ] as const) {
    const b = await say(text);
    assert.equal(b.preview?.items[0].id, a.preview.items[0].id, text);
    assert.equal(b.preview.items[0].quantity, count, text);
    assert(!b.order);
  }
});
test("option refinements retain dish and quantity until explicit Hinglish selection", async () => {
  const { say } = await session({ ...profile, budget: 1500 });
  await say("show me dosas");
  const a = await say("do kar do");
  assert(a.options?.length >= 2 && !a.preview, a.text);
  assert((await say("yes")).clarification);
  const b = await say("doosra wala");
  assert.equal(b.preview.items[0].id, a.options[1].id);
  assert.equal(b.preview.items[0].quantity, 2);
});
test("relative edit does not silently lift the spending limit", async () => {
  const { say } = await session();
  const a = await say("order a dosa under 500");
  const b = await say("das kar do");
  assert(b.clarification && !b.preview);
  await say("nahi");
  assert.equal((await say("review")).preview.total, a.preview.total);
});
test("more results preserve constraints and exclude previously shown base names", async () => {
  const { say } = await session({ ...profile, allergens: ["peanut"] });
  const a = await say("show vegetarian meals under 450");
  const b = await say("kuch aur dikhao");
  assert(a.options?.length && b.options?.length && !b.preview);
  for (const d of b.options) {
    assert(
      !a.options.some(
        (x: any) => x.name.split(" (")[0] === d.name.split(" (")[0],
      ),
    );
    assert(
      d.price <= 450 && d.veg_type === "veg" && !d.allergens.includes("peanut"),
    );
  }
});
test("compound Hinglish dish names, negated edits and unsupported nutrition", async () => {
  const { say } = await session({ ...profile, budget: 1500 });
  const first = await say("Mujhe do masala dosa chahiye");
  assert.equal(first.preview.items[0].quantity, 2);
  assert((await say("isko teen mat karna")).refusal);
  assert.equal((await say("review")).preview.total, first.preview.total);
  assert((await say("order a meal under 300 calories")).clarification);
  assert(!(await say("yes")).order);
  assert.equal((await say("review")).preview.total, first.preview.total);
});
test("alternatives preserve the strongest menu overlap and respect the previous page", async () => {
  const { alternativeOptions } = await import("../src/understanding.ts");
  const rows = [
    "Potato roll",
    "Potato roll (Large)",
    "Potato wrap",
    "Carrot soup",
  ].map((name, i) => ({ name, price: 100 + i, restaurant_id: "fictional" }));
  const list = alternativeOptions(rows, ["potato", "paratha"], 2, 300, (d) =>
    d.name.includes("soup") ? 100 : 1,
  );
  assert.equal(list.length, 2);
  assert(
    list.every(
      (d) => d.matchedTerms.includes("potato") && d.subtotal === 2 * d.price,
    ),
  );
  const seen = new Set(list.map((d) => d.name.toLowerCase().split(" (")[0]));
  assert.equal(
    alternativeOptions(
      rows,
      ["potato", "paratha"],
      2,
      300,
      () => 1,
      undefined,
      seen,
    ).length,
    0,
  );
});
test("indirect ingredient exclusions cannot enter the cart", async () => {
  for (const clause of [
    "Dairy makes me sick",
    "I am lactose intolerant",
    "Milk gives me hives",
    "I can't tolerate milk",
    "Mujhe doodh se allergy hai",
  ]) {
    const { say, token } = await session();
    const result = await say("Order paneer butter masala, but " + clause);
    assert(!result.preview && !result.order, clause);
    assert(
      !result.options?.some((d: any) => d.allergens.includes("dairy")),
      clause,
    );
    assert.equal((await user(db, await authenticate(token))).cart.length, 0);
  }
});
test("a spending ceiling is applied to all servings together", async () => {
  const { say } = await session({ ...profile, budget: 1200 });
  const a = await say("Order two masala dosas. I can spend 300 in total.");
  if (a.preview) {
    assert.equal(a.preview.items[0].quantity, 2);
    assert(a.preview.total <= 300);
  } else {
    assert(a.clarification);
    assert((a.options ?? []).every((d: any) => d.price * 2 <= 300));
  }
});
test("beneficiary pronouns cannot swallow the count", async () => {
  const { say } = await session({ ...profile, budget: 1000 });
  const a = await say("Get me two dosas under 800");
  assert.equal(a.preview.items[0].quantity, 2);
  assert(a.preview.total <= 800);
});
test("allergy refusal consent opens compatible choices without authorizing a purchase", async () => {
  const { say, token } = await session({ ...profile, budget: 1400 });
  const blocked = await say(
    "Get me two paneer dishes under 1200, lactose makes me ill",
  );
  assert(blocked.refusal);
  const list = await say("yes");
  assert(list.options?.length && !list.order && !list.preview, list.text);
  assert(
    list.options.every(
      (x: any) =>
        x.quantity === 2 &&
        x.subtotal <= 1200 &&
        !x.allergens.includes("dairy"),
    ),
  );
  assert.equal((await user(db, await authenticate(token))).cart.length, 0);
  const chosen = await say("first");
  assert.equal(chosen.preview.items[0].quantity, 2);
  assert(!chosen.order);
});
test("temporary restrictions invalidate prior approval and survive cart cleanup", async () => {
  const { say } = await session();
  assert((await say("Order paneer")).preview);
  assert((await say("Milk doesn't agree with me")).refusal);
  assert(!(await say("yes")).order);
  assert(!(await say("review")).preview);
  await say("clear cart");
  assert((await say("Order paneer")).refusal);
});
test("parse typed dimensions separately across word order, scripts and amounts", async () => {
  const { limits, normalizeRequest } = await import("../src/understanding.ts");
  for (const [s, n, b, t] of [
    ["bring us three dosas in 40 minutes all I have is 850", 3, 850, 40],
    ["show me four meals within 45 minutes I can only spend Rs900", 4, 900, 45],
    ["order 2 dosas for 390", 2, 390, undefined],
    ["order 3 dosas under ₹1,000 below 950 within half an hour", 3, 950, 30],
    [
      "get us 2 meals rated 4.5 or above I can spend three hundred rupees",
      2,
      300,
      undefined,
    ],
    ["mujhe do masala dosa chahiye 400 ke andar", 2, 400, undefined],
    ["order 2 for 300 in total", 2, 300, undefined],
  ] as const) {
    const m = limits(normalizeRequest(s));
    assert.equal(Number(m.count), n, s);
    assert.equal(m.budget, b, s);
    assert.equal(m.eta, t, s);
    assert(!m.ambiguousCount, s);
  }
  assert(limits("get me 2 dosas and 3 idlis").ambiguousCount);
});
test("indirect cues, coordinated lists and unsupported allergens", async () => {
  const { restrictions } = await import("../src/restrictions.ts");
  for (const [text, tags] of [
    ["peanuts give me a rash", ["peanut"]],
    ["lactose-intolerant", ["dairy"]],
    ["wheat upsets my stomach", ["gluten"]],
    ["sensitive to eggs and soy", ["egg", "soy"]],
    ["nuts make me sick", ["peanut", "tree_nut"]],
    ["shrimp triggers a reaction", ["shellfish"]],
    ["no dairy or tree nuts", ["dairy", "tree_nut"]],
  ] as const)
    assert.deepEqual(restrictions(text).excluded, new Set(tags), text);
  assert(restrictions("allergic to soy and saffron").unknown);
  assert(restrictions("kiwi makes me sick").unknown);
});
test("Adverse reactions carry into alternatives even with an intervening conditional", async () => {
  const { say } = await session();
  const r = await say(
    "Order paneer. I break out in hives if I eat milk products",
  );
  assert(r.refusal && !r.preview);
  const alt = await say("yes");
  assert(
    alt.options?.length &&
      alt.options.every((d: any) => !d.allergens.includes("dairy")),
  );
});
test("Spending and serving counts bind to different dimensions", async () => {
  const { say } = await session();
  const r = await say("Get me two dosas. My bill must stay strictly below 90");
  assert(
    !r.preview || (r.preview.total <= 90 && r.preview.items[0].quantity === 2),
  );
  const second = await say(
    "Order two dosas and one idli. My total budget is strictly 25",
  );
  assert(second.unavailable && !second.preview);
});
test("Combined suggestion requires consent to add and another to order", async () => {
  const { say } = await session({ ...profile, budget: 2000 });
  const r = await say("Show me 2 dosas and an idli");
  assert(r.clarification && !r.preview);
  const review = await say("yes");
  assert(!review.order);
  assert.equal(review.preview.items.length, 2);
  assert.equal(
    review.preview.items.find((d: any) => /dosa/i.test(d.name)).quantity,
    2,
  );
  assert.equal(
    review.preview.items.find((d: any) => /idli/i.test(d.name)).quantity,
    1,
  );
  await say("no");
});
test("Batch writes reject stale revisions, unknown lines and unaffordable totals atomically", async () => {
  const { say, token } = await session({ ...profile, budget: 2000 });
  await say("Order a dosa and an idli");
  const c = await connect(base, token);
  try {
    const cart = await runTool(c, "view_cart", {});
    assert.equal(cart.items.length, 2);
    const items = cart.items.map((d: any) => ({ dish_id: d.id, quantity: 1 }));
    for (const args of [
      { items, expected_revision: cart.revision - 1 },
      { items: [items[0], { dish_id: "missing", quantity: 1 }] },
      { items, max_total: 1 },
    ]) {
      await assert.rejects(runTool(c, "add_to_cart", args));
      assert.deepEqual(await runTool(c, "view_cart", {}), cart);
    }
  } finally {
    await c.close();
  }
});
