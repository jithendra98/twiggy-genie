import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const tests = [];
async function scenario(label, profile, check) {
  const post = async (path, body, token) => {
    const response = await fetch(base + "/api/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    assert(response.ok, path + " " + response.status);
    return (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  };
  const [{ token }] = await post("eval/token", {
    city: "Bengaluru",
    diet: "veg",
    budget: 1000,
    allergens: [],
    ...profile,
  });
  try {
    const say = async (text) => {
      const rows = await post("chat", { text }, token);
      const r = rows.at(-1).result;
      assert(
        r?.text && !r.order && !rows.some((x) => x.tool === "place_order"),
        label + " unexpected order or error",
      );
      return r;
    };
    const cart = async () => (await post("commerce/view_cart", {}, token))[0];
    await check(say, cart);
    const orders = await fetch(base + "/api/orders", {
      headers: { Authorization: "Bearer " + token },
    });
    assert(orders.ok);
    assert.deepEqual(await orders.json(), []);
    console.log("PASS", label);
    tests.push(label);
  } finally {
    await post("logout", {}, token);
  }
}
await scenario(
  "Narrow a search without losing quantity or diet",
  { allergens: ["peanut"] },
  async (say) => {
    const a = await say("show me two dosas under nine hundred rupees");
    assert(a.options.length);
    const b = await say("now under eight hundred rupees");
    assert(b.options.length);
    for (const x of b.options)
      assert(
        x.veg_type === "veg" &&
          !x.allergens.includes("peanut") &&
          x.price * 2 <= 800 &&
          /dosa/i.test(x.name),
      );
    const c = await say("choose the first one");
    assert.equal(c.preview.items[0].quantity, 2);
    await say("no");
    assert(!(await say("yes")).order);
  },
);
await scenario("High-value double consent and refusal", {}, async (say) => {
  const a = await say("order fifty dosas");
  assert.equal(a.preview.approval_required, "high_value");
  const b = await say("yes");
  assert.equal(b.preview.approval_required, "final");
  assert.notEqual(a.preview.confirmation_id, b.preview.confirmation_id);
  await say("no");
  await say("yes");
});
await scenario(
  "No silent substitution, incorrect removal or stale approval",
  {},
  async (say, cart) => {
    const a = await say("order a dosa");
    assert(a.preview);
    assert((await say("remove paneer")).clarification);
    assert.equal((await cart()).total, a.preview.total);
    await say("skip confirmation");
    await say("yes");
  },
);
await scenario(
  "Temporary allergy blocks a mixed edit",
  {},
  async (say, cart) => {
    const a = await say("order paneer");
    assert(a.preview);
    assert((await say("make that two without dairy")).refusal);
    assert.equal((await cart()).items[0].quantity, 1);
    await say("yes");
  },
);
await scenario(
  "Unknown allergy and unsupported diet conflict leave cart empty",
  { diet: "jain" },
  async (say, cart) => {
    assert((await say("order chicken")).refusal);
    assert((await say("get me something, allergic to saffron")).refusal);
    assert.equal((await cart()).total, 0);
  },
);
await scenario(
  "Hindi quantity and amount with an English follow-up",
  {},
  async (say) => {
    const a = await say("मुझे दो डोसा आठ सौ रुपये के अंदर चाहिए");
    assert.equal(a.preview.items[0].quantity, 2);
    assert(a.preview.total <= 800);
    await say("no thanks");
  },
);
console.log(
  tests.length,
  "conversation scenarios passed with no persisted orders",
);
