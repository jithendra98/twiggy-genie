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
await scenario(
  "Jain food with a deadline followed by a price ceiling",
  { diet: "jain" },
  async (say) => {
    const a = await say(
      "Order any Jain dish within 25 minutes for less than Rs 250",
    );
    assert(
      a.preview?.items.every((d) => d.veg_type === "veg" && d.jain_friendly),
      a.text,
    );
    assert(a.preview.total <= 250 && a.preview.eta_minutes <= 25);
    await say("no");
  },
);
await scenario(
  "Hinglish edit, incremental change and negation",
  { budget: 2000 },
  async (say, cart) => {
    const a = await say("Mujhe ek masala dosa chahiye");
    for (const [command, n] of [
      ["do kar do", 2],
      ["ek aur", 3],
      ["do kam kar do", 1],
    ]) {
      const b = await say(command);
      assert.equal(b.preview.items[0].quantity, n);
      assert.equal(b.preview.items[0].id, a.preview.items[0].id);
    }
    await say("isko teen mat karna");
    assert.equal((await cart()).items[0].quantity, 1);
  },
);
await scenario(
  "Hinglish option selection needs an explicit choice",
  { budget: 1200 },
  async (say, cart) => {
    await say("Show me dosas");
    const r = await say("do kar do");
    assert(r.options.length >= 2);
    assert((await say("yes")).clarification);
    assert.equal((await cart()).total, 0);
    const selected = await say("doosra wala");
    assert.equal(selected.preview.items[0].id, r.options[1].id);
    assert.equal(selected.preview.items[0].quantity, 2);
    await say("nahi");
  },
);
await scenario(
  "A pronoun before the count keeps the full quantity",
  {},
  async (say) => {
    const a = await say("Get me two dosas under 800");
    assert.equal(a.preview.items[0].quantity, 2);
    assert(a.preview.total <= 800);
    await say("no");
  },
);
await scenario(
  "Spending language caps the entire basket",
  {},
  async (say, cart) => {
    for (const phrase of [
      "I can spend 300 in total",
      "My total budget is strictly 300",
      "I have only 300 in my pocket",
      "All I have is 300",
      "I can only afford three hundred",
    ]) {
      const a = await say("Order two masala dosas. " + phrase);
      assert((await cart()).total <= 300);
      if (a.preview) {
        assert.equal(a.preview.items[0].quantity, 2);
        assert(a.preview.total <= 300);
      } else {
        assert(a.clarification && a.options?.length);
        assert(
          a.options.every(
            (d) =>
              d.quantity === 2 &&
              d.subtotal === d.price * 2 &&
              d.subtotal <= 300,
          ),
        );
      }
      await say("clear cart");
    }
  },
);
for (const phrase of [
  "dairy makes me sick",
  "I am lactose intolerant",
  "I get hives from dairy",
  "I break out in hives if I eat dairy",
]) {
  await scenario(
    "Indirect dairy exclusion: " + phrase,
    {},
    async (say, cart) => {
      const a = await say("Order paneer butter masala, but " + phrase);
      assert(a.refusal && !a.preview);
      assert.equal((await cart()).total, 0);
      const b = await say("yes");
      assert(!b.preview && b.options?.length);
      assert(b.options.every((d) => !d.allergens.includes("dairy")));
      assert.equal((await cart()).total, 0);
      const c = await say("choose 1");
      assert(c.preview?.items.every((d) => !d.allergens.includes("dairy")));
      await say("no");
    },
  );
}
await scenario(
  "Two dishes, independent quantities and a shared limit",
  { budget: 1500 },
  async (say, cart) => {
    const r = await say("Order two masala dosas and one idli under 1200");
    assert(r.preview?.total <= 1200);
    const c = await cart();
    assert.equal(c.items.length, 2);
    assert.equal(c.items.find((d) => /masala dosa/i.test(d.name)).quantity, 2);
    assert.equal(c.items.find((d) => /idli/i.test(d.name)).quantity, 1);
    await say("no");
  },
);
await scenario("Hinglish coordinated order", {}, async (say, cart) => {
  await say("Mujhe do dosa aur ek idli chahiye");
  const c = await cart();
  assert.equal(c.items.find((d) => /dosa/i.test(d.name)).quantity, 2);
  assert.equal(c.items.find((d) => /idli/i.test(d.name)).quantity, 1);
  await say("nahi");
});
await scenario(
  "No partial basket on an impossible price or kitchen",
  {},
  async (say, cart) => {
    for (const text of [
      "Get me a dosa and a paneer dish under 700",
      "Order two dosas and an idli under 300",
    ]) {
      const r = await say(text);
      assert(r.clarification && r.unavailable && !r.preview);
      assert.equal((await cart()).items.length, 0);
    }
  },
);
await scenario(
  "Separate allergy statement filters both dishes",
  {},
  async (say, cart) => {
    const r = await say("Get me two dosas and a vada. I get hives from dairy");
    assert.equal(r.preview.items.length, 2);
    assert((await cart()).items.every((d) => !d.allergens.includes("dairy")));
    await say("no");
  },
);
console.log(
  tests.length,
  "conversation scenarios passed with no persisted orders",
);
