// Only synthetic data is used. No external inference provider.
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3030";
const post = (path, body, token) =>
  fetch(base + "/api/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
const { token } = await (
  await post("eval/token", {
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
  })
).json();
assert(token);
try {
  const response = await post(
    "chat",
    {
      text: "Suggest a crispy South Indian crepe made with fermented lentils, below 450 rupees",
      useAI: true,
    },
    token,
  );
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  const result = events.at(-1)?.result;
  console.log(
    events.filter((x) => x.notice || x.usage || x.tool),
    result?.text,
    result?.options?.map((x) => x.name),
  );
  assert(result && !result.order && !result.preview);
  assert(!events.some((x) => ["place_order", "add_to_cart"].includes(x.tool)));
  for (const task of ["intent classification", "semantic ranking"]) {
    assert(
      events.some((x) => x.usage?.local && x.usage.model.includes(task)),
      "Missing local model task " + task,
    );
  }
  assert(
    result.options?.every(
      (d) =>
        d.veg_type === "veg" &&
        d.price <= 450 &&
        !d.allergens.includes("peanut"),
    ) && result.options.length,
  );
} finally {
  await post("logout", {}, token);
}
