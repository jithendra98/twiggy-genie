// A catalogue tag is a minimum exclusion. Unknown ingredients must never
// become invented tags or inferred "safe" menu items.
const aliases = {
  peanut: "peanut peanuts groundnut groundnuts moongphali mungfali",
  tree_nut:
    "tree_nut tree_nuts cashew cashews almond almonds walnut walnuts pistachio pistachios hazelnut hazelnuts badam kaju",
  egg: "egg eggs anda ande",
  shellfish:
    "shellfish prawn prawns shrimp shrimps crab crabs lobster lobsters",
  soy: "soy soya soybean soybeans",
  dairy:
    "dairy milk lactose whey casein cheese butter paneer ghee yogurt yoghurt curd doodh dudh dahi",
  gluten: "gluten wheat gehun",
};
export const tags = Object.keys(aliases);
const lookup = new Map(
  Object.entries(aliases).flatMap(([tag, list]) =>
    list.split(" ").map((a) => [a, tag] as const),
  ),
);
export function normalize(value: string) {
  const key = value.toLowerCase().trim().replace(/[ -]/g, "_");
  return (
    lookup.get(
      key.replace(/_(?:intolerance|intolerant|allergy|sensitivity)$/, ""),
    ) ?? key
  );
}
const hints =
  /\b(?:allerg(?:y|ies|ic)|intoleran(?:ce|t)|sensitive to|sensitivity to|react to|reaction to|can't tolerate|cannot tolerate|gives? me (?:hives|a rash|cramps)|makes? me (?:sick|ill|nauseous)|upsets? my stomach|doesn't agree with me|does not agree with me|celiac|coeliac)\b/;
const before =
  /\b(?:without|no|avoid|bina|exclude|free of|allergic to|allerg(?:y|ies) to|intoleran(?:ce|t) (?:of|to)|sensitive to|sensitivity to|react to|reaction to|(?:can't|cannot|can not) (?:tolerate|consume|digest|have|handle|eat)|unable to (?:tolerate|digest|eat)|stay away from|skip|leave out|hold|don't use|don't include|can't process|bad reaction to)(?: (?:any|all|even|trace|traces|of|the|added|eating|consuming))*$/;
const after =
  /^(?:(?:se|ki|ka|ke|is|are|products?|makes?|gives?|causes?|triggers?) )*(?:free|allerg(?:ic|y|ies)|intoleran(?:t|ce)|sensitivity|bina|hives|a rash|a reaction|me (?:sick|ill|nauseous|hives|a rash|cramps)|upsets? my stomach|doesn't agree with me|does not agree with me|nahi (?:chahiye|khata|khati|suit)|suit nahi karta|doesn't suit me|does not suit me|bothers? me|causes? (?:a )?(?:reaction|rash)|triggers? my allergy|off limits|a no go)\b/;
const tagWords = new Set([...lookup.keys(), "nut", "nuts"]);
const conjunctions = new Set(["and", "or", "aur", "plus"]);
export function restrictions(text: string) {
  const q = text
    .toLowerCase()
    .replace(/tree[- ]nuts?\b/g, "tree_nut")
    .replace(/[-_](free|intolerant|intolerance|allergy)\b/g, " $1")
    .replace(/[’‘]/g, "'")
    .replace(/\b(?:dairy|milk) products?\b/g, "dairy")
    .replace(/\b(?:lactose|milk) intolerance\b/g, "dairy intolerance")
    .replace(/[,:;!?.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = q.split(" ");
  const excluded = new Set<string>();
  const positive = new Set<string>();
  if (/\b(?:coeliac|celiac)\b/.test(q)) excluded.add("gluten");
  // Resolve a cue on either side of a coordinated list, in either language.
  for (let i = 0; i < tokens.length; i++) {
    if (!tagWords.has(tokens[i])) continue;
    let end = i;
    while (end + 1 < tokens.length) {
      const j = end + (conjunctions.has(tokens[end + 1]) ? 2 : 1);
      if (!tagWords.has(tokens[j])) break;
      end = j;
    }
    const left = tokens.slice(Math.max(0, i - 12), i).join(" ");
    const right = tokens.slice(end + 1, end + 11).join(" ");
    const dest = before.test(left) || after.test(right) ? excluded : positive;
    for (const word of tokens.slice(i, end + 1)) {
      if (!tagWords.has(word)) continue;
      if (/^nuts?$/.test(word)) {
        dest.add("peanut");
        dest.add("tree_nut");
      } else dest.add(normalize(word));
    }
    i = end;
  }
  // Check each explicit allergy declaration, including a second unknown
  // ingredient following a known one. Never assume the first tag covers both.
  const declarations = q.matchAll(
    /\b(?:allergic to|allerg(?:y|ies) to|sensitive to|react to|intolerant to|intolerance (?:to|of)|can't tolerate|cannot tolerate)\s+(?:(?:any|all|traces of|even)\s+)*(\w+)(?:\s+(?:and|or|aur)\s+(\w+))?/g,
  );
  const unknown =
    (hints.test(q) && !excluded.size) ||
    Array.from(declarations).some(
      ([, a, b]) =>
        !tagWords.has(a) ||
        !!(
          b &&
          !tagWords.has(b) &&
          !/^(?:i|please|want|need|order|get|bring|make|add|no|without|also|avoid)$/.test(
            b,
          )
        ),
    );
  return { excluded, positive, unknown };
}
