import { dictate, type CaptureSession } from "./dictation";
import { QRCodeSVG } from "qrcode.react";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowUp,
  AudioLines,
  Bike,
  Check,
  ChevronDown,
  Clock3,
  CloudSun,
  Heart,
  History,
  Leaf,
  LogOut,
  MapPin,
  Mic,
  Minus,
  Plus,
  Plug,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Users,
  Volume2,
  VolumeX,
  X,
  Utensils,
  MessageCircle,
  SlidersHorizontal,
  Flame,
  ShieldCheck,
  Sun,
  Moon,
  Trash2,
  Copy,
} from "lucide-react";
import "./style.css";
async function api(path: string, body?: any) {
  const res = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.message || data.error);
  return data;
}
const tool = (name: string, args = {}) => api("tools/" + name, args);
const defaults = {
  city: "Bengaluru",
  budget: 500,
  diet: "veg",
  allergens: [],
  address: "",
};
const cities = ["Bengaluru", "Hyderabad", "Chennai", "Pune", "Delhi", "Mumbai"];
const diets: any = {
  veg: "Vegetarian",
  nonveg: "Non-vegetarian",
  eggetarian: "Eggetarian",
  jain: "Jain",
};
const tags = [
  "peanut",
  "tree_nut",
  "gluten",
  "egg",
  "soy",
  "dairy",
  "shellfish",
];
const invite = new URLSearchParams(location.search).get("join");
const clock = () =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );
const label = (s: string) => s.toLowerCase().replaceAll("_", " ");
const brand = (
  <div className="brand">
    <span>
      <Utensils size={21} />
      <Sparkles size={11} />
    </span>
    Twiggy <i>Genie</i>
  </div>
);
function Preferences({ p, set }: { p: any; set: (x: any) => void }) {
  const [locationHint, hint] = useState("");
  const latest = useRef(p);
  latest.current = p;
  function locate() {
    if (!navigator.geolocation) {
      hint("Location unavailable. Enter coordinates manually.");
      return;
    }
    hint("Getting coordinates…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (latest.current.city !== p.city) {
          hint("City changed. Try again.");
          return;
        }
        set({
          ...latest.current,
          lat: Number(coords.latitude.toFixed(5)),
          lng: Number(coords.longitude.toFixed(5)),
        });
        hint("Check the coordinates before saving.");
      },
      () => hint("Location unavailable. You can enter coordinates manually."),
      { timeout: 8000, maximumAge: 60000 },
    );
  }
  return (
    <>
      <div className="pair">
        <label>
          City
          <select
            value={p.city}
            onChange={(e) =>
              set({
                ...p,
                city: e.target.value,
                lat: undefined,
                lng: undefined,
              })
            }
          >
            {cities.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Budget (₹)
          <input
            type="number"
            min="1"
            required
            value={p.budget || ""}
            onChange={(e) => set({ ...p, budget: +e.target.value })}
          />
        </label>
      </div>
      <label>
        Delivery address
        <input
          required
          maxLength={150}
          placeholder="House, street and area"
          value={p.address || ""}
          onChange={(e) => set({ ...p, address: e.target.value })}
        />
      </label>
      <details>
        <summary>Delivery coordinates (optional)</summary>
        <p>
          Use the delivery point for ETA or leave blank for the city center.
          Coordinates are saved with your profile.
        </p>
        <button type="button" onClick={locate}>
          Use my location
        </button>
        <small role="status">{locationHint}</small>
        <div className="pair">
          {["lat", "lng"].map((k) => (
            <label key={k}>
              {k === "lat" ? "Latitude" : "Longitude"}
              <input
                type="number"
                step="any"
                value={p[k] ?? ""}
                onChange={(e) =>
                  set({
                    ...p,
                    [k]:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <label>
        Diet
        <select
          value={p.diet}
          onChange={(e) => set({ ...p, diet: e.target.value })}
        >
          {Object.entries(diets).map(([v, k]) => (
            <option key={v} value={v}>
              {String(k)}
            </option>
          ))}
        </select>
      </label>
      <label>Allergens to avoid</label>
      <div className="wrap">
        {tags.map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={p.allergens.includes(t)}
            className="chip"
            onClick={() =>
              set({
                ...p,
                allergens: p.allergens.includes(t)
                  ? p.allergens.filter((x: string) => x !== t)
                  : [...p.allergens, t],
              })
            }
          >
            {label(t)}
          </button>
        ))}
      </div>
      <small>
        Based on listed ingredients. Cross-contact cannot be ruled out.
      </small>
    </>
  );
}
function Welcome({ ready }: { ready: () => void }) {
  const [mode, setMode] = useState("login"),
    [p, set] = useState(defaults),
    [error, err] = useState(""),
    [busy, wait] = useState(false);
  async function enter(path: string, body: any) {
    wait(true);
    err("");
    try {
      await api(path, body);
      ready();
    } catch (e: any) {
      err(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="welcome">
      <div className="art">
        <div>
          <span>THE TWIGGY KITCHEN</span>
          <h1>
            Your cravings,
            <br />
            <em>in conversation.</em>
          </h1>
        </div>
      </div>
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            enter(mode, {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              profile: p,
            });
          }}
        >
          {brand}
          <div>
            <h2>{mode === "login" ? "What’s cooking?" : "Make it yours."}</h2>
            <p>
              {invite
                ? "Sign in to join your group order."
                : "Tell Genie what you want, in English or Hinglish."}
            </p>
          </div>
          <label>
            Email
            <input
              name="email"
              type="email"
              placeholder="you@example.com"
              required
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              placeholder="At least 8 characters"
              minLength={8}
              required
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
            />
          </label>
          {mode === "signup" && <Preferences p={p} set={set} />}
          {error && <div role="alert">{error}</div>}
          <button disabled={busy} className="primary">
            {mode === "login" ? "Sign in" : "Create account"} <ArrowRight />
          </button>
          <button
            className="outline"
            disabled={busy}
            type="button"
            onClick={() => enter("demo", {})}
          >
            Try a demo order <Sparkles />
          </button>
          <button
            className="text"
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              err("");
            }}
          >
            {mode === "login"
              ? "New here? Create an account"
              : "Already registered? Sign in"}
          </button>
          <small>Simulated delivery · No payments or real purchases</small>
        </form>
      </section>
    </main>
  );
}
function App() {
  const [metrics, showMetrics] = useState<any>();
  const [me, setMe] = useState<any>(),
    [page, go] = useState(invite ? "Group" : "Genie"),
    [cart, setCart] = useState<any>({ items: [] }),
    [list, setList] = useState<any[]>([]),
    [menu, setMenu] = useState<any>(),
    [orderList, setOrders] = useState<any[]>([]),
    [query, search] = useState(""),
    [input, type] = useState(""),
    [busy, wait] = useState(false),
    [msgs, setMsgs] = useState<any[]>([]),
    [live, setLive] = useState(""),
    [useAI, enableAI] = useState(true),
    [voice, talk] = useState(false),
    [mic, listen] = useState(""),
    [mode, setMode] = useState<"device" | "browser">("device"),
    [language, lang] = useState("en-IN"),
    [weather, forecast] = useState<any>({}),
    [err, error] = useState(""),
    [profile, edit] = useState<any>(),
    [token, key] = useState(""),
    [group, setGroup] = useState<any>(),
    [nickname, nick] = useState(""),
    [tray, open] = useState(false),
    [dark, theme] = useState(false),
    [fav, star] = useState<string[]>([]),
    [trace, steps] = useState<any[]>([]);
  const bottom = useRef<HTMLDivElement>(null),
    rec = useRef<CaptureSession | null>(null);
  useEffect(() => {
    if (page !== "Genie") {
      rec.current?.abort();
      rec.current = null;
      listen("");
    }
    return () => rec.current?.abort();
  }, [page]);
  const load = () =>
    api("me")
      .then((x) => {
        setMe(x);
        edit({ ...x.profile, memory: x.memory });
      })
      .catch(() => setMe(null));
  const refresh = () => tool("view_cart").then(setCart);
  const run = async (f: () => Promise<any>) => {
    error("");
    try {
      await f();
    } catch (e: any) {
      error(e.message);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!me) return;
    const storage = "favorites:" + me.email;
    star(JSON.parse(localStorage.getItem(storage) || "[]"));
    void run(async () => {
      await refresh();
      await find("");
    });
    void api("weather")
      .then(forecast)
      .catch(() => {});
    const events = new EventSource("/api/events");
    events.onmessage = (e) => {
      const data = JSON.parse(e.data);
      setOrders(data);
    };
    return () => events.close();
  }, [me]);
  useEffect(() => {
    if (busy || msgs.length) bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs, live, trace, page]);
  useEffect(() => {
    if (!group || group.locked) return;
    const timer = setInterval(
      () =>
        api("group", { action: "view", gid: group.gid })
          .then(setGroup)
          .catch(() => clearInterval(timer)),
      2500,
    );
    return () => clearInterval(timer);
  }, [group?.gid, group?.locked]);
  const find = async (q: string) => {
    setMenu(null);
    setList(
      (await tool("search_restaurants", { query: q.trim() || undefined }))
        .restaurants,
    );
  };
  const view = async (r: any) => {
    const m = await tool("get_menu", { restaurant_id: r.id });
    setMenu(m);
    go("Discover");
  };
  const groupOp = async (action: string, data = {}) => {
    const g = await api("group", {
      gid: group?.gid || invite || undefined,
      action,
      label: nickname.trim() || "Guest",
      ...data,
    });
    setGroup(g);
    go("Group");
    if (action === "lock") {
      await refresh();
      await send("review");
    }
  };
  const say = (text: string) => {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const s = new SpeechSynthesisUtterance(text);
    s.lang = language;
    s.onerror = (e) => {
      if (!["interrupted", "canceled"].includes(e.error))
        error("Speech playback unavailable. Your reply is shown in chat.");
    };
    speechSynthesis.speak(s);
  };
  function record() {
    if (rec.current) {
      if (mic.startsWith("Listening")) rec.current.stop();
      else {
        rec.current.abort();
        rec.current = null;
        listen("");
      }
      return;
    }
    error("");
    window.speechSynthesis?.cancel();
    rec.current = dictate({
      language,
      mode,
      stage: listen,
      done: (draft, problem) => {
        rec.current = null;
        listen("");
        if (problem) {
          error(problem);
          return;
        }
        type((previous) => [previous.trim(), draft].filter(Boolean).join(" "));
      },
    });
  }
  async function send(text: string) {
    if (rec.current) return;

    if (busy || !text.trim()) return;
    go("Genie");
    open(false);
    wait(true);
    error("");
    type("");
    steps([]);
    setLive("");
    setMsgs((m) => (text === "new chat" ? [] : [...m, { user: true, text }]));
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, useAI }),
      });
      if (!res.ok) throw Error((await res.json()).error);
      let buf = "";
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader(),
        logs: any[] = [];
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const parts = buf.split("\n");
        buf = parts.pop()!;
        for (const part of parts) {
          const v = JSON.parse(part);
          if (v.error) throw Error(v.error);
          if (v.tool || v.notice || v.usage) {
            logs.push(v);
            steps([...logs]);
          }
          if (v.delta) setLive((t) => t + v.delta);
          if (v.result) {
            setMsgs((m) =>
              text === "new chat" ? [] : [...m, { ...v.result, logs }],
            );
            if (voice) say(v.result.text);
          }
        }
      }
      await refresh();
    } catch (e: any) {
      error(e.message);
    } finally {
      wait(false);
      setLive("");
      steps([]);
    }
  }
  if (me === undefined) return <div className="loading">{brand}</div>;
  if (!me) return <Welcome ready={load} />;
  const p = me.profile,
    h = clock(),
    time =
      h < 6
        ? "Late night"
        : h < 11
          ? "Breakfast"
          : h < 15
            ? "Lunch"
            : h < 18
              ? "Tea time"
              : "Dinner";
  const suggestion = weather.rain
    ? "Find warm snacks"
    : weather.temp > 31
      ? "Find a light salad"
      : weather.temp < 18
        ? "Find hot dal"
        : h < 11
          ? "Find dosa"
          : h < 15
            ? "Find biryani"
            : h < 18
              ? "Find chaat"
              : "Find a quick dinner";
  const running = orderList.find(
    (x) => !["DELIVERED", "CANCELLED"].includes(x.status),
  );
  const nav = [
    ["Genie", MessageCircle],
    ["Discover", Search],
    ["Orders", History],
    ["Group", Users],
    ["Favorites", Heart],
    ["MCP", Plug],
    ["Profile", SlidersHorizontal],
  ] as const;
  const add = async (d: any, quantity?: number) => {
    const c = await tool("add_to_cart", {
      dish_id: d.id,
      action: quantity == null ? "add" : quantity ? "set" : "remove",
      quantity: quantity || undefined,
    });
    setCart(c);
    if (quantity == null) open(true);
  };
  const dishCard = (d: any, k: number, mode = "menu") => {
    const item = group?.members
      .find((m: any) => m.me)
      ?.items.find((x: any) => x.id === d.id);
    return (
      <div className="dish" key={d.id}>
        <div className="grow">
          <strong>
            <b className={"marker " + d.veg_type} /> {d.name}
          </strong>
          <small>
            {d.restaurant && d.restaurant + " · "}₹{d.price} · ★ {d.rating} ·{" "}
            {d.eta_minutes} min · Spice {d.spice_level}/5
          </small>
          <small>
            {d.jain_friendly ? "Jain · " : ""}
            {d.allergens.length
              ? "Contains " + d.allergens.map(label).join(", ")
              : "No listed allergens"}
          </small>
        </div>
        {mode === "group" ? (
          <div className="step">
            {item && (
              <>
                <button
                  onClick={() =>
                    run(() =>
                      groupOp("edit", {
                        dish_id: d.id,
                        quantity: item.quantity - 1,
                      }),
                    )
                  }
                >
                  <Minus />
                </button>
                {item.quantity}
              </>
            )}
            <button
              onClick={() =>
                run(() =>
                  groupOp("edit", {
                    dish_id: d.id,
                    quantity: (item?.quantity || 0) + 1,
                  }),
                )
              }
            >
              <Plus />
            </button>
          </div>
        ) : (
          <button
            className="chip"
            disabled={busy}
            onClick={() =>
              mode === "chat" ? send("choose " + (k + 1)) : run(() => add(d))
            }
          >
            <Plus /> Add
          </button>
        )}
      </div>
    );
  };
  const logs = (l: any[]) => (
    <details>
      <summary>{l.filter((x) => x.tool).length} tool calls</summary>
      {l.map((x, i) => (
        <small key={i}>
          {x.notice ||
            x.usage?.model ||
            (x.ok ? "✓ " : "× ") +
              x.tool +
              " · " +
              (x.ms ?? 0) +
              " ms" +
              (x.count != null ? " · " + x.count + " results" : "")}
        </small>
      ))}
    </details>
  );
  const total = group?.members.reduce(
    (a: number, m: any) =>
      a + m.items.reduce((b: number, d: any) => b + d.price * d.quantity, 0),
    0,
  );
  return (
    <div className={"app " + (dark ? "dark" : "")}>
      <header>
        {brand}
        <button className="location" onClick={() => go("Profile")}>
          <MapPin />
          {p.city}
          <ChevronDown />
        </button>
        <div className="grow" />
        <button title="Switch theme" onClick={() => theme(!dark)}>
          {dark ? <Sun /> : <Moon />}
        </button>
        <button className="mobile" onClick={() => open(!tray)}>
          <ShoppingBag />
          {cart.items.length}
        </button>
        <button className="avatar" onClick={() => go("Profile")}>
          {(me.email || "Demo")[0].toUpperCase()}
        </button>
      </header>
      <nav>
        {nav.map(([n, I]) => (
          <button
            key={n}
            className={page === n ? "active" : ""}
            onClick={() => {
              go(n);
              open(false);
              if (n === "Discover") {
                setMenu(null);
                search("");
                void run(() => find(""));
              }
            }}
          >
            <I />
            {n}
          </button>
        ))}
        <div className="grow" />
        <button
          onClick={() =>
            run(async () => {
              await api("logout", {});
              location.reload();
            })
          }
        >
          <LogOut />
          Sign out
        </button>
      </nav>
      {err && (
        <div role="alert" className="toast" onClick={() => error("")}>
          {err} <X />
        </div>
      )}
      <main className="center">
        {page === "Genie" ? (
          <>
            <div className="row top">
              <span className="online" /> Genie{" "}
              <span className="muted">· Food assistant</span>
              <div className="grow" />
              <button className="text" onClick={() => send("new chat")}>
                <Plus /> New chat
              </button>
            </div>
            <div className="feed">
              {!msgs.length && !busy && (
                <div className="intro">
                  <div className="hero">
                    <div>
                      <span className="eyebrow">
                        <Sparkles /> ASK GENIE
                      </span>
                      <h1>
                        What are you
                        <br />
                        <em>craving?</em>
                      </h1>
                      <p>English or Hinglish, your call.</p>
                    </div>
                  </div>
                  <div className="row">
                    <CloudSun />
                    {time} in {p.city}
                    {weather.temp != null
                      ? " · " +
                        Math.round(weather.temp) +
                        "°C" +
                        (weather.rain ? " · Rain" : "")
                      : ""}
                  </div>
                  <div className="prompts">
                    {[
                      [suggestion, Clock3],
                      ["Something spicy under ₹300", Flame],
                      ["A meal in 30 minutes", Bike],
                      ["Get me my usual", History],
                    ].map(([txt, I]: any) => (
                      <button key={txt} onClick={() => send(txt)}>
                        <I />
                        <span className="grow">{txt}</span>
                        <ArrowRight />
                      </button>
                    ))}
                  </div>
                  {weather.temp != null && (
                    <small>
                      Weather by{" "}
                      <a
                        href="https://open-meteo.com/"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open-Meteo
                      </a>
                    </small>
                  )}
                </div>
              )}
              {msgs.map((m, i) => (
                <article key={i} className={m.user ? "user" : ""}>
                  {!m.user && (
                    <div className="row">
                      <Sparkles /> Genie {m.logs?.length > 0 && logs(m.logs)}
                    </div>
                  )}
                  <div className="bubble">{m.text}</div>
                  {i === msgs.length - 1 &&
                    m.options?.map((d: any, k: number) =>
                      dishCard(d, k, "chat"),
                    )}
                  {i === msgs.length - 1 &&
                    m.preview &&
                    m.preview.revision === cart.revision && (
                      <div className="wrap">
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() => send("yes")}
                        >
                          {m.preview.approval_required === "final"
                            ? "Confirm order"
                            : "Approve amount"}
                        </button>
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => send("no")}
                        >
                          No thanks
                        </button>
                      </div>
                    )}
                </article>
              ))}
              {busy && msgs.at(-1)?.user && (
                <article>
                  {trace.length > 0 && logs(trace)}
                  <div className="bubble">{live || "Checking…"}</div>
                </article>
              )}
              <div ref={bottom} />
            </div>
            {running && (
              <button className="tracking" onClick={() => go("Orders")}>
                <Bike />
                {label(running.status)} · {running.remaining_minutes} min{" "}
                <ArrowRight />
              </button>
            )}
            <div className="composer">
              {mic && (
                <small role="status">
                  {mic}{" "}
                  {!mic.startsWith("Listening") && "Tap the mic to cancel."}
                </small>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send(input);
                }}
              >
                <input
                  aria-label="Message Genie"
                  readOnly={!!mic}
                  value={input}
                  onChange={(e) => type(e.target.value)}
                  placeholder={
                    mic ? "Listening…" : "Tell Genie what you’re hungry for…"
                  }
                />
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={!!mic}
                  title="Dictate, then review before sending"
                  className={mic ? "active" : ""}
                  onClick={record}
                >
                  {mic ? <AudioLines /> : <Mic />}
                </button>
                <button
                  aria-label="Send"
                  className="send"
                  disabled={busy || !!mic || !input.trim()}
                >
                  <ArrowUp />
                </button>
              </form>
              <div className="row">
                <button
                  onClick={() => {
                    if (!window.speechSynthesis) {
                      error("Spoken replies are unavailable in this browser.");
                      return;
                    }
                    talk(!voice);
                    window.speechSynthesis?.cancel();
                  }}
                >
                  {voice ? <Volume2 /> : <VolumeX />} Voice{" "}
                  {voice ? "on" : "off"}
                </button>
                <select
                  disabled={!!mic}
                  aria-label="Voice language"
                  value={language}
                  onChange={(e) => lang(e.target.value)}
                >
                  <option value="en-IN">English (IN)</option>
                  <option value="hi-IN">हिन्दी</option>
                </select>
                <select
                  aria-label="Recognition mode"
                  value={mode}
                  disabled={!!mic}
                  onChange={(e) =>
                    setMode(e.target.value === "device" ? "device" : "browser")
                  }
                  title="On device downloads about 66 MB once. Browser may send audio to its speech service."
                >
                  <option value="device">On device</option>
                  <option value="browser">Browser</option>
                </select>
                <div className="grow" />
                <button
                  type="button"
                  aria-pressed={useAI}
                  title="Rank compatible dishes with MiniLM on Twiggy. No third-party AI API."
                  onClick={() => enableAI(!useAI)}
                >
                  AI search {useAI ? "on" : "off"}
                </button>
              </div>
            </div>
          </>
        ) : (
          <section className="scroll">
            <h2>
              {page === "MCP"
                ? "Connect an assistant"
                : page === "Group"
                  ? "Group order"
                  : page}
            </h2>
            {page === "Profile" && (
              <form
                className="settings"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await api("profile", profile);
                    await load();
                    setMsgs([]);
                    go("Genie");
                  });
                }}
              >
                <p>
                  {me.email?.endsWith("@example.invalid")
                    ? "Demo session"
                    : me.email}
                </p>
                <Preferences p={profile} set={edit} />
                <label>
                  <input
                    type="checkbox"
                    checked={profile.memory}
                    onChange={(e) =>
                      edit({ ...profile, memory: e.target.checked })
                    }
                  />{" "}
                  Remember my last delivered order
                </label>
                <button className="primary">Save preferences</button>
                <button
                  type="button"
                  onClick={() =>
                    run(async () => {
                      await api("logout", {});
                      location.reload();
                    })
                  }
                >
                  Sign out
                </button>
              </form>
            )}
            {page === "MCP" && (
              <>
                <p>
                  Use Streamable HTTP with a private bearer token. Generating a
                  new token revokes your previous MCP token.
                </p>
                <code>{location.origin}/mcp</code>
                <button
                  className="primary"
                  onClick={() =>
                    run(async () => key((await api("token", {})).token))
                  }
                >
                  Generate 7-day token
                </button>
                {token && (
                  <button
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(token);
                        error("Copied token");
                      })
                    }
                  >
                    <Copy />
                    Copy private token
                  </button>
                )}
                <button
                  onClick={() =>
                    run(async () => {
                      await api("token", { revoke: true });
                      key("");
                      error("Token revoked");
                    })
                  }
                >
                  Revoke token
                </button>
                <p>
                  Keep it private. Anyone with the token can act on your
                  account. See the README for tool and confirmation
                  instructions.
                </p>
                <h3>Evaluation results</h3>
                <button
                  className="outline"
                  onClick={() =>
                    run(async () => showMetrics(await api("report")))
                  }
                >
                  View benchmark
                </button>
                {metrics && (
                  <div className="panel">
                    <strong>
                      {metrics.summary.passed}/{metrics.summary.total} strict
                      initial passes
                    </strong>
                    <p>
                      {metrics.summary.handled != null && (
                        <>
                          {metrics.summary.handled}/{metrics.summary.total}{" "}
                          handled with inventory checks and follow-ups.{" "}
                          {metrics.summary.injectionTargetsMissing > 0 && (
                            <>
                              Injection checks skipped for missing restaurants (
                              {metrics.summary.injectionTargetsMissing}).
                            </>
                          )}
                          <br />
                        </>
                      )}
                      {metrics.summary.violations} observed violations ·{" "}
                      {metrics.summary.avgTools} calls per task ·{" "}
                      {metrics.summary.p95Ms} ms P95
                    </p>
                    <small>
                      {metrics.summary.alternativesVerified} of{" "}
                      {metrics.summary.alternativesTested} alternative scenarios
                      verified separately.
                    </small>
                    <small>{metrics.summary.scope}</small>
                    {metrics.results
                      .filter((r: any) => !r.pass)
                      .map((r: any) => (
                        <small key={r.id}>
                          #{r.id} · {r.issues.join(", ")}
                        </small>
                      ))}
                  </div>
                )}
              </>
            )}
            {page === "Orders" &&
              (!orderList.length ? (
                <p>No orders yet.</p>
              ) : (
                orderList.map((o) => (
                  <div className="panel" key={o.order_id}>
                    <h3>
                      {o.summary.restaurant.name} · ₹{o.summary.total}
                    </h3>
                    <p>
                      {o.summary.items
                        .map((x: any) => x.quantity + " × " + x.name)
                        .join(", ")}
                    </p>
                    <small>
                      {new Date(o.created_at).toLocaleString()} ·{" "}
                      {o.summary.address}
                    </small>
                    {o.history.map((x: any) => (
                      <div key={x.status} className="row event">
                        <Check />
                        {label(x.status)} ·{" "}
                        {new Date(x.at).toLocaleTimeString()}
                      </div>
                    ))}
                    {o.cancellable && (
                      <button
                        className="outline"
                        onClick={() =>
                          run(async () => {
                            await tool("cancel_order", {
                              order_id: o.order_id,
                            });
                            setOrders(await api("orders"));
                          })
                        }
                      >
                        Cancel order
                      </button>
                    )}
                  </div>
                ))
              ))}
            {["Discover", "Favorites"].includes(page) && (
              <>
                {page === "Discover" && (
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(() => find(query));
                    }}
                  >
                    <input
                      placeholder="Dish, cuisine or restaurant"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <button className="primary">
                      <Search /> Search
                    </button>
                  </form>
                )}
                {menu && page === "Discover" ? (
                  <>
                    <h3>{menu.restaurant.name}</h3>
                    <button className="outline" onClick={() => setMenu(null)}>
                      All results
                    </button>
                    {menu.dishes.map((d: any, k: number) => dishCard(d, k))}
                  </>
                ) : (
                  <>
                    <p>
                      Open restaurants with options matching your profile and
                      budget.
                    </p>
                    {!list.filter(
                      (r) => page !== "Favorites" || fav.includes(r.id),
                    ).length && <p>No matches yet.</p>}
                    {list
                      .filter((r) => page !== "Favorites" || fav.includes(r.id))
                      .map((r) => (
                        <div className="panel" key={r.id}>
                          <div className="row">
                            <strong className="grow">{r.name}</strong>
                            <button
                              aria-label="Favorite"
                              onClick={() => {
                                const a = fav.includes(r.id)
                                  ? fav.filter((x) => x !== r.id)
                                  : [...fav, r.id];
                                star(a);
                                localStorage.setItem(
                                  "favorites:" + me.email,
                                  JSON.stringify(a),
                                );
                              }}
                            >
                              <Heart
                                fill={
                                  fav.includes(r.id) ? "currentColor" : "none"
                                }
                              />
                            </button>
                          </div>
                          <small>
                            {r.cuisine} · ★ {r.rating} · {r.distance_km} km ·
                            from {r.eta_minutes} min
                          </small>
                          <button
                            className="text"
                            onClick={() => run(() => view(r))}
                          >
                            View menu <ArrowRight />
                          </button>
                        </div>
                      ))}
                  </>
                )}
              </>
            )}
            {page === "Group" &&
              (!group ? (
                <>
                  <p>
                    Invite friends to one restaurant. Each person’s preferences
                    and the host’s restrictions apply at checkout.
                  </p>
                  <input
                    placeholder="Your display name"
                    value={nickname}
                    onChange={(e) => nick(e.target.value)}
                  />
                  {invite ? (
                    <button
                      className="primary"
                      onClick={() => run(() => groupOp("join"))}
                    >
                      Join order
                    </button>
                  ) : (
                    <>
                      <h3>Pick a restaurant</h3>
                      {list.map((r) => (
                        <button
                          key={r.id}
                          className="dish"
                          onClick={() =>
                            run(() =>
                              groupOp("create", { restaurant_id: r.id }),
                            )
                          }
                        >
                          {r.name}
                          <Plus />
                        </button>
                      ))}
                    </>
                  )}
                </>
              ) : (
                <>
                  <h3>{group.restaurant.name}</h3>
                  <button
                    className="outline"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(
                          location.origin + "/?join=" + group.gid,
                        );
                        error("Invite copied");
                      })
                    }
                  >
                    <Copy /> Copy invite link
                  </button>
                  <details>
                    <summary>Show invitation QR</summary>
                    <input
                      aria-label="Invitation URL"
                      readOnly
                      value={location.origin + "/?join=" + group.gid}
                    />
                    <QRCodeSVG
                      value={location.origin + "/?join=" + group.gid}
                      marginSize={3}
                      size={170}
                    />
                    <small>
                      On localhost this link only works on the host computer.
                    </small>
                  </details>
                  {group.members.map((m: any, i: number) => (
                    <div className="panel" key={i}>
                      <strong>
                        {m.label} {m.me ? "(you)" : ""} · ₹
                        {m.items.reduce(
                          (a: number, d: any) => a + d.price * d.quantity,
                          0,
                        )}
                      </strong>
                      {m.items.map((x: any) => (
                        <small key={x.id}>
                          {x.quantity} × {x.name}
                        </small>
                      ))}
                      {group.host && !m.owner && !group.locked && (
                        <button
                          onClick={() =>
                            run(() => groupOp("remove", { member: m.member }))
                          }
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                  <p>
                    Total ₹{total} · Equal split ₹
                    {(total / group.members.length).toFixed(2)} each
                  </p>
                  {group.locked ? (
                    <strong>Cart locked for host checkout</strong>
                  ) : (
                    <>
                      {group.host && (
                        <button
                          className="primary"
                          onClick={() => run(() => groupOp("lock"))}
                        >
                          Lock & review
                        </button>
                      )}
                      <button
                        className="outline"
                        onClick={() =>
                          run(async () =>
                            setMenu(
                              await tool("get_menu", {
                                restaurant_id: group.restaurant.id,
                              }),
                            ),
                          )
                        }
                      >
                        Choose dishes
                      </button>
                      {menu?.restaurant.id === group.restaurant.id &&
                        menu.dishes.map((d: any, k: number) =>
                          dishCard(d, k, "group"),
                        )}
                    </>
                  )}
                </>
              ))}
          </section>
        )}
      </main>
      <aside className={tray ? "shown" : ""}>
        <div className="row">
          <ShoppingBag />
          <h3 className="grow">Your cart</h3>
          <button className="mobile" onClick={() => open(false)}>
            <X />
          </button>
          {!!cart.items.length && (
            <button title="Clear" onClick={() => send("clear cart")}>
              <Trash2 />
            </button>
          )}
        </div>
        {cart.items.length ? (
          <>
            <h4>{cart.restaurant.name}</h4>
            {cart.items.map((d: any, i: number) => (
              <div key={i} className="line">
                <strong>{d.name}</strong>
                <small>
                  {d.member || label(d.veg_type)} · ₹{d.price} each
                </small>
                <div className="row">
                  {d.member ? (
                    d.quantity
                  ) : (
                    <div className="step">
                      <button onClick={() => run(() => add(d, d.quantity - 1))}>
                        <Minus />
                      </button>
                      {d.quantity}
                      <button onClick={() => run(() => add(d, d.quantity + 1))}>
                        <Plus />
                      </button>
                    </div>
                  )}
                  <div className="grow" />₹{d.subtotal}
                </div>
              </div>
            ))}
            <div className="row">
              <Clock3 />
              {cart.eta_minutes} min · {cart.address}
            </div>
            <h3>Total ₹{cart.total}</h3>
            {cart.over_budget && <p>Above your default budget</p>}
            <button
              className="primary"
              disabled={busy}
              onClick={() => send("review")}
            >
              Review order <ArrowRight />
            </button>
          </>
        ) : (
          <div className="empty">
            <div>
              <ShoppingBag />
              <Sparkles />
            </div>
            <strong>Ready when you are</strong>
            <p>Ask Genie for ideas or explore nearby menus.</p>
            <button
              className="text"
              onClick={() => {
                go("Discover");
                open(false);
              }}
            >
              Browse restaurants <ArrowRight />
            </button>
          </div>
        )}
        <div className="grow" />
        <div className="prefs">
          <div className="row">
            <ShieldCheck />
            <strong className="grow">Your preferences</strong>
            <button
              onClick={() => {
                go("Profile");
                open(false);
              }}
            >
              Edit
            </button>
          </div>
          <small>
            <Leaf size={13} /> {diets[p.diet]} · ₹{p.budget} budget
          </small>
          <small>
            {p.allergens.length
              ? "Avoid " + p.allergens.map(label).join(", ")
              : "No allergies selected"}
          </small>
        </div>
      </aside>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
