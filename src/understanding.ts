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
    .replace(/\b(?:milk|eggs?|gluten|peanuts?|dairy|nuts?|soy)[ -]free/g, " ");
  const terms = Array.from(
    new Set(
      words(phrase)
        .map(canonical)
        .filter((w) => w && !stops.has(w)),
    ),
  );
  return { named, terms };
}
// Keep time units out of the money parser. Multiple stated ceilings intersect.
export function limits(q: string) {
  const deadlines: number[] = [];
  const money = q.replace(
    /(?:within|under|less than|below|in|up to|max)?\s*(\d+(?:\.\d+)?)\s*(mins?|minutes?|hrs?|hours?)\b/g,
    (_, n, u) => {
      deadlines.push(Math.floor(Number(n) * (u.startsWith("h") ? 60 : 1)));
      return " ";
    },
  );
  const prices = [
    ...money.matchAll(
      /(?:under|within|below|budget(?: of| is)?|up to|max(?:imum)?|less than|at most|no more than|cap(?: of)?|limit(?: of)?|se kam)\s*(?:rs\s*|inr\s*|₹\s*)?(\d+(?:\.\d+)?)|(?:₹|rs\s*|inr\s*)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:rupees?\b|bucks\b|(?:ke )?andar\b|se kam\b|tak\b)/g,
    ),
  ].map((m) => Number(m[1] || m[2] || m[3]));
  return {
    budget: prices.length ? Math.min(...prices) : undefined,
    eta: deadlines.length ? Math.min(...deadlines) : undefined,
  };
}

const quantities = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
export function normalizeRequest(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(
      /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?= (?:portions?|servings?|plates?|orders?)\b)/g,
      (w) => String(quantities.indexOf(w)),
    )
    .replace(
      /\b(?:give me|can i get|i(?:'d| would) like|send me|fetch me|mangwa do|le aao)\b/g,
      "order",
    )
    .replace(
      /\b(?:ek|do|teen|char|chaar|paanch)\b(?=\s+(?:plates?|servings?|portions?|[a-z]+(?:\s+chahiye|\s+dena)))/g,
      (w) =>
        String(
          (
            { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5 } as Record<
              string,
              number
            >
          )[w],
        ),
    )
    .replace(/\b(?:four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) =>
      String(quantities.indexOf(w)),
    )
    .replace(
      /\b(?:extra hot|fiery|hot and spicy|teekha|tikha|mirch wala)\b/g,
      "spicy",
    )
    .replace(
      /\b(?:low spice|not too hot|not too spicy|no spice|kam mirch)\b/g,
      "mild",
    )
    .replace(/\b(?:half an hour|half hour)\b/g, "30 minutes")
    .replace(/\b(?:an hour|one hour)\b/g, "60 minutes")
    .replace(
      /\b(?:can't eat|cannot eat|intolerant to|allergy to|allergy:|stay away from)\s*/g,
      "avoid ",
    )
    .replace(/\brs\.\s*/g, "rs ");
}
export function requestedCount(q: string) {
  const clean = q.replace(
    /(?:under|within|below|budget(?: of| is)?|up to|max(?:imum)?|less than|at most|no more than|cap|limit|₹|rs|inr)\s*\d+|\d+\s*(?:min\w*|hours?|hrs?|rupees?|bucks|ke andar|se kam|tak)\b/g,
    " ",
  );
  return clean.match(
    /(?:^|order |get |for |add |bring |buy |mujhe |want |please |show me |find |suggest |recommend )(\d+|two|three|one|ek|teen)\b/,
  )?.[1];
}

// Character n-gram TF-IDF over catalogue vocabulary. Suggestions always need a new turn.
function grams(w: string) {
  const t = "^" + w + "$";
  return [
    ...new Set(
      Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2)),
    ),
  ];
}
const documents = [...vocab]
  .filter((w) => w.length >= 4 && !stops.has(w))
  .map((w) => ({ w, g: grams(w) }));
const df = new Map<string, number>();
for (const { g } of documents)
  for (const x of g) df.set(x, 1 + (df.get(x) || 0));
const weight = (x: string) =>
  (1 + Math.log((1 + documents.length) / (1 + (df.get(x) || 0)))) ** 2;
const norm = (a: string[]) =>
  Math.sqrt(a.reduce((sum, x) => sum + weight(x), 0));
export function suggestTerm(q: string) {
  let best = "",
    score = 0.54;
  for (const token of words(q)) {
    if (token.length < 4 || canonical(token)) continue;
    const query = grams(token);
    for (const { w, g } of documents) {
      if (Math.abs(w.length - token.length) > 2 || w[0] !== token[0]) continue;
      const sim =
        g.reduce((n, x) => n + (query.includes(x) ? weight(x) : 0), 0) /
        (norm(query) * norm(g));
      if (sim > score) {
        score = sim;
        best = w;
      }
    }
  }
  return best;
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
