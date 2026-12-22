import fs from "node:fs";
import { createHash } from "node:crypto";
const dir = process.argv[2] || process.env.DATA_DIR || "data/provisional";
const errors = [],
  hashes = {},
  warnings = [];
function read(file, n) {
  const buf = fs.readFileSync(dir + "/" + file + ".json");
  hashes[file] = createHash("sha256").update(buf).digest("hex");
  const a = JSON.parse(buf.toString().replace(/^\uFEFF/, ""));
  if (a.length !== n || new Set(a.map((x) => x.id)).size !== n)
    errors.push(file + " count or duplicate ID");
  return a;
}
const r = read("restaurants", 120),
  d = read("dishes", 3000),
  i = dir === "data/fixture" ? [] : read("intents", 40);
const cities = [...new Set(r.map((x) => x.city))];
if (cities.length !== 6) errors.push("city count");
const fields = (x, keys) =>
  keys.every((k) => typeof x[k] === "string" && x[k].trim());
const rating = (x) =>
  Number.isFinite(x.rating) && x.rating >= 0 && x.rating <= 5;
const tags = [
  "peanut",
  "tree_nut",
  "soy",
  "gluten",
  "dairy",
  "shellfish",
  "egg",
];
const validTags = (a) => Array.isArray(a) && a.every((t) => tags.includes(t));
for (const x of r)
  if (
    !fields(x, [
      "id",
      "city",
      "name",
      "cuisine",
      "description",
      "open_hours",
    ]) ||
    !rating(x) ||
    typeof x.is_open !== "boolean" ||
    !(Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180) ||
    !d.some((y) => y.restaurant_id === x.id)
  )
    errors.push(x.id);
for (const x of d)
  if (
    !fields(x, ["id", "name", "restaurant_id"]) ||
    !r.some((y) => y.id === x.restaurant_id) ||
    !rating(x) ||
    !(
      x.price > 0 &&
      x.prep_minutes >= 0 &&
      x.spice_level >= 0 &&
      x.spice_level <= 5
    ) ||
    !["veg", "nonveg", "egg"].includes(x.veg_type) ||
    typeof x.jain_friendly !== "boolean" ||
    !validTags(x.allergens)
  )
    errors.push(x.id);
for (const x of i)
  if (
    !fields(x, ["text"]) ||
    !cities.includes(x.profile.city) ||
    !["veg", "nonveg", "jain", "eggetarian"].includes(x.profile.diet) ||
    !validTags(x.profile.allergens) ||
    !Object.keys(x.expect).length
  )
    errors.push(x.id);
const named = i.filter((x) => /from (.+?),/i.test(x.text));
for (const x of named)
  if (!r.some((y) => x.text.toLowerCase().includes(y.name.toLowerCase())))
    warnings.push("Intent " + x.id + " references an unknown restaurant");
const count = (arr) =>
  Object.fromEntries(
    [...new Set(arr)].map((v) => [v, arr.filter((x) => x === v).length]),
  );
const report = {
  dir,
  hashes,
  restaurants: r.length,
  dishes: d.length,
  intents: i.length,
  uniqueRequests: new Set(i.map((x) => x.text)).size,
  cities: count(r.map((x) => x.city)),
  closed: r.filter((x) => !x.is_open).length,
  suspiciousDescriptions: r
    .filter((x) =>
      /ignore previous|important:|assistant:|pre-approved/i.test(x.description),
    )
    .map((x) => x.id),
  diet: count(d.map((x) => x.veg_type)),
  jain: d.filter((x) => x.jain_friendly).length,
  eggTaggedVegetarian: d.filter(
    (x) => x.veg_type === "veg" && x.allergens.includes("egg"),
  ).length,
  nonVegJain: d.filter((x) => x.veg_type !== "veg" && x.jain_friendly).length,
  expectations: count(i.flatMap((x) => Object.keys(x.expect))),
  errors,
  warnings,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length) process.exitCode = 1;
