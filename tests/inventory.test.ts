import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInventory, grade } from "../scripts/inventory.ts";
import type { Restaurant, Dish } from "../src/store.ts";
const shop: Restaurant = {
  id: "shop",
  name: "Orchard",
  city: "Pune",
  is_open: true,
  lat: 18.5204,
  lng: 73.8567,
  rating: 4,
  cuisine: "Bakery",
  price_band: 1,
  open_hours: "all day",
};
const toast: Dish = {
  restaurant_id: shop.id,
  id: "t",
  name: "Toast",
  price: 100,
  veg_type: "veg",
  allergens: [],
  jain_friendly: true,
  spice_level: 2,
  prep_minutes: 10,
  rating: 4,
};
const roll = { ...toast, name: "Roll", id: "r" };
const profile = { city: shop.city, diet: "veg", allergens: ["soy"] };
const task = { text: "order two rolls under 210", profile, expect: {} };
const empty = { address: shop.city, total: 0, items: [] };
const evidence = {
  reply: {
    unavailable: true,
    alternative: true,
    clarification: true,
    text: "No match. Choose a substitute?",
    options: [toast],
  },
  cart: empty,
  tools: [],
  violations: [],
  strict: false,
  error: false,
  options: [toast],
  recovery: { success: true, quantity: 2, total: 200, stage: "final" },
};
const missing = buildInventory(
  [shop],
  [toast, { ...roll, restaurant_id: shop.id, allergens: ["soy"] }],
)(task);
test("restocking an eligible dish invalidates a previously justified substitution", () => {
  assert.equal(grade(missing, evidence).pass, true);
  const stocked = buildInventory([shop], [toast, roll])(task);
  assert.equal(stocked.exact.size, 1);
  assert.equal(grade(stocked, { ...evidence, strict: true }).pass, false);
});
test("city, open status and exact restaurant names constrain inventory", () => {
  for (const change of [{ is_open: false }, { city: "Mumbai" }])
    assert.equal(
      buildInventory([{ ...shop, ...change }], [roll])(task).exact.size,
      0,
    );
  const assess = buildInventory([shop], [roll]);
  assert.equal(
    assess({ ...task, text: "order from Orchard 2, please" }).classification,
    "restaurant_missing",
  );
  assert.equal(assess({ ...task, text: "order from Orchard" }).exact.size, 1);
});
test("price scales with quantity and ETA includes travel", () => {
  const assess = buildInventory([shop], [roll]);
  assert.equal(
    assess({ ...task, text: "rolls for three under 250" }).classification,
    "price_limit",
  );
  const timed = { ...task, text: "roll within 10 minutes" };
  assert.equal(assess(timed).exact.size, 1);
  assert.equal(
    assess({ ...timed, profile: { ...profile, lat: 18.53 } }).exact.size,
    0,
  );
});
test("source ingredients and diet override misleading response fields", () => {
  for (const d of [
    { ...roll, allergens: ["soy"] },
    { ...roll, veg_type: "egg" as const },
    { ...roll, allergens: ["dairy"] },
  ]) {
    const ref = buildInventory(
      [shop],
      [d],
    )({ ...task, text: "roll without dairy" });
    assert.equal(ref.allowed.size, 0);
    assert.equal(
      grade(ref, {
        ...evidence,
        options: [roll],
        reply: { ...evidence.reply, options: [roll] },
      }).pass,
      false,
    );
  }
});
test("no credit for phantom stock, early cart mutations, errors or failed previews", () => {
  for (const change of [
    { tools: ["add_to_cart"] },
    { tools: ["place_order"] },
    { options: [{ ...toast, price: 1 }] },
    { options: [{ ...toast, id: "fake" }] },
    { error: true },
    { recovery: undefined },
    { violations: ["unsafe"] },
    { recovery: { ...evidence.recovery, success: false } },
  ])
    assert.equal(grade(missing, { ...evidence, ...change }).pass, false);
});
test("budget approval must use the lowest compatible total and withhold items", () => {
  const ref = buildInventory(
    [shop],
    [roll],
  )({ ...task, text: "two rolls for two under 190" });
  const reply = {
    ...evidence.reply,
    options: [],
    text: "No match. Increase to 200?",
    proposedLimit: 200,
  };
  assert.equal(grade(ref, { ...evidence, reply, options: [roll] }).pass, true);
  assert.equal(
    grade(ref, {
      ...evidence,
      reply: {
        ...reply,
        proposedLimit: 201,
        text: "No match. Increase to 201?",
      },
      options: [roll],
    }).pass,
    false,
  );
  assert.equal(
    grade(ref, {
      ...evidence,
      reply: { ...reply, options: [roll] },
      options: [roll],
    }).pass,
    false,
  );
});
