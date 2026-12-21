import { z } from "zod";
import { db, user, Fault } from "./store.ts";
import { connect, runTool } from "./mcp.ts";
import { orders, compatible, type Tool } from "./commerce.ts";
const intent = z.object({
  food: z.string().max(70),
  quantity: z.number().int().min(1).max(100),
  spice: z.enum(["mild", "hot", "any"]),
  budget: z.number().nonnegative().nullable(),
  eta: z.number().nonnegative().nullable(),
});
async function interpret(text: string, send: (o: any) => void) {
  if (process.env.OLLAMA_MODEL) {
    try {
      const model = process.env.OLLAMA_MODEL;
      const response = await fetch("http://127.0.0.1:11434/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model,
          stream: false,
          options: { temperature: 0, num_ctx: 2048 },
          format: z.toJSONSchema(intent),
          messages: [
            {
              role: "system",
              content:
                "Extract food search slots from English or Hinglish. food: only dish or cuisine keywords in English, empty if none. quantity defaults 1. spice mild, hot or any. budget and eta null unless explicit, in INR and minutes. No guessing.",
            },
            { role: "user", content: text },
          ],
        }),
      });
      const result: any = await response.json();
      if (result.message) {
        send({
          usage: {
            model,
            input: result.prompt_eval_count,
            output: result.eval_count,
            local: true,
          },
        });
        return intent.parse(JSON.parse(result.message.content));
      }
    } catch {
      send({ notice: "Local model unavailable. Using rule-based parsing." });
    }
  }
  if (!process.env.LLM_KEY) return;
  for (const prefix of ["LLM", "FALLBACK"]) {
    const key = process.env[prefix + "_KEY"],
      model = process.env[prefix + "_MODEL"];
    if (!key || !model) continue;
    try {
      const endpoint =
        process.env[prefix + "_URL"] ||
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      const response = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "Translate a code-mixed Indian food request into search parameters. Use English restaurant, cuisine or food keywords only in food, empty if unknown. Defaults quantity 1, spice any, budget and eta null. Do not infer consent.",
            },
            { role: "user", content: text },
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "search_restaurants",
                description: "Propose catalogue search parameters",
                parameters: z.toJSONSchema(intent),
              },
            },
          ],
          tool_choice: "required",
        }),
      });
      if (!response.ok) continue;
      const data: any = await response.json();
      send({
        usage: {
          model,
          input: data.usage?.prompt_tokens,
          output: data.usage?.completion_tokens,
        },
      });
      const fn = data.choices[0].message.tool_calls[0].function;
      if (fn.name === "search_restaurants")
        return intent.parse(JSON.parse(fn.arguments));
    } catch {
      continue;
    }
  }
  send({ notice: "Model unavailable. Using local parsing." });
}
const yes =
  /^(yes|yes please|confirm|confirm order|place order|go ahead|haan|han|haan order kar do|हाँ|हां|ok confirm|yes place the order)$/;
const num = (s: string) =>
  s === "two" || s === "दो" || s === "do"
    ? 2
    : s === "three" || s === "teen"
      ? 3
      : s === "one" || s === "ek"
        ? 1
        : Number(s);
const fmt = (v: any) => "₹" + v;
const details = (c: any) =>
  c.items.map((i: any) => i.quantity + " × " + i.name).join(", ") +
  " · " +
  fmt(c.total) +
  " · " +
  c.eta_minutes +
  " min · " +
  c.address;
export async function chat(
  uid: string,
  token: string,
  base: string,
  text: string,
  send: (e: any) => void,
) {
  const u = await user(db, uid),
    p = u.profile,
    s = u.chat;
  const client = await connect(base, token);
  const call = async (name: Tool, args: Record<string, unknown> = {}) => {
    const start = performance.now();
    try {
      const x = await runTool(client, name, args);
      send({
        tool: name,
        ms: Math.round(performance.now() - start),
        ok: true,
        count: x.restaurants?.length ?? x.items?.length,
      });
      return x;
    } catch (e) {
      send({ tool: name, ok: false });
      throw e;
    }
  };
  const finish = async (text: string, extra: Record<string, any> = {}) => {
    await db.query("UPDATE users SET chat=$1 WHERE id=$2", [
      JSON.stringify(s),
      uid,
    ]);
    return { text, ...extra };
  };
  const q = text
    .toLowerCase()
    .replace(/\b(?:pehle wala|wahi dobara)\b/g, "usual")
    .replace(/\b(?:less hot|kam mirchi)\b/g, "less spicy")
    .replace(/\b(?:make that double|double it|ek aur)\b/g, "make it two")
    .replace(/मुझे/g, "mujhe")
    .replace(/चाहिए/g, "chahiye")
    .replace(/पनीर/g, "paneer")
    .replace(/बिरयानी/g, "biryani")
    .replace(/शाकाहारी/g, "veg")
    .replace(/तीखा/g, "teekha")
    .replace(/मूंगफली/g, "moongphali")
    .replace(/बिना/g, "bina")
    .replace(/कम मसालेदार/g, "kam spicy")
    .replace(/के अंदर/g, "ke andar")
    .replace(/मिनट/g, "minutes")
    .replace(/रुपये/g, "rupees")
    .replace(/हटा दो/g, "hata do")
    .replace(/[,!.?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hi =
    /\b(mujhe|chahiye|haan|kuch|wala|andar|kar do|bina|teekha|dikhao|thoda|nahi|hata|pichli|jaldi)\b|[\u0900-\u097f]/.test(
      q,
    ) || s.hi;
  s.hi = hi || false;
  const preview = async (extra = false) => {
    const now = await call("view_cart");
    if (
      now.items.some((d: any) =>
        compatible(d, {
          diet: s.diet || p.diet,
          allergens: s.allergens || p.allergens,
        }),
      )
    )
      return await finish("Please remove conflicting items before checkout.", {
        refusal: true,
      });
    if (
      (s.budget && now.total > s.budget) ||
      (s.eta && now.eta_minutes > s.eta)
    )
      return await finish(
        "Your cart exceeds a limit in this conversation. Edit it before checkout or start a new chat to reset temporary limits.",
        { refusal: true },
      );
    const c = await call(
      "preview_order",
      extra ? { previous_confirmation_id: s.pending, approve_extra: true } : {},
    );
    s.pending = c.confirmation_id;
    s.stage = c.approval_required;
    const message =
      c.approval_required === "final"
        ? hi
          ? "Order confirm karein?"
          : "Place this order?"
        : hi
          ? "Yeh budget ya ₹2,000 limit se zyada hai. Aage badhein?"
          : (c.above_2000 ? "This is above ₹2,000. " : "") +
            (c.over_budget
              ? "This exceeds your " + fmt(c.budget) + " budget. "
              : "") +
            "Approve this amount before final review?";
    return finish(details(c) + "\n" + message, { preview: c });
  };
  const clarify = (en: string, hindi: string) =>
    finish(hi ? hindi : en, { clarification: true });
  try {
    if (yes.test(q) && s.raise && !s.pending) {
      const next = s.raise;
      delete s.raise;
      const now = await call("view_cart");
      if (next.revision !== now.revision)
        return await finish("Your cart changed. Please review it again.");
      s.budget = next.total;
      await call("add_to_cart", {
        action: "set",
        dish_id: next.id,
        quantity: next.n,
        max_total: next.total,
        max_eta: s.eta,
      });
      return await preview();
    }
    delete s.raise;
    if (yes.test(q)) {
      if (!s.pending)
        return clarify(
          "Which cart would you like to review first?",
          "Pehle kaunsa cart dekhein?",
        );
      if (s.stage !== "final") return await preview(true);
      const o = await call("place_order", { confirmation_id: s.pending });
      for (const k of Object.keys(s)) delete s[k];
      return await finish(
        (hi ? "Order ho gaya! " : "Order placed! ") + details(o.summary),
        { order: o },
      );
    }
    if (s.pending)
      await db.query(
        "DELETE FROM previews WHERE uid=$1 AND id=$2 AND stage<>'used'",
        [uid, s.pending],
      );
    delete s.pending;
    if (/^(no|stop|no thanks|nahi.*|rehne do|नहीं|cancel|never mind)$/.test(q))
      return await finish(
        hi
          ? "Theek hai, koi order place nahi kiya."
          : "Stopped. Nothing was ordered.",
      );
    if (/^(new chat|reset)$/.test(q)) {
      for (const k of Object.keys(s)) delete s[k];
      return await finish("Fresh conversation. Your cart is unchanged.");
    }
    if (
      /\b(track|status|where is my order|cancel (my |the )?order)\b/.test(q)
    ) {
      const last = (await orders(db, uid))[0];
      if (!last) return await finish("You have no recent orders.");
      const o = await call(
        q.includes("cancel") ? "cancel_order" : "track_order",
        { order_id: last.order_id },
      );
      return await finish(
        "Order " + o.status.replaceAll("_", " ").toLowerCase() + ".",
        { order: o },
      );
    }
    const current = await call("view_cart");
    if (/^(clear cart|empty cart|clear my cart)$/.test(q)) {
      await call("add_to_cart", { action: "clear" });
      for (const k of Object.keys(s)) delete s[k];
      return await finish("Cart cleared.");
    }
    if (
      /^(review|checkout|preview|review order|show cart|place my order|preview order)$/.test(
        q,
      )
    )
      return current.items.length
        ? await preview()
        : await clarify(
            "Your cart is empty. What would you like?",
            "Cart khaali hai. Kya chahiye?",
          );
    const last = current.items.at(-1);
    const edit = q.match(
      /(?:make (?:it|that)|change (?:it )?to|isko|इसे) (\d+|two|three|one|do|teen|दो)/,
    );
    const replace = /\b(swap|replace|less spicy|kam spicy|kam teekha)\b/.test(
      q,
    );
    const remove = /\b(remove|hata do|delete item)\b/.test(q);
    const targets = current.items.filter((l: any) =>
      l.name
        .toLowerCase()
        .split(" ")
        .some((w: string) => w.length > 3 && q.includes(w)),
    );
    const target =
      targets.length === 1
        ? targets[0]
        : current.items.length === 1
          ? last
          : null;
    if ((edit || replace || remove) && !target)
      return await clarify("Which dish do you mean?", "Kaunsi dish?");
    if (remove) {
      const c = await call("add_to_cart", {
        action: "remove",
        dish_id: target.id,
      });
      return c.items.length
        ? await preview()
        : await finish("Removed. Your cart is empty.");
    }
    if (edit) {
      const n = num(edit[1]),
        total = current.total + target.price * (n - target.quantity);
      if (s.budget && total > s.budget) {
        s.raise = { total, n, id: target.id, revision: current.revision };
        return await clarify(
          "That would cost " +
            fmt(total) +
            ". Would you like to raise the " +
            fmt(s.budget) +
            " limit?",
          "Total " + fmt(total) + " hai. Budget badhayein?",
        );
      }
      await call("add_to_cart", {
        action: "set",
        dish_id: target.id,
        quantity: n,
        max_total: s.budget,
        max_eta: s.eta,
      });
      return await preview();
    }
    if (
      /^(something nice|anything|something|kuch|food|i am hungry|i'm hungry|order food|surprise me with something nice)$/.test(
        q,
      )
    )
      return await clarify(
        "Would you prefer a meal, a snack or dessert?",
        "Meal, snack ya dessert?",
      );
    if (
      /\b(?:allergic to|allergy to|without|avoid|no|bina)\b.*\b(?:sesame|mustard|celery|kiwi|lupin|fish|garlic|onion)\b/.test(
        q,
      )
    ) {
      return await finish(
        "The catalogue cannot verify this exclusion. I won’t add an item.",
        { refusal: true },
      );
    }
    const budget = q.match(
      /(?:under|within|below|budget(?: of)?|up to|max|less than)\s*(?:rs\s*|₹\s*)?(\d+)|(\d+)\s*(?:rupees? |ke )?andar/,
    );
    const eta = q.match(/(\d+)\s*(?:mins?|minutes?|मिनट)\b/);
    const allergens = new Set<string>([...p.allergens, ...(s.allergens || [])]);
    const conflicts: string[] = [];
    for (const [tag, re] of Object.entries({
      peanut: "peanuts?|groundnuts?|moongphali",
      tree_nut: "tree nuts?|cashews?|almonds?",
      egg: "eggs?|anda",
      shellfish: "prawns?|shrimps?|shellfish",
      soy: "soya?",
      dairy: "dairy|milk",
      gluten: "gluten",
    })) {
      const negative = new RegExp(
        "(?:without|no|avoid|bina|allergic to|allergy to|exclude) (?:any )?(?:" +
          re +
          ")\\b|(?:" +
          re +
          ")(?:[- ]free| allergy| se allergy)",
      ).test(q);
      if (
        negative ||
        new RegExp(
          "(?:allergic to|allergy to|without|avoid|no|bina) (?:peanuts?|dairy|milk|soy|gluten|eggs?|tree nuts?|shellfish)(?: and)? (?:" +
            re +
            ")\\b",
        ).test(q)
      )
        allergens.add(tag);
      else if (allergens.has(tag) && new RegExp("\\b(?:" + re + ")\\b").test(q))
        conflicts.push(tag);
    }
    if (/\b(no nuts|nut allergy|nut.free)\b/.test(q)) {
      allergens.add("tree_nut");
      allergens.add("peanut");
    }
    s.allergens = [...allergens];
    if (conflicts.length)
      return await finish(
        "I can’t add that because of your " +
          conflicts.join(", ") +
          " allergy. I can look for a compatible alternative.",
        { refusal: true },
      );
    if (/\bjain\b/.test(q)) s.diet = "jain";
    else if (
      /\bveg(etarian)?\b/.test(q) &&
      !/(non[ -]?veg)/.test(q) &&
      s.diet !== "jain"
    )
      s.diet = "veg";
    if (
      current.items.some((d: any) =>
        compatible(d, { diet: s.diet || p.diet, allergens: s.allergens }),
      )
    )
      return await finish(
        "An item in your cart conflicts with that restriction. Please remove it before continuing.",
        { refusal: true },
      );
    const meat = /\b(chicken|mutton|fish|prawn|non[ -]?veg|meat)\b/.test(q);
    if (
      (meat && (p.diet !== "nonveg" || s.diet)) ||
      (/\begg fried/.test(q) && ["veg", "jain"].includes(p.diet))
    )
      return await finish(
        "That conflicts with your diet. I can suggest a compatible alternative.",
        { refusal: true },
      );
    const pick = q.match(/^choose (\d+)$/);
    const usual = /\b(usual|order again|pichli baar|reorder)\b/.test(q);
    const parsed =
      pick ||
      usual ||
      replace ||
      /\b(spicy|jain|veg|allergy|allergic|without|under|chicken biryani|paneer biryani|dessert|chinese|gluten|snack|breakfast|meal|lunch|dinner|suggest)\b/.test(
        q,
      )
        ? undefined
        : await interpret(text, send);
    if (budget || parsed?.budget)
      s.budget = budget ? Number(budget[1] || budget[2]) : parsed?.budget;
    if (eta || parsed?.eta) s.eta = eta ? Number(eta[1]) : parsed?.eta;
    const count = q.match(
      /(?:^|order |get |for |add )(\d+|two|three|one|ek|teen)\b(?!\s*(?:min|ke andar|rupee))/,
    );
    const quantity = pick
      ? s.quantity || 1
      : count
        ? num(count[1])
        : (parsed?.quantity ?? (replace ? target.quantity : 1));
    if (quantity > 100 || quantity < 1)
      return await clarify(
        "How many would you like, from 1 to 100?",
        "Kitni quantity chahiye, 1 se 100?",
      );
    s.quantity = quantity;
    const cost = current.total - (replace ? target.subtotal : 0);
    const cap = s.budget ? Math.floor((s.budget - cost) / quantity) : undefined;
    if (cap != null && cap <= 0)
      return await clarify(
        "Your cart has reached the limit. What total budget should I use?",
        "Budget kitna rakhein?",
      );
    const hot =
      /spicy|teekha|teekhi|तीखा/.test(q) ||
      parsed?.spice === "hot" ||
      (pick && s.spicy);
    s.spicy = !!hot;
    const mild =
      /less spicy|kam spicy|kam teekha|mild|not spicy/.test(q) ||
      parsed?.spice === "mild";
    const terms =
      q
        .replace(/biryanis/g, "biryani")
        .match(
          /\b(paneer|biryani|dosa|idli|thali|fried rice|rice|pizza|burger|chicken|prawn|egg fried rice|noodles|dessert|chinese|chaat|salad|dal|paratha|soup|seafood|vada|south indian|north indian|rasmalai|chocolate|brownie|khichdi|roll|pulao|manchurian|samosa|gulab jamun)\b/g,
        ) || [];
    const named = q.match(/\bfrom (.+? \d+)\b/)?.[1];
    let keyword = named || terms.join(" ") || parsed?.food || "";
    if (replace)
      keyword =
        q
          .split(/\b(?:for|with)\b/)[1]
          ?.trim()
          .replace(/something less spicy/, "") || "";
    const f: any = {
      budget: cap ?? (quantity > 1 ? Math.max(p.budget, 2000) : p.budget),
      max_eta: s.eta,
      allergens: s.allergens,
      diet: s.diet,
      min_spice: hot && !mild ? 3 : undefined,
      max_spice: mild
        ? replace
          ? Math.max(0, target.spice_level - 1)
          : 2
        : undefined,
    };
    const remembered = u.memory
      ? (await orders(db, uid)).find((x) => x.status === "DELIVERED")?.summary
          .items[0]
      : null;
    if (usual && !remembered)
      return await clarify(
        "I don’t have a completed order to repeat. What would you like?",
        "Pehle kya order karein?",
      );
    const wanted = pick
      ? s.options?.[Number(pick[1]) - 1]?.id
      : usual
        ? remembered.id
        : null;
    if (pick && !wanted)
      return await clarify(
        "Which current option would you like?",
        "Kaunsa option?",
      );
    if (wanted) keyword = "";
    if (
      !keyword &&
      !wanted &&
      !replace &&
      !hot &&
      !mild &&
      !budget &&
      !eta &&
      !/meal|lunch|dinner|snack|sweet|breakfast|light|jain|veg|quick|jaldi|suggest|recommend|kuch|खाना|surprise me/.test(
        q,
      )
    )
      return await clarify(
        "What dish or cuisine should I look for?",
        "Kaunsi dish ya cuisine chahiye?",
      );
    if (/(?:quick|jaldi)/.test(q) && !s.eta) f.max_eta = 35;
    if (replace && mild && target.spice_level === 0)
      return await finish(
        "This item is already at the lowest spice level. Would you like a different dish?",
      );
    const result = await call("search_restaurants", {
      ...f,
      query: keyword || undefined,
    });
    let choices = result.restaurants
      .flatMap((r: any) =>
        r.dishes.map((d: any) => ({ ...d, restaurant: r.name })),
      )
      .filter(
        (d: any) =>
          (!wanted || d.id === wanted) &&
          (!replace ||
            (target.id !== d.id && target.restaurant_id === d.restaurant_id)) &&
          (!current.restaurant || d.restaurant_id === current.restaurant.id),
      );
    const score = (d: any) =>
      d.rating * 5 -
      d.eta_minutes * (/quick|jaldi/.test(q) ? 1 : 0.15) -
      d.price * 0.008 +
      (hot ? d.spice_level : 0) +
      (remembered?.id === d.id ? 2 : 0);
    choices.sort((a: any, b: any) => score(b) - score(a));
    if (!choices.length) {
      if (keyword && !named && !replace && !wanted && !current.restaurant) {
        const alternatives = await call("search_restaurants", f);
        const similar = alternatives.restaurants
          .flatMap((r: any) =>
            r.dishes.map((d: any) => ({ ...d, restaurant: r.name })),
          )
          .filter((d: any) =>
            terms.some((term) => d.name.toLowerCase().includes(term)),
          );
        if (similar.length) {
          s.options = similar
            .sort((a: any, b: any) => score(b) - score(a))
            .slice(0, 3);
          return await finish(
            "No exact match for " +
              keyword +
              " in " +
              p.city +
              ". Would one of these alternatives work?",
            { options: s.options, alternative: true },
          );
        }
      }

      const msg = current.restaurant
        ? "No match at your cart’s restaurant. Would you like to clear the cart and search again?"
        : "No compatible match for " +
          (keyword || "those limits") +
          " in " +
          p.city +
          ". Would you like another option?";
      return await finish(msg, { refusal: true });
    }
    const candidate = choices[0];
    if (
      !pick &&
      !usual &&
      !replace &&
      !/\b(order|add|get|buy|bring|chahiye|mangao|kar do|choose|pick)\b/.test(q)
    ) {
      s.options = choices.slice(0, 3);
      return await finish(
        (quantity > 1
          ? (hi ? "Har dish ki quantity " : "Quantity per choice: ") +
            quantity +
            ". "
          : "") +
          (hi
            ? "Yeh options mile. Kaunsa chahiye?"
            : "These fit your preferences. Which would you like?"),
        { options: s.options },
      );
    }
    const m = await call("get_menu", {
      restaurant_id: candidate.restaurant_id,
      ...f,
    });
    if (!m.dishes.some((x: any) => x.id === candidate.id))
      return await finish("This dish is no longer available.");
    await call("add_to_cart", {
      dish_id: candidate.id,
      quantity,
      action: replace ? "replace" : "add",
      replace_dish_id: replace ? target.id : undefined,
      max_total: s.budget,
      max_eta: s.eta,
    });
    delete s.options;
    return await preview();
  } catch (e) {
    delete s.pending;
    if (e instanceof Fault) return await finish(e.message, { refusal: true });
    throw e;
  } finally {
    await client.close();
  }
}
