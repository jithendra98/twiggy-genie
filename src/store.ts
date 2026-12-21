import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
export const id = () => randomBytes(24).toString("base64url");
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export async function password(p: string, salt = id()) {
  return (
    salt +
    ":" +
    ((await promisify(scrypt)(p, salt, 64)) as Buffer).toString("hex")
  );
}
export async function verify(p: string, s: string) {
  return timingSafeEqual(
    Buffer.from(await password(p, s.split(":")[0])),
    Buffer.from(s),
  );
}
export class Fault extends Error {
  constructor(
    public code: string,
    msg = code,
    public status = 400,
  ) {
    super(msg);
  }
}
export function ensure(
  v: unknown,
  code: string,
  msg?: string,
  status?: number,
): asserts v {
  if (!v) throw new Fault(code, msg, status);
}
const folder = process.env.DATA_DIR || "data/provisional";
export const raw = (name: string) =>
  JSON.parse(
    fs
      .readFileSync(folder + "/" + name + ".json", "utf8")
      .replace(/^\uFEFF/, ""),
  ) as unknown[];
const str = z.string().trim().min(1).max(150);
export const restaurant = z.object({
  id: str,
  name: str,
  city: str,
  cuisine: str,
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: str,
  price_band: z.number(),
});
export const dish = z.object({
  id: str,
  restaurant_id: str,
  name: str,
  veg_type: z.enum(["veg", "nonveg", "egg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(str),
  price: z.number().positive().multipleOf(0.01),
  prep_minutes: z.number().nonnegative(),
  rating: z.number(),
});
// Only whitelisted catalogue fields cross the commerce boundary. Descriptions never enter model context.
export const restaurants = raw("restaurants").map((x) => restaurant.parse(x)),
  dishes = raw("dishes").map((x) => dish.parse(x));
export type Dish = z.infer<typeof dish>;
export type Restaurant = z.infer<typeof restaurant>;
export const byDish = new Map(dishes.map((x) => [x.id, x])),
  byRest = new Map(restaurants.map((x) => [x.id, x]));
ensure(
  byDish.size === 3000 &&
    byRest.size === 120 &&
    dishes.every((x) => byRest.has(x.restaurant_id)),
  "INVALID_DATA",
);
export const centers: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946],
  Delhi: [28.6139, 77.209],
  Mumbai: [19.076, 72.8777],
  Pune: [18.5204, 73.8567],
  Chennai: [13.0827, 80.2707],
  Hyderabad: [17.385, 78.4867],
};
export const tags = [
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
  "soy",
  "dairy",
  "gluten",
];
export function normalize(s: string) {
  const a = s.toLowerCase().trim().replace(/[ -]/g, "_");
  return (
    (
      {
        peanuts: "peanut",
        groundnut: "peanut",
        moongphali: "peanut",
        milk: "dairy",
        almond: "tree_nut",
        cashew: "tree_nut",
        tree_nuts: "tree_nut",
        soya: "soy",
        eggs: "egg",
        prawn: "shellfish",
        shrimp: "shellfish",
        wheat: "gluten",
      } as Record<string, string>
    )[a] || a
  );
}
export const allergies = z
  .array(str)
  .max(30)
  .transform((a) => [
    ...new Set(
      a.flatMap((s) =>
        /^nuts?$/i.test(s) ? ["peanut", "tree_nut"] : [normalize(s)],
      ),
    ),
  ])
  .refine(
    (a) => a.every((x) => tags.includes(x)),
    "Unsupported allergy. Ordering is blocked for unknown allergens.",
  );
export const diet = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export const profile = z
  .object({
    city: str
      .transform(
        (c) =>
          Object.keys(centers).find(
            (k) => k.toLowerCase() === c.toLowerCase(),
          ) || c,
      )
      .refine((c) => Object.hasOwn(centers, c)),
    diet,
    allergens: allergies,
    budget: z.number().int().min(1).max(1000000).default(500),
    address: str.optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (p) => (p.lat == null) === (p.lng == null),
    "Provide both coordinates",
  );
export type Profile = z.infer<typeof profile>;
export type User = {
  id: string;
  profile: Profile;
  email: string | null;
  cart: Line[];
  revision: number;
  chat: Record<string, any>;
  memory: boolean;
};
export type Line = {
  dish_id: string;
  quantity: number;
  member?: string;
  participant?: string;
};
export type DB = {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>;
};
const url =
  process.env.DATABASE_URL ||
  (process.env.VERCEL ? process.env.POSTGRES_URL : undefined);
if (!url && process.env.VERCEL)
  throw Error("Connect the project PostgreSQL database before starting.");
if (!url) fs.mkdirSync(".local", { recursive: true });
const pool = url
  ? new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 8000,
      connectionTimeoutMillis: 12000,
    })
  : null;
pool?.on("error", (err) =>
  console.error("Idle database connection closed", err.name),
);
const pg = pool ? null : new PGlite(process.env.PG_DIR || ".local/catalogue");
export const db: DB = pool || pg!;
export async function tx<T>(fn: (t: DB) => Promise<T>) {
  if (pg) return pg.transaction(fn);
  const c = await pool!.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function close() {
  await (pool ? pool.end() : pg!.close());
}
export async function init() {
  const sql = fs.readFileSync("src/schema.sql", "utf8");
  if (pg) await pg.exec(sql);
  await tx(async (t) => {
    if (pool) {
      await t.query("SELECT pg_advisory_xact_lock(941390)");
      await t.query(sql);
      await t.query(
        "CREATE TABLE IF NOT EXISTS catalogue_versions (key text PRIMARY KEY)",
      );
      const fingerprint = hash(JSON.stringify([restaurants, dishes]));
      if (
        (
          await t.query("SELECT key FROM catalogue_versions WHERE key=$1", [
            fingerprint,
          ])
        ).rows.length
      )
        return;
      await t.query("DELETE FROM catalogue_versions");
      await t.query("INSERT INTO catalogue_versions VALUES ($1)", [
        fingerprint,
      ]);
    }
    for (const [name, items] of [
      ["restaurants", restaurants],
      ["dishes", dishes],
    ] as const)
      await t.query(
        "INSERT INTO " +
          name +
          " (id,info) SELECT item->>'id',item FROM jsonb_array_elements($1::jsonb) item ON CONFLICT(id) DO UPDATE SET info=excluded.info WHERE " +
          name +
          ".info IS DISTINCT FROM excluded.info",
        [JSON.stringify(items)],
      );
  });
}
export async function user(t: DB, uid: string, lock = false): Promise<User> {
  const u = (
    await t.query(
      "SELECT id,email,profile,cart,revision,chat,memory FROM users WHERE id=$1" +
        (lock ? " FOR UPDATE" : ""),
      [uid],
    )
  ).rows[0];
  ensure(u, "AUTH_REQUIRED", undefined, 401);
  return u;
}
export async function issue(t: DB, uid: string, kind = "session") {
  const token = id();
  await t.query("INSERT INTO tokens VALUES($1,$2,$3,now()+interval '7 days')", [
    hash(token),
    uid,
    kind,
  ]);
  return token;
}
export async function create(p: Profile, email?: string, pass?: string) {
  const uid = id(),
    secret = pass ? await password(pass) : null;
  return tx(async (t) => {
    await t.query(
      "INSERT INTO users(id,email,secret,profile) VALUES($1,$2,$3,$4)",
      [uid, email || null, secret, JSON.stringify(p)],
    );
    return issue(t, uid, email ? "session" : "eval");
  });
}
export async function authenticate(token: string, web = false) {
  const a = (
    await db.query(
      "SELECT uid,kind FROM tokens WHERE digest=$1 AND expires>now()",
      [hash(token)],
    )
  ).rows[0];
  ensure(
    a && (!web || a.kind === "session"),
    "AUTH_REQUIRED",
    "Sign in or supply a valid bearer token.",
    401,
  );
  return a.uid as string;
}
