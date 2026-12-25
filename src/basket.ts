import type { FoodLine } from "./extract.ts";
import type { Dish, Restaurant } from "./store.ts";

type MenuItem = Dish & { eta_minutes: number };
type Menu = Restaurant & { dishes: MenuItem[] };
type Choice = { dish: MenuItem; quantity: number };
type Plan = { total: number; rating: number; items: Choice[] };
const better = (a: Plan, b?: Plan) =>
  !b || a.total < b.total || (a.total === b.total && a.rating > b.rating);
export function matchesLine(line: FoodLine, d: MenuItem) {
  const tokens = new Set(d.name.toLowerCase().match(/[a-z]+/g));
  return (
    line.terms.every((w) => tokens.has(w)) &&
    (!line.hot || d.spice_level >= 3) &&
    (!line.mild || d.spice_level <= 2)
  );
}
// Minimum-cost assignment. Each bit represents a requested line, and each
// dish can fill at most one line. Bound the state space to 2^6 per menu.
export function planBasket(
  lines: FoodLine[],
  menus: Menu[],
  remaining: number,
) {
  if (!lines.length || lines.length > 6) throw Error("Invalid line count");
  let best: (Plan & { restaurant: Menu }) | undefined;
  const available = new Set<number>();
  for (const restaurant of menus) {
    let plans = new Map<number, Plan>([
      [0, { total: 0, rating: 0, items: [] }],
    ]);
    for (const dish of restaurant.dishes) {
      const next = new Map(plans);
      lines.forEach((line, i) => {
        if (!matchesLine(line, dish)) return;
        available.add(i);
        const bit = 1 << i;
        for (const [mask, prior] of plans) {
          if (mask & bit) continue;
          const total =
            Math.round((prior.total + line.quantity * dish.price) * 100) / 100;
          const proposal = {
            total,
            rating: prior.rating + dish.rating,
            items: [...prior.items, { dish, quantity: line.quantity }],
          };
          if (better(proposal, next.get(mask | bit)))
            next.set(mask | bit, proposal);
        }
      });
      plans = next;
    }
    const plan = plans.get((1 << lines.length) - 1);
    if (plan && better(plan, best)) best = { ...plan, restaurant };
  }
  if (!best)
    return {
      reason: available.size === lines.length ? "separate" : "missing",
    } as const;
  if (best.total > remaining)
    return { reason: "price", minimum: best.total } as const;
  return { reason: "ok", plan: best } as const;
}
