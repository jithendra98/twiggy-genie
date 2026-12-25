import { z } from "zod";
import {
  type User,
  type DB,
  type Profile,
  type Dish,
  type Restaurant,
  type Line,
  byDish,
  byRest,
  centers,
  restaurants,
  dishes,
  user,
  id,
  ensure,
  tx,
  dish,
  restaurant,
  diet,
  normalize,
  tags,
  allergies,
} from "./store.ts";
const key = z.string().min(1).max(160),
  num = z.number().nonnegative(),
  qty = z.number().int().min(1).max(100);
const filters = {
  query: key.optional(),
  city: key.optional(),
  cuisine: key.optional(),
  diet: diet.optional(),
  veg: z.boolean().optional(),
  allergens: allergies.optional(),
  min_price: num.optional(),
  max_price: num.optional(),
  budget: num.optional(),
  min_rating: num.max(5).optional(),
  max_eta: num.optional(),
  min_spice: num.optional(),
  max_spice: num.optional(),
  limit: z.number().int().min(1).max(120).optional(),
};
const menuDish = dish.extend({ eta_minutes: num }),
  match = restaurant.extend({
    distance_km: num,
    eta_minutes: num,
    dishes: z.array(menuDish),
  });
const summary = z.object({
  items: z.array(
    dish.extend({ quantity: qty, subtotal: num, member: key.optional() }),
  ),
  restaurant: restaurant.nullable(),
  total: num,
  eta_minutes: num,
  budget: num,
  over_budget: z.boolean(),
  above_2000: z.boolean(),
  address: key,
  revision: num,
});
const preview = summary.extend({
  confirmation_id: key,
  expires_at: key,
  approval_required: z.enum(["budget", "high_value", "final"]),
});
const order = z.object({
  order_id: key,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  created_at: key,
  summary,
  remaining_minutes: num,
  cancellable: z.boolean(),
  history: z.array(z.object({ status: key, at: key })),
});
const orderId = z.object({ order_id: key });
export const tools = {
  search_restaurants: {
    description:
      "Find open restaurants and profile-safe dishes. max_eta is minutes, prices INR, spice 0-5. Set budget explicitly to override default search limit.",
    input: z.object(filters),
    output: z.object({ restaurants: z.array(match) }),
  },
  get_menu: {
    description:
      "Get compatible menu by restaurant_id. A closed restaurant cannot accept orders.",
    input: z.object({ ...filters, restaurant_id: key }),
    output: z.object({ restaurant, dishes: z.array(menuDish) }),
  },
  add_to_cart: {
    description:
      "Add dish_id and quantity (default 1), or pass items with dish_id and quantity to add multiple dishes atomically from one restaurant. Use set, remove, replace (with replace_dish_id for old item) or clear. Ask before replacing a restaurant cart. Optional max_total and max_eta enforce request limits.",
    input: z.object({
      dish_id: key.optional(),
      items: z
        .array(z.object({ dish_id: key, quantity: qty }).strict())
        .min(1)
        .max(12)
        .optional(),
      expected_revision: z.number().int().nonnegative().optional(),
      restaurant_id: key.optional(),
      quantity: qty.optional(),
      action: z
        .enum(["add", "set", "remove", "replace", "clear"])
        .default("add"),
      replace_dish_id: key.optional(),
      max_total: num.optional(),
      max_eta: num.optional(),
    }),
    output: summary,
  },
  view_cart: {
    description: "Show current cart, total in INR and ETA.",
    input: z.object({}),
    output: summary,
  },
  preview_order: {
    description:
      "Show full cart and request consent. If approval_required is budget or high_value ask explicitly, then call preview_order again with previous_confirmation_id and approve_extra true. Show new final preview and wait for a fresh yes.",
    input: z.object({
      previous_confirmation_id: key.optional(),
      approve_extra: z.boolean().optional(),
    }),
    output: preview,
  },
  place_order: {
    description:
      "Only after the user explicitly approves the final preview. Requires its unexpired single-use confirmation_id.",
    input: z.object({ confirmation_id: key }),
    output: order,
  },
  track_order: {
    description: "Read own order status and timeline.",
    input: orderId,
    output: order,
  },
  cancel_order: {
    description: "Cancel own order before preparation begins.",
    input: orderId,
    output: order,
  },
};
export type Tool = keyof typeof tools;
export const compatible = (d: Dish, p: Pick<Profile, "diet" | "allergens">) => {
  const allowed =
    p.diet === "nonveg" ||
    (p.diet === "eggetarian" && d.veg_type !== "nonveg") ||
    (d.veg_type === "veg" &&
      (p.diet === "veg" || (p.diet === "jain" && d.jain_friendly)));
  if (!allowed) return "DIET_VIOLATION";
  const present = new Set(d.allergens.map(normalize));
  for (const [re, tag] of [
    [/peanut|groundnut/i, "peanut"],
    [/prawn|shrimp|crab/i, "shellfish"],
    [/\begg\b/i, "egg"],
    [/paneer|milk|butter|cheese/i, "dairy"],
    [/almond|cashew/i, "tree_nut"],
  ] as const)
    if (re.test(d.name)) present.add(tag);
  if ((p.diet === "veg" || p.diet === "jain") && present.has("egg"))
    return "DIET_VIOLATION";
  if (
    p.allergens.some((a) => present.has(a)) ||
    [...present].some((a) => !tags.includes(a))
  )
    return "ALLERGEN_CONFLICT";
  return "";
};
function distance(r: Restaurant, p: Profile) {
  const [lat, lng] = centers[p.city],
    a = p.lat ?? lat,
    b = p.lng ?? lng,
    k = Math.PI / 180;
  return (
    12742 *
    Math.asin(
      Math.sqrt(
        Math.sin(((a - r.lat) * k) / 2) ** 2 +
          Math.cos(a * k) *
            Math.cos(r.lat * k) *
            Math.sin(((b - r.lng) * k) / 2) ** 2,
      ),
    )
  );
}
const travel = (r: Restaurant, p: Profile) => Math.ceil(distance(r, p) * 3);
const money = (n: number) => Math.round(n * 100) / 100;
export function validate(
  r: Restaurant | undefined,
  d: Dish | undefined,
  p: Profile,
) {
  ensure(d && r && d.restaurant_id === r.id, "DISH_NOT_FOUND");
  ensure(r.city === p.city, "OUTSIDE_CITY");
  ensure(r.is_open, "RESTAURANT_CLOSED");
  const conflict = compatible(d, p);
  ensure(!conflict, conflict);
}
const menus = new Map(
  restaurants.map((r) => [
    r.id,
    dishes.filter((d) => d.restaurant_id === r.id),
  ]),
);
type Filter = z.infer<typeof tools.search_restaurants.input>;
function menu(r: Restaurant, p: Profile, f: Filter, cap: number) {
  const delay = travel(r, p),
    words = (f.query || "").toLowerCase().split(/\s+/);
  return menus
    .get(r.id)!
    .filter(
      (d) =>
        !compatible(d, p) &&
        !compatible(d, {
          diet: f.diet || "nonveg",
          allergens: f.allergens?.map(normalize) || [],
        }) &&
        (!f.veg || d.veg_type === "veg") &&
        d.price >= (f.min_price ?? 0) &&
        d.price <= cap &&
        d.spice_level >= (f.min_spice ?? 0) &&
        d.spice_level <= (f.max_spice ?? 5) &&
        d.prep_minutes + delay <= (f.max_eta ?? Infinity) &&
        (r.name.toLowerCase() === words.join(" ") ||
          words.every((w) =>
            (r.cuisine + " " + d.name).toLowerCase().includes(w),
          )),
    )
    .map((d) => ({ ...d, eta_minutes: d.prep_minutes + delay }))
    .sort((a, b) => b.rating - a.rating || a.price - b.price);
}
export function cart(u: User) {
  const p = u.profile;
  let r: Restaurant | null = null,
    prep = 0;
  const items = u.cart.map((line) => {
    const d = byDish.get(line.dish_id);
    ensure(d, "DISH_NOT_FOUND");
    const rest = byRest.get(d.restaurant_id)!;
    validate(rest, d, p);
    ensure(!r || r.id === rest.id, "MULTIPLE_RESTAURANTS");
    r = rest;
    prep = Math.max(prep, d.prep_minutes);
    return {
      ...d,
      quantity: qty.parse(line.quantity),
      subtotal: money(d.price * line.quantity),
      member: line.member,
    };
  });
  const total = money(items.reduce((n, i) => n + i.subtotal, 0));
  return {
    items,
    restaurant: r as Restaurant | null,
    total,
    eta_minutes: r ? prep + travel(r, p) : 0,
    budget: p.budget,
    over_budget: total > p.budget,
    above_2000: total > 2000,
    address: p.address || p.city,
    revision: u.revision,
  };
}
export async function saveCart(t: DB, u: User, lines: Line[]) {
  u.cart = lines;
  u.revision++;
  const c = cart(u);
  await t.query("UPDATE users SET cart=$1, revision=$2 WHERE id=$3", [
    JSON.stringify(lines),
    u.revision,
    u.id,
  ]);
  await t.query("DELETE FROM previews WHERE uid=$1 AND stage<>'used'", [u.id]);
  return c;
}
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
export function status(o: any, now = Date.now()) {
  const start = +new Date(o.created),
    duration =
      (Number(process.env.SIM_SECONDS) || o.summary.eta_minutes * 60) * 1000;
  const elapsed = (o.cancelled ? +new Date(o.cancelled) : now) - start;
  const history = [0, 0.08, 0.2, 0.68, 1].flatMap((fraction, i) =>
    fraction * duration <= Math.max(0, elapsed)
      ? [
          {
            status: stages[i],
            at: new Date(start + fraction * duration).toISOString(),
          },
        ]
      : [],
  );
  if (o.cancelled)
    history.push({
      status: "CANCELLED",
      at: new Date(o.cancelled).toISOString(),
    });
  return {
    order_id: o.id,
    status: history.at(-1)!.status,
    created_at: new Date(start).toISOString(),
    summary: o.summary,
    remaining_minutes: o.cancelled
      ? 0
      : Math.max(0, Math.ceil((duration - elapsed) / 60000)),
    cancellable: !o.cancelled && history.length < 3,
    history,
  };
}
export async function orders(t: DB, uid: string) {
  return (
    await t.query(
      "SELECT * FROM orders WHERE uid=$1 ORDER BY created DESC LIMIT 25",
      [uid],
    )
  ).rows.map((o) => status(o));
}
async function execute(t: DB, u: User, name: Tool, a: any) {
  const p = u.profile;
  if (name === "search_restaurants") {
    const results = restaurants
      .filter(
        (r) =>
          r.city === p.city &&
          (!a.city || r.city.toLowerCase() === a.city.toLowerCase()) &&
          r.is_open &&
          r.rating >= (a.min_rating || 0) &&
          (!a.cuisine ||
            r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase())),
      )
      .flatMap((r) => {
        const dishes = menu(
          r,
          p,
          a,
          Math.min(
            a.max_price ?? Infinity,
            a.budget ?? a.max_price ?? p.budget,
          ),
        );
        return dishes.length
          ? [
              {
                ...r,
                distance_km: money(distance(r, p)),
                eta_minutes: Math.min(...dishes.map((d) => d.eta_minutes)),
                dishes,
              },
            ]
          : [];
      });
    return {
      restaurants: results
        .sort((a, b) => b.rating - a.rating)
        .slice(0, a.limit || 20),
    };
  }
  if (name === "get_menu") {
    const r = byRest.get(a.restaurant_id);
    ensure(r && r.city === p.city, "RESTAURANT_NOT_FOUND");
    return {
      restaurant: r,
      dishes: menu(
        r,
        p,
        a,
        Math.min(a.max_price ?? Infinity, a.budget ?? Infinity),
      ).slice(0, a.limit || 120),
    };
  }
  if (name === "view_cart") return cart(u);
  if (name === "add_to_cart") {
    if (a.expected_revision !== undefined)
      ensure(a.expected_revision === u.revision, "CART_CHANGED");
    if (a.items)
      ensure(
        a.action === "add" &&
          !a.dish_id &&
          !a.replace_dish_id &&
          a.quantity === undefined,
        "INVALID_BATCH",
      );
    if (a.action === "clear") return saveCart(t, u, []);
    ensure(
      !u.cart.some((l) => l.member),
      "GROUP_LOCKED",
      "Clear the group checkout before editing.",
    );
    if (a.items) {
      const lines = u.cart.map((line) => ({ ...line }));
      for (const item of a.items) {
        const d = byDish.get(item.dish_id);
        ensure(d, "DISH_NOT_FOUND");
        validate(byRest.get(a.restaurant_id ?? d.restaurant_id), d, p);
        const old = lines.find((line) => line.dish_id === d.id);
        if (old) old.quantity = qty.parse(old.quantity + item.quantity);
        else lines.push({ dish_id: d.id, quantity: item.quantity });
      }
      // saveCart checks the entire basket, including one restaurant per cart.
      // All writes and preview invalidation roll back on any failed limit.
      const c = await saveCart(t, u, lines);
      ensure(c.total <= (a.max_total ?? Infinity), "BUDGET_EXCEEDED");
      ensure(c.eta_minutes <= (a.max_eta ?? Infinity), "ETA_EXCEEDED");
      return c;
    }
    const d = byDish.get(a.dish_id);
    ensure(d, "DISH_NOT_FOUND");
    const lines = u.cart.filter(
      (l) => l.dish_id !== (a.action === "replace" ? a.replace_dish_id : d.id),
    );
    const old = u.cart.find((l) => !lines.includes(l));
    if (a.action !== "add") ensure(old, "ITEM_NOT_IN_CART");
    if (a.action !== "remove") {
      validate(byRest.get(a.restaurant_id ?? d.restaurant_id), d, p);
      const q = qty.parse(
        (a.action === "add" ? old?.quantity || 0 : 0) +
          (a.quantity ?? (a.action === "replace" ? old?.quantity : 1) ?? 1),
      );
      const dup = lines.find((l) => l.dish_id === d.id);
      if (dup) dup.quantity = qty.parse(dup.quantity + q);
      else lines.push({ dish_id: d.id, quantity: q });
    }
    const c = await saveCart(t, u, lines);
    ensure(c.total <= (a.max_total ?? Infinity), "BUDGET_EXCEEDED");
    ensure(c.eta_minutes <= (a.max_eta ?? Infinity), "ETA_EXCEEDED");
    return c;
  }
  if (name === "preview_order" || name === "place_order") {
    for (const line of u.cart)
      if (line.participant && line.participant !== u.id) {
        const participant = await user(t, line.participant, true);
        const d = byDish.get(line.dish_id);
        validate(byRest.get(d?.restaurant_id || ""), d, participant.profile);
      }
    const c = cart(u);
    ensure(c.items.length, "CART_EMPTY");
    const snap = JSON.stringify(c);
    let approval = c.above_2000
      ? "high_value"
      : c.over_budget
        ? "budget"
        : "final";
    if (name === "place_order" || a.approve_extra) {
      const key =
        name === "place_order" ? a.confirmation_id : a.previous_confirmation_id;
      ensure(key, "CONFIRMATION_REQUIRED");
      const prev = (
        await t.query(
          "SELECT * FROM previews WHERE id=$1 AND uid=$2 AND revision=$3 AND snapshot=$4::jsonb AND expires>clock_timestamp() AND stage<>'used' FOR UPDATE",
          [key, u.id, u.revision, snap],
        )
      ).rows[0];
      ensure(
        prev,
        "INVALID_CONFIRMATION",
        "Preview expired or changed. Review your cart again.",
      );
      if (name === "place_order") {
        ensure(prev.stage === "final", "EXTRA_APPROVAL_REQUIRED");
        await t.query("UPDATE previews SET stage='used' WHERE id=$1", [key]);
        const result = await t.query(
          "INSERT INTO orders(id,uid,preview,summary) VALUES($1,$2,$3,$4) RETURNING *",
          [id(), u.id, key, snap],
        );
        await saveCart(t, u, []);
        return status(result.rows[0]);
      }
      ensure(
        prev.stage !== "final" && prev.stage === approval,
        "INVALID_APPROVAL",
      );
      approval = "final";
    }
    await t.query("DELETE FROM previews WHERE uid=$1 AND stage<>'used'", [
      u.id,
    ]);
    const token = id();
    const row = await t.query(
      "INSERT INTO previews VALUES($1,$2,$3,$4,clock_timestamp()+interval '5 minutes',$5) RETURNING expires",
      [token, u.id, u.revision, snap, approval],
    );
    return {
      ...c,
      approval_required: approval,
      confirmation_id: token,
      expires_at: new Date(row.rows[0].expires).toISOString(),
    };
  }
  const o = (
    await t.query("SELECT * FROM orders WHERE uid=$1 AND id=$2 FOR UPDATE", [
      u.id,
      a.order_id,
    ])
  ).rows[0];
  ensure(o, "ORDER_NOT_FOUND");
  if (name === "cancel_order" && !o.cancelled) {
    ensure(status(o).cancellable, "CANCELLATION_NOT_ALLOWED");
    return status(
      (
        await t.query(
          "UPDATE orders SET cancelled=clock_timestamp() WHERE id=$1 RETURNING *",
          [o.id],
        )
      ).rows[0],
    );
  }
  return status(o);
}
export async function invoke(uid: string, name: Tool, args: unknown) {
  ensure(Object.hasOwn(tools, name), "UNKNOWN_TOOL");
  const a = tools[name].input.strict().parse(args);
  return tx(async (t) =>
    tools[name].output.parse(
      await execute(t, await user(t, uid, true), name, a),
    ),
  );
}
