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
  q = q
    .replace(/\b(?:doosra|dusri|doosri)\b/g, "dusra")
    .replace(/\bpehli\b/g, "pehla")
    .replace(/\b(?:teesri|tisra)\b/g, "teesra")
    .replace(/\s+(?:lelo|le lo|chahiye|add kar do|kar do)$/, "");
  const n = q.match(
    /^(?:(?:choose|pick|take|add|select|option|number|i want|i'll take) )?(?:the )?(?:(?:option|number) )?#?(\d+|first|second|third|pehla|dusra|teesra)(?: one| option| wala| wali)?(?: please)?$/,
  )?.[1];
  return n
    ? /^\d+$/.test(n)
      ? Number(n) || -1
      : 1 + (ordinals.indexOf(n) % 3)
    : undefined;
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
// Consume dimensions once. Only unclaimed numbers can change a line quantity.
const spendingVerb =
  /\b(?:spend(?:ing)?|pay(?:ing)?|afford|shell out|go (?:over|above|beyond)|exceed|more than|up to|under|within|below|less than|at most|at or below|se kam|no higher than)(?: only| just| up to| at most| a maximum of| a total of)?$/;
const moneyLabel =
  /\b(?:budget|ceiling|cap|limit|total|maximum|max|all (?:i|we) have|(?:i|we) (?:only |just )?have|(?:i|we)'ve (?:only )?got|mere paas)(?: (?:of|is|at|to|should be|ho|hai|only|just|left))?$/;
const moneySuffix =
  /^(?:rupees?|bucks|rs|inr|rupaye|rupay|(?:ke )?andar|se kam|tak|(?:in )?total|altogether|overall|all in|max(?:imum)?|or less|to spend|is (?:my|the|our) (?:limit|budget|cap)|ka budget|in my wallet)\b/;
function isPrice(left: string, right: string, value: number) {
  if (/(?:₹|\brs\.?|\binr)$/.test(left) || spendingVerb.test(left)) return true;
  // A count can also be followed by "total", as in "make it three in total".
  if (/^(?:people|guests|friends|portions?|servings?|plates?)\b/.test(right))
    return false;
  if (
    value <= 100 &&
    /\b(?:make (?:it|that)|change (?:it )?to)$/.test(left) &&
    /^(?:in )?total\b/.test(right)
  )
    return false;
  if (moneySuffix.test(right)) return true;
  if (value <= 100 && canonical(words(right)[0] ?? "")) return false;
  // The cart permits at most 100 servings. "For 2" is a count, "for 300" a price.
  return moneyLabel.test(left) || (value > 100 && /\bfor$/.test(left));
}
export function limits(
  q: string,
  extraPrice?: (left: string, right: string, value: number) => boolean,
) {
  const deadlines: number[] = [],
    prices: number[] = [];
  const remaining = q
    .replace(
      /\b(?:within|under|less than|below|in|up to|max)?\s*(\d+(?:\.\d+)?)\s*(mins?|minutes?|hrs?|hours?)\b/g,
      (_, n, u) => {
        deadlines.push(Math.floor(Number(n) * (u.startsWith("h") ? 60 : 1)));
        return " ";
      },
    )
    .replace(
      /\b(?:rated|rating(?: of)?|at least)\s+\d(?:\.\d+)?\b|\b\d(?:\.\d+)?\+?\s*stars?\b/g,
      " ",
    )
    .replace(/\b\d+(?:\.\d+)?\b/g, (raw, index, input) => {
      const left = input.slice(0, index).trim().replace(/[:=]$/, "").trim();
      const right = input.slice(index + raw.length).trim();
      if (
        !isPrice(left, right, Number(raw)) &&
        !extraPrice?.(left, right, Number(raw))
      )
        return raw;
      prices.push(Number(raw));
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  const { count, ambiguousCount } = requestedCount(remaining);
  return {
    remaining,
    count,
    ambiguousCount,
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
const units = [
  ...quantities,
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = [
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
const numericWords = [...units, ...tens, "hundred", "thousand"].join("|");
const spoken = new RegExp(
  "\\b(?:" +
    numericWords +
    ")(?:(?:[ -]+(?:and )?)(?:" +
    numericWords +
    "))*\\b",
  "g",
);
function spokenNumbers(text: string) {
  return text.replace(spoken, (phrase, offset) => {
    // Preserve references like "the second one", which are resolved against displayed options.
    if (
      phrase === "one" &&
      !/^\s+(?:minutes?|hours?|hundred|thousand|rupees?)\b/.test(
        text.slice(offset + phrase.length),
      )
    )
      return phrase;
    let total = 0,
      group = 0;
    for (const w of phrase.split(/[ -]+/)) {
      if (w === "and") continue;
      if (w === "thousand") {
        total += (group || 1) * 1000;
        group = 0;
      } else if (w === "hundred") group = (group || 1) * 100;
      else if (tens.includes(w)) group += (tens.indexOf(w) + 2) * 10;
      else group += units.indexOf(w);
    }
    return String(total + group);
  });
}
export function normalizeRequest(text: string) {
  return spokenNumbers(
    text
      .normalize("NFKC")
      .replace(/[’‘]/g, "'")
      .replace(/(\d),(?=\d{3}\b)/g, "$1")
      .replace(/\b(Rs\.?|INR|under|below|within|max)(?=\d)/gi, "$1 ")
      .toLowerCase()
      .replace(/\b(?:half an hour|half hour)\b/g, "30 minutes")
      .replace(/\b(?:an hour|one hour)\b/g, "60 minutes")
      .replace(/\b(?:a couple of|a pair of)\b/g, "two")
      .replace(
        /(?<![\u0900-\u097f])(?:शून्य|तीन|दो|एक|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|बीस|तीस|चालीस|पचास|सौ|हज़ार)(?![\u0900-\u097f])/g,
        (w) =>
          " " +
          (
            {
              शून्य: "zero",
              छह: "six",
              सात: "seven",
              आठ: "eight",
              नौ: "nine",
              दस: "ten",
              बीस: "twenty",
              तीस: "thirty",
              चालीस: "forty",
              पचास: "fifty",
              तीन: "three",
              दो: "two",
              एक: "one",
              चार: "four",
              पाँच: "five",
              पांच: "five",
              सौ: "hundred",
              हज़ार: "thousand",
            } as Record<string, string>
          )[w] +
          " ",
      )
      .replace(
        /\b(ek|do|teen|chaar|paanch) (sau|hazaar)\b/g,
        (_, n: string, k: string) =>
          String(
            (["ek", "do", "teen", "chaar", "paanch"].indexOf(n) + 1) *
              (k === "sau" ? 100 : 1000),
          ),
      )
      .replace(/\s+/g, " "),
  )
    .replace(/दोसा|डोसा|दोसे|डोसे/g, "dosa")
    .replace(/।/g, " ")
    .replace(/\b(?:jaldi se|as soon as possible)\b/g, "quick")
    .replace(/\b(?:sabse jaldi|sabse tez)\b/g, "fastest")
    .replace(/\b(?:thoda )?kam (?:teekha|tikha|mirchi)\b/g, "less spicy")
    .replace(/\b(?:aur sasta|thoda sasta|kam daam|kam paise)\b/g, "cheaper")
    .replace(
      /\b(?:a little|slightly|a bit) (less spicy|cheaper|faster)\b/g,
      "$1",
    )
    .replace(/\bdo not\b/g, "don't")
    .replace(/जैन/g, "jain")
    .replace(/शाकाहारी/g, "vegetarian")
    .replace(/ऑर्डर/g, "order")
    .replace(/(?:दूध|डेयरी)/g, "dairy")
    .replace(/(?:बजट|कीमत)/g, "budget")
    .replace(/(?:रुपये|रुपए)/g, "rupees")
    .replace(/(?:मिनट)/g, "minutes")
    .replace(/(?:अंडे|अंडा)/g, "egg")
    .replace(/(?:मूंगफली|मूँगफली)/g, "peanut")
    .replace(/के बिना/g, "ke bina")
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
      /\b(?:ek|do|teen|char|chaar|paanch)\b(?=\s+(?:plates?|servings?|portions?|(?:[a-z]+\s+){1,5}(?:chahiye|dena)))/g,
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

    .replace(
      /\b(?:can't eat|cannot eat|intolerant to|allergy to|allergy:|stay away from)\s*/g,
      "avoid ",
    )
    .replace(/\brs\.\s*/g, "rs ");
}
// Parse cart commands independently of dish names and checkout consent.
// "do" is a count only in a numeric slot, never in "do not" or "kar do".
const hindiCounts: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  panch: 5,
  paanch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
};
export function quantityEdit(q: string, previous: number) {
  const phrase = q
    .replace(/(?:इसे|इसको)/g, "isko")
    .replace(/कर दो|कर 2|करदो/g, "kar do")
    .replace(/बना (?:दो|2)/g, "bana do")
    .replace(/और/g, "aur")
    .replace(/\b(?:please|zara|bas|sirf|plz)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/\b(?:not|never|dont|don't|mat|nahi|cancel|remove)\b/.test(phrase))
    return;
  const count = (word: string) =>
    hindiCounts[word] ?? (word === "one" ? 1 : Number(word));
  const relative = phrase.match(
    /^(?:(?:add|aur) )?(\d+|[a-z]+) (more|aur|extra|less|fewer|kam)(?: (?:add )?(?:kar ?do|do|karo))?$/,
  );
  if (relative && Number.isFinite(count(relative[1])))
    return (
      previous +
      (/less|fewer|kam/.test(relative[2]) ? -1 : 1) * count(relative[1])
    );
  if (/^(?:double it|double that|double kar do|double kardo)$/.test(phrase))
    return previous * 2;
  const absolute =
    phrase.match(
      /^(?:(?:isko|ise|isey|quantity|qty|count|usko|inhe|in dono ko|ab) )*(\d+|[a-z]+)(?: (?:plates?|portions?|servings?|pieces?))? (?:kar ?do|karo|bana ?do|rakh ?do|chahiye|kar dena)$/,
    ) ??
    phrase.match(
      /^(?:isko|ise|quantity|qty|set (?:the )?quantity to|change (?:the )?quantity to|make (?:them|those)) (\d+|[a-z]+)$/,
    );
  if (absolute && Number.isFinite(count(absolute[1])))
    return count(absolute[1]);
}
function requestedCount(clean: string) {
  const counts: string[] = [];
  for (const match of clean.matchAll(
    /(?:^|\s)(-?\d+(?:\.\d+)?|one|ek|teen|do)(?=\b|x\b)/g,
  )) {
    const number = match[1];
    const start = match.index! + match[0].length - number.length;
    const left = clean.slice(0, start).trim(),
      right = clean.slice(start + number.length).trim();
    const first = words(right)[0] ?? "";
    const item =
      !!canonical(first) ||
      /^(?:x|plates?|servings?|portions?|pieces?|orders?|bowls?|meals?|dishes|people|persons?|of)\b/.test(
        right,
      );
    const lead =
      /(?:^|\b)(?:order|add|get|bring|buy|fetch|find|show|need|want|suggest|recommend|send|give|book|take|pack|mujhe|please|for)(?: (?:me|us|myself|just|only|some|please)){0,3}$/.test(
        left,
      );
    if (number === "do" && (!item || /\b(?:kar|bana|rakh)$/.test(left)))
      continue;
    if (
      number === "one" &&
      /\b(?:first|second|third|cheapest|fastest|other|another)$/.test(left)
    )
      continue;
    if (lead || item || (!left && right))
      counts.push(number === "do" ? "2" : number);
  }
  return {
    count: counts[0],
    ambiguousCount:
      counts.length > 1 ||
      counts.some((n) => n.includes(".") || n.startsWith("-")),
  };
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
// Exclude instruction and constraint vocabulary before fuzzy catalogue lookup.
const syntax = new Set(
  words(
    "order bring send choose find please want looking need show like with without within under below less than more above least maximum minimum most limit budget between cost price rated rating stars minute minutes hours delivery arrives arrive gets here fast quick spicy mild vegetarian nonveg jain light dish dishes meals option options lunch dinner breakfast rupees serving servings plates portions",
  ),
);
export function suggestTerm(q: string) {
  let best = "",
    score = 0.54;
  for (const token of words(q)) {
    if (token.length < 4 || syntax.has(token) || canonical(token)) continue;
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
const cuisineById = new Map(restaurants.map((r) => [r.id, r.cuisine]));
const cuisinesByWord = new Map<string, Set<string>>();
for (const dish of dishes) {
  const cuisine = cuisineById.get(dish.restaurant_id);
  if (!cuisine) continue;
  for (const term of words(dish.name + " " + cuisine)) {
    if (!cuisinesByWord.has(term)) cuisinesByWord.set(term, new Set());
    cuisinesByWord.get(term)!.add(cuisine);
  }
}
export function alternativeOptions(
  rows: any[],
  terms: string[],
  quantity: number,
  budget: number,
  score: (d: any) => number,
  similarity?: (d: any) => number,
  seen: ReadonlySet<string> = new Set(),
) {
  // Learn cuisine associations from all catalogue menus, including other cities.
  // Only the already filtered rows are eligible to be shown.
  const related = new Set(
    terms.flatMap((t) => [...(cuisinesByWord.get(t) ?? [])]),
  );
  const overlap = (d: any) => terms.filter((t) => words(d.name).includes(t));
  const pool = rows.map((d) => ({
    ...d,
    matchedTerms: overlap(d),
    cuisine: cuisineById.get(d.restaurant_id),
  }));
  const best = Math.max(0, ...pool.map((d) => d.matchedTerms.length));
  const candidates = pool.filter(
    (d) =>
      d.matchedTerms.length === best &&
      !seen.has(d.name.toLowerCase().split(" (")[0]),
  );
  const relevance = (d: any) =>
    (related.has(d.cuisine) ? 1 : 0) + (similarity?.(d) ?? 0) * 3;
  const options = diversified(
    candidates,
    (d) =>
      score(d) +
      relevance(d) * 5 -
      (d.price * quantity > budget ? 3 : 0) -
      Math.max(0, d.price * quantity - budget) * 0.002,
  );
  // Prefer options inside the profile budget when relevance is comparable.
  options.sort(
    (a, b) =>
      Number(a.price * quantity > budget) - Number(b.price * quantity > budget),
  );
  return options.map((d) => ({
    ...d,
    quantity,
    subtotal: Math.round(d.price * quantity * 100) / 100,
  }));
}
