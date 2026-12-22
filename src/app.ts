import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { rateLimit } from "express-rate-limit";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { z } from "zod";
import {
  db,
  id,
  hash,
  issue,
  tx,
  verify,
  profile,
  create,
  user,
  ensure,
  authenticate,
  Fault,
  centers,
} from "./store.ts";
import { tools, invoke, orders, type Tool } from "./commerce.ts";
import { remote, bearer, connect, runTool } from "./mcp.ts";
import { group } from "./groups.ts";
import { chat } from "./agent.ts";
export const app = express();
app.disable("x-powered-by");
if (process.env.VERCEL) app.set("trust proxy", 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { "upgrade-insecure-requests": null },
    },
    strictTransportSecurity: process.env.PUBLIC_URL?.startsWith("https")
      ? undefined
      : false,
  }),
  express.json({ limit: "80kb" }),
  cookieParser(),
);
app.use((req, res, next) => {
  const origin = req.header("origin");
  if (
    origin &&
    origin !== process.env.PUBLIC_URL &&
    !(process.env.VERCEL && origin === "https://" + req.headers.host) &&
    ![
      "http://localhost:" + req.socket.localPort,
      "http://127.0.0.1:" + req.socket.localPort,
    ].includes(origin) &&
    !(
      req.path === "/mcp" &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
    )
  ) {
    res.sendStatus(403);
    return;
  }
  if (req.path.startsWith("/api")) res.set("Cache-Control", "no-store");
  next();
});
app.get("/api/report", (_, res) =>
  res.sendFile("reports/eval.json", { root: process.cwd() }),
);
app.get("/health", async (_, res) => {
  await db.query("SELECT 1");
  res.json({
    ok: true,
    revision: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7),
  });
});
app.all("/mcp", remote);
const auth = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(256),
});
const opts = {
  httpOnly: true,
  secure:
    !!process.env.VERCEL ||
    process.env.PUBLIC_URL?.startsWith("https") ||
    false,
  sameSite: "lax" as const,
  maxAge: 604800000,
};
app.use(
  ["/api/signup", "/api/login"],
  rateLimit({ windowMs: 60000, limit: 20 }),
);
app.post(
  "/api/demo",
  rateLimit({ windowMs: 60000, limit: 20 }),
  async (_, res) => {
    const token = await create(
      profile.parse({
        city: "Bengaluru",
        budget: 500,
        diet: "veg",
        allergens: [],
        address: "Demo address, Bengaluru",
      }),
      "demo-" + id() + "@example.invalid",
    );
    res.cookie("twiggy", token, opts).json({ ok: true });
  },
);
app.post("/api/signup", async (req, res) => {
  const { email, password } = auth.parse(req.body);
  const token = await create(profile.parse(req.body.profile), email, password);
  res.cookie("twiggy", token, opts).json({ ok: true });
});
app.post("/api/login", async (req, res) => {
  const { email, password } = auth.parse(req.body);
  const u = (await db.query("SELECT * FROM users WHERE email=$1", [email]))
    .rows[0];
  ensure(
    u?.secret && (await verify(password, u.secret)),
    "INVALID_LOGIN",
    "Check your email and password.",
    401,
  );
  res.cookie("twiggy", await issue(db, u.id), opts).json({ ok: true });
});
app.post(
  "/api/eval/token",
  rateLimit({ windowMs: 60000, limit: 150 }),
  async (req, res) => {
    res.json({ token: await create(profile.parse(req.body)) });
  },
);
app.use("/api", async (req, res, next) => {
  const token = bearer(req) || req.cookies.twiggy || "";
  res.locals.token = token;
  res.locals.uid = await authenticate(token, !bearer(req));
  res.locals.base = "http://127.0.0.1:" + req.socket.localPort;
  next();
});
app.post("/api/logout", async (_, res) => {
  await db.query("DELETE FROM tokens WHERE digest=$1", [
    hash(res.locals.token),
  ]);
  res.clearCookie("twiggy").json({ ok: true });
});
app.get("/api/me", async (_, res) => {
  const u = await user(db, res.locals.uid);
  res.json({
    email: u.email,
    profile: u.profile,
    memory: u.memory,
    pending: !!u.chat.pending,
    options: u.chat.options || [],
  });
});
app.post("/api/profile", async (req, res) => {
  ensure(
    (await authenticate(req.cookies.twiggy || "", true)) === res.locals.uid,
    "SESSION_REQUIRED",
  );
  const p = profile.parse(req.body);
  await tx(async (t) => {
    const u = await user(t, res.locals.uid, true);
    ensure(
      !u.cart.length,
      "CLEAR_CART_FIRST",
      "Empty your cart before changing your profile.",
    );
    await t.query(
      "UPDATE users SET profile=$1,memory=$2,revision=revision+1,chat='{}' WHERE id=$3",
      [JSON.stringify(p), req.body.memory !== false, u.id],
    );
  });
  res.json({ ok: true });
});
app.post("/api/token", async (req, res) => {
  await authenticate(req.cookies.twiggy || "", true).then((uid) =>
    ensure(uid === res.locals.uid, "SESSION_REQUIRED"),
  );
  await db.query("DELETE FROM tokens WHERE uid=$1 AND kind='mcp'", [
    res.locals.uid,
  ]);
  res.json(
    req.body.revoke
      ? { ok: true }
      : { token: await issue(db, res.locals.uid, "mcp") },
  );
});
app.post("/api/commerce/:name", async (req, res) => {
  res.json(await invoke(res.locals.uid, req.params.name as Tool, req.body));
});
app.post("/api/tools/:name", async (req, res) => {
  ensure(Object.hasOwn(tools, req.params.name), "UNKNOWN_TOOL");
  const c = await connect(res.locals.base, res.locals.token);
  try {
    res.json(await runTool(c, req.params.name as Tool, req.body));
  } finally {
    await c.close();
  }
});
app.post("/api/group", async (req, res) => {
  res.json(await group(res.locals.uid, req.body));
});
app.get("/api/orders", async (_, res) => {
  res.json(await orders(db, res.locals.uid));
});
app.get("/api/events", async (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "X-Accel-Buffering": "no",
    "Cache-Control": "no-cache",
  });
  res.flushHeaders();
  let last = "",
    busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const uid = await authenticate(res.locals.token);
      const s = JSON.stringify(await orders(db, uid));
      res.write(s === last ? ": keepalive\n\n" : "data: " + s + "\n\n");
      last = s;
    } catch {
      res.end();
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(tick, 3000);
  const cutoff = process.env.VERCEL
    ? setTimeout(() => res.end(), 45000)
    : undefined;
  res.on("close", () => {
    clearInterval(timer);
    clearTimeout(cutoff);
  });
  await tick();
});
const weatherCache = new Map<string, { at: number; value: any }>();
app.get("/api/weather", async (_, res) => {
  const { city } = (await user(db, res.locals.uid)).profile;
  const cache = weatherCache.get(city);
  if (cache && Date.now() - cache.at < 900000) {
    res.json(cache.value);
    return;
  }
  const [lat, lng] = centers[city];
  try {
    const r = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=" +
        lat +
        "&longitude=" +
        lng +
        "&current=temperature_2m,precipitation",
      { signal: AbortSignal.timeout(3500) },
    );
    const w = ((await r.json()) as any).current;
    const value = { temp: w.temperature_2m, rain: w.precipitation > 0 };
    weatherCache.set(city, { at: Date.now(), value });
    res.json(value);
  } catch {
    res.json({});
  }
});
const busy = new Set<string>();
app.post("/api/chat", async (req, res) => {
  const { uid, token, base } = res.locals;
  const text = z.string().trim().min(1).max(1000).parse(req.body.text);
  ensure(!busy.has(uid), "CHAT_BUSY");
  busy.add(uid);
  res.set({
    "Content-Type": "application/x-ndjson",
    "X-Accel-Buffering": "no",
  });
  const send = (o: unknown) => res.write(JSON.stringify(o) + "\n");
  try {
    const oidc =
      req.body.useAI === true && process.env.VERCEL
        ? req.header("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN
        : undefined;
    if (req.body.useAI === true && !oidc)
      send({ notice: "Cloud AI unavailable. Using local search." });
    const result = await chat(uid, token, base, text, send, oidc);
    const chunks = result.text.match(/(?:\S+\s*){1,4}/g) || [];
    for (const chunk of chunks) {
      send({ delta: chunk });
      if (process.env.STREAM_DELAY !== "0")
        await new Promise((r) =>
          setTimeout(r, Math.min(26, Math.ceil(350 / chunks.length))),
        );
    }
    send({ result });
  } catch (e) {
    send({
      error:
        e instanceof Fault
          ? e.message
          : "Could not complete this request. Check your cart before retrying.",
    });
  } finally {
    busy.delete(uid);
    res.end();
  }
});
app.use(express.static("dist"));
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof Fault) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }
  if (err instanceof z.ZodError) {
    res
      .status(400)
      .json({ error: "INVALID_INPUT", message: err.issues[0].message });
    return;
  }
  if (err.code === "23505") {
    res.status(409).json({ error: "ALREADY_EXISTS" });
    return;
  }
  if (err.status === 400) {
    res.sendStatus(400);
    return;
  }
  console.error("Internal error", err.name, err.code);
  res.status(500).json({ error: "INTERNAL_ERROR" });
});
