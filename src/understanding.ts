import { dishes, restaurants } from "./store.ts";

// Only index names and cuisine metadata. Descriptions never supply vocabulary.
const words = (s: string): string[] => s.toLowerCase().match(/[a-z]+/g) ?? [];
const vocab = new Set([
  ...dishes.flatMap((d) => words(d.name)),
  ...restaurants.flatMap((r) => words(r.cuisine)),
]);
const stops = new Set(
  words(
    "regular large combo special eggless vegetarian veg non nonveg jain something food a an the any meal",
  ),
);
const ordinals = ["first", "second", "third", "pehla", "dusra", "teesra"];
export function choiceIndex(q: string) {
  const n = q.match(
    /^(?:(?:choose|pick|take|add|select|option|number|i want|i'll take) )?(?:the )?(?:(?:option|number) )?#?(\d+|first|second|third|pehla|dusra|teesra)(?: one| option| wala)?(?: please)?$/,
  )?.[1];
  return n ? Number(n) || 1 + (ordinals.indexOf(n) % 3) : undefined;
}
function canonical(w: string) {
  if (vocab.has(w)) return w;
  if (w.endsWith("s") && vocab.has(w.slice(0, -1))) return w.slice(0, -1);
  if (vocab.has(w + "s")) return w + "s";
  return "";
}
export function parseFood(q: string) {
  const named =
    restaurants
      .find((r) => (" " + q + " ").includes(" " + r.name.toLowerCase() + " "))
      ?.name.toLowerCase() ||
    q.match(
      /\bfrom (.+?)(?= (?:whatever|please|under|with|for|within|that|and|in)\b|$)/,
    )?.[1];
  const phrase = q
    .replace(named || "", "")
    .replace(
      /\b(?:free of|without|avoid|no|bina|allergic to|allergy to|exclude) (?:any )?(?:[a-z]+)(?: and [a-z]+)?/g,
      " ",
    )
    .replace(/\b(?:milk|egg|gluten|peanut|dairy|nut|soy)[ -]free/g, " ");
  const terms = Array.from(
    new Set(
      words(phrase)
        .map(canonical)
        .filter((w) => w && !stops.has(w)),
    ),
  );
  return { named, terms };
}
export function limits(q: string) {
  const money = q.replace(
    /\b(?:within|under|less than|below|in|up to|max)\s*\d+\s*(?:min(?:utes?)?s?|hrs?|hours?)\b/g,
    " ",
  );
  const amount = money.match(
    /(?:under|within|below|budget(?: of)?|up to|max(?:imum)?|less than|at most|no more than)\s*(?:rs\s*|₹\s*)?(\d+)|(?:₹|rs\s*)\s*(\d+)|(\d+)\s*(?:rupees? )?(?:ke )?andar/,
  );
  const duration = q.match(/(\d+)\s*(mins?|minutes?|hrs?|hours?)\b/);
  return {
    budget: amount ? Number(amount[1] || amount[2] || amount[3]) : undefined,
    eta: duration
      ? Number(duration[1]) * (duration[2].startsWith("h") ? 60 : 1)
      : undefined,
  };
}
export function diversified(rows: any[], score: (d: any) => number) {
  const seen = new Set<string>();
  return rows
    .sort((a, b) => score(b) - score(a) || a.price - b.price)
    .filter((d) => {
      const key = d.name.toLowerCase().split(" (")[0];
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
}
export function alternativeOptions(
  rows: any[],
  terms: string[],
  quantity: number,
  budget: number,
  score: (d: any) => number,
) {
  const overlap = (d: any) =>
    terms.filter((w) => words(d.name).includes(w)).length;
  const best = Math.max(0, ...rows.map(overlap));
  const candidates = best ? rows.filter((d) => overlap(d) === best) : rows;
  const options = diversified(
    candidates,
    (d) => score(d) - Math.max(0, d.price * quantity - budget) * 0.001,
  );
  return options.map((d) => ({
    ...d,
    quantity,
    subtotal: Math.round(d.price * quantity * 100) / 100,
  }));
}
