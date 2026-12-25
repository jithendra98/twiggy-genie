import { limits, parseFood } from "./understanding.ts";
import { restrictions } from "./restrictions.ts";
import type { classify } from "./semantic.ts";

type Prediction = Awaited<ReturnType<typeof classify>>;
export type FoodLine = {
  terms: string[];
  quantity: number;
  hot: boolean;
  mild: boolean;
};
const join = /\s*(?:[,;&+]|\b(?:and|plus|along with|as well as|aur|और)\b)\s*/i;
const symptom =
  /\b(?:hives?|rashes|rash|swelling|swells?|itch(?:ing|y)?|anaphyl\w*|nausea|nauseous|cramps?|wheez\w*|vomit\w*|sick|intoleran\w*|allerg\w*|react(?:ion)?s?|sensitiv\w*|coeliac|celiac)\b/;
const financial =
  /\b(?:spend\w*|budget\w*|bill|cost|rupees?|wallet|money|cap|ceiling|limit|afford|pay|cash|kharcha|paise|total)\b/;
const action = /\b(?:order|buy|add|bring|get|give|send|want|mujhe|chahiye)\b/;
const compound = /^(?:\d+|one|ek|do|teen|a|an)\s+/;
const exclude = /\b(?:no|without|avoid|exclude|free of|bina|skip)\b/;
const asCount = (word?: string) =>
  word === "one" || word === "ek" ? 1 : word === "teen" ? 3 : Number(word ?? 1);

// Classify short spans so the encoder's context window cannot lose a trailing
// restriction. Never infer a price, tag or dish ID from an embedding alone.
export async function extractIntent(
  source: string,
  q: string,
  model: boolean,
  send: (event: any) => void,
) {
  const restriction = restrictions(q);
  const clauses = source
    .split(
      /[,;!?\n]+|\.(?!\d)|\b(?:but|however|because|since)\b|(?<!\bif|\bwhen|\bwhenever|\bafter|\bthat)\s+(?=(?:my|i|we|our)\s)/,
    )
    .map((x) => x.trim())
    .filter(Boolean);
  const coordinated = join.test(source);
  const candidates = new Map<string, Prediction>();
  let fallback = false;
  const infer = async (span: string) => {
    const found = candidates.get(span);
    if (found) return found;
    if (!model || fallback || span.length < 3 || candidates.size >= 12) return;
    try {
      const { classify } = await import("./semantic.ts");
      const prediction = await classify(span);
      candidates.set(span, prediction);
      send({
        usage: {
          model: "MiniLM · intent classification",
          local: true,
          input: 0,
          output: 0,
        },
      });
      return prediction;
    } catch {
      fallback = true;
      send({
        notice: "Intent model unavailable. Checking explicit constraints only.",
      });
    }
  };
  let unresolved = false;
  const prices = new Set<number>();
  const healthSpans = new Set<string>();
  for (const clause of clauses) {
    const tags = restrictions(clause);
    const risk = symptom.test(clause);
    const nums = [...clause.matchAll(/\b\d+(?:\.\d+)?\b/g)];
    const p =
      risk ||
      tags.positive.size ||
      tags.excluded.size ||
      nums.length ||
      coordinated
        ? await infer(clause)
        : undefined;
    const semanticRisk =
      p?.role === "restriction" && p.score >= 0.38 && p.margin >= 0.06;
    if (risk || semanticRisk) {
      if (
        !action.test(clause.replace(/\b(?:i|we) get\b(?! me| us)/g, "")) &&
        !nums.length
      )
        healthSpans.add(clause);
      for (const tag of tags.excluded) restriction.excluded.add(tag);
      // When symptoms are described in reverse order, bind the mentioned
      // ingredient conservatively. Unknown causes need a user decision.
      if (!tags.excluded.size) {
        for (const tag of tags.positive) restriction.excluded.add(tag);
        if (!tags.positive.size) unresolved = true;
      }
    }
    if (!nums.length) continue;
    const moneyRole =
      p?.role === "spending" && p.score >= 0.31 && p.margin >= 0.06;
    // Only resolve unassigned amounts. Skip serving counts, stars, restaurant
    // suffixes and time units, even when the same clause mentions a budget.
    const loose = limits(clause).remaining;
    for (const n of loose.matchAll(/\b\d+(?:\.\d+)?\b/g)) {
      const value = Number(n[0]),
        left = loose.slice(0, n.index).trim(),
        right = loose.slice(n.index! + n[0].length).trim();
      if (/\bfrom\b/.test(left) && !financial.test(left)) continue;
      if (
        /^(?:people|guests?|servings?|portions?|plates?|stars?|mins?|minutes?|hours?)\b/.test(
          right,
        )
      )
        continue;
      const prefix = left.split(/\s+/).slice(-6).join(" ");
      const labeled =
        financial.test(prefix) &&
        !/\b(?:order|get|add|bring|make it|for)\s*(?:me|us)?$/.test(prefix);
      if (
        value <= 100 &&
        (!labeled || parseFood(right.split(" ")[0]).terms.length)
      )
        continue;
      if (
        labeled ||
        moneyRole ||
        financial.test(right) ||
        /\bfor both\b/.test(right)
      )
        prices.add(value);
      else if (
        value > 100 &&
        !/^(?:order|add|get|bring)\b/.test(left) &&
        !parseFood(clause).named
      )
        unresolved = true;
    }
  }
  // Remove standalone symptom statements from the menu query only. Keep
  // the original text for consent, amounts and all safety checks.
  let foodSource = source;
  for (const clause of healthSpans)
    foodSource = foodSource.replace(clause, " ");
  const foodQuery = foodSource
    .replace(/[,!?;]|\.(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (healthSpans.size && parseFood(foodQuery).terms.length) {
    const requested = restrictions(foodQuery).positive;
    for (const tag of restriction.positive)
      if (!requested.has(tag)) restriction.positive.delete(tag);
  }
  const joint = foodSource
    .split(join)
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:but|however|because|since|and|aur)$/.test(s));
  const measurements = limits(q, (_left, _right, n) => prices.has(n));
  const lines: FoodLine[] = [];
  let incomplete = false;
  if (
    joint.length > 1 &&
    !/\b(?:swap|replace|remove|make it|make that|instead of|change|double)\b/.test(
      q,
    )
  ) {
    let negativeList = false;
    for (const part of joint) {
      const flags = restrictions(part);
      const marker = part.search(exclude);
      const span = marker < 0 ? part : part.slice(0, marker).trim();
      const words = parseFood(span).terms;
      if (
        negativeList &&
        !action.test(part) &&
        !compound.test(part) &&
        flags.positive.size
      )
        continue;
      negativeList = marker >= 0 || flags.excluded.size > 0;
      if (!span) continue;
      const r = await infer(part);
      const risk =
        symptom.test(span) ||
        (r?.role === "restriction" && r.score >= 0.38 && r.margin >= 0.06);
      if (risk && !action.test(span)) {
        for (const tag of [...flags.excluded, ...flags.positive])
          restriction.excluded.add(tag);
        if (!flags.excluded.size && !flags.positive.size) unresolved = true;
        continue;
      }
      const m = limits(span, (_l, _r, n) => prices.has(n));
      if (!words.length) {
        if (
          marker < 0 &&
          !flags.excluded.size &&
          !financial.test(part) &&
          !/\b(?:mins?|minutes?|hours?|within|under|below|vegetarian|veg|jain|please|spicy|mild|free|rated|allergic|gluten)\b/.test(
            part,
          ) &&
          !healthSpans.has(part)
        ) {
          if (m.budget !== undefined || m.eta !== undefined || !m.remaining)
            continue;
          if (
            compound.test(part) ||
            r?.role === "serving" ||
            /^[a-z]+$/.test(part)
          )
            incomplete = true;
        }
        continue;
      }
      if (/\bor\b/.test(span)) incomplete = true;
      const quantity = asCount(m.count);
      if (
        m.ambiguousCount ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 100
      )
        incomplete = true;
      lines.push({
        terms: words,
        quantity,
        hot: /\b(?:hot|spicy)\b/.test(span),
        mild: /\bmild\b/.test(span),
      });
    }
  }
  return {
    restriction,
    foodQuery,
    measurements,
    lines,
    unresolved,
    incomplete: incomplete && lines.length > 0,
  };
}
