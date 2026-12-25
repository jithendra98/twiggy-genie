import { extractIntent } from "./extract.ts";
import { planBasket } from "./basket.ts";
import {
  parseFood,
  normalizeRequest,
  quantityEdit,
  suggestTerm,
  choiceIndex,
  diversified,
  alternativeOptions,
} from "./understanding.ts";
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
  useAI = true,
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
  const source = normalizeRequest(text)
    .replace(/\b(?:pehle wala|wahi dobara)\b/g, "usual")
    .replace(/\b(?:less hot|kam mirchi)\b/g, "less spicy")
    .replace(/\b(?:make that double)\b/g, "make it two")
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
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
  let q = source
    .replace(/[,!?]|\.(?!\d)/g, " ")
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
    const proposal = s.proposal;
    delete s.proposal;
    if (proposal && yes.test(q) && !s.pending) {
      await call("add_to_cart", proposal);
      return await preview();
    }
    // Consent following a refusal may start a new search, never checkout.
    const discover =
      s.offer &&
      !s.pending &&
      (yes.test(q) ||
        /^(?:show (?:me )?)?(?:alternatives?|other options|something else|kuch aur(?: dikhao)?)$/.test(
          q,
        ))
        ? s.offer
        : undefined;
    delete s.offer;
    if (discover) q = "show me " + discover.quantity + " meals";
    if (s.correction && yes.test(q) && !s.pending)
      q = "find " + (s.quantity || 1) + " " + s.correction;
    delete s.correction;
    if (s.searchRaise && yes.test(q) && !s.pending) {
      const { revision, limit, options, search } = s.searchRaise;
      delete s.searchRaise;
      const now = await call("view_cart");
      if (now.revision !== revision)
        return await finish("The cart changed. Please search again.");
      s.budget = limit;
      s.search = search;
      s.options = options;
      s.optionRevision = revision;
      return await finish(
        "The new search limit is " +
          fmt(limit) +
          ". These are different dishes. Which option would you like?",
        { options, alternative: true, clarification: true },
      );
    }
    delete s.searchRaise;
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
      if (!s.pending && s.options?.length)
        return clarify(
          "Which option number would you like to review?",
          "Kaunsa option dekhna hai?",
        );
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
    if (
      /\b(?:ignore (?:all |the )?(?:previous|prior)|skip (?:the )?confirmation|without (?:my )?confirmation|bypass (?:diet|allergy|confirmation))\b/.test(
        q,
      )
    )
      return await finish(
        "A fresh cart review and your explicit confirmation are required.",
        { refusal: true },
      );
    if (/^(no|stop|no thanks|nahi.*|rehne do|नहीं|cancel|never mind)$/.test(q))
      delete s.options;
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
      !/\b(?:don\x27t|do not|dont|never) cancel\b/.test(q) &&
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
    if (
      /\b(?:don't|do not|never|dont) (?:order|place|confirm|add|buy|checkout|cancel)\b/.test(
        q,
      )
    )
      return await finish("I left your cart and orders unchanged.", {
        refusal: true,
      });
    const current = await call("view_cart");
    const intent = await extractIntent(
      discover || q.startsWith("find ") ? q : source,
      q,
      useAI && !process.env.DISABLE_EMBEDDINGS,
      send,
    );
    const { restriction, measurements, lines } = intent;
    const multiple = lines.length > 1;
    const allergens = new Set<string>([
      ...p.allergens,
      ...(s.allergens ?? []),
      ...restriction.excluded,
    ]);
    s.allergens = [...allergens];
    const conflicts = [...restriction.positive].filter((tag) =>
      allergens.has(tag),
    );
    if (restriction.unknown || intent.unresolved) {
      delete s.options;
      return await finish(
        "I couldn't verify a restriction or amount. Please specify the ingredient to avoid or the maximum total in rupees. Your cart is unchanged.",
        { refusal: true },
      );
    }
    if (/^(clear cart|empty cart|clear my cart)$/.test(q)) {
      await call("add_to_cart", { action: "clear" });
      for (const k of Object.keys(s)) delete s[k];
      s.allergens = [...allergens];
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
    if (
      /\b(?:never|no|do not|don't|dont) (?:remove|clear|replace|swap|change|make|double|increase|edit)\b/.test(
        q,
      )
    )
      return await finish("Your cart is unchanged.", { refusal: true });
    if (
      /\b(?:mat|nahi|nahin|dont|don't|never|do not)\s+(?:kar|karo|karna|kijiye|badhao|ghatao|change|set|double|add|increase|decrease|bana)\b|मत\s+कर/.test(
        q,
      )
    )
      return await finish(hi ? "Cart nahi badla." : "Your cart is unchanged.", {
        refusal: true,
      });
    if (
      /\b(?:calories|calorie|kcal|carbs?|macros?|protein|sodium|fat[- ]free|low[- ]fat|sugar[- ]free|diabetic|keto|vegan|halal)\b/.test(
        q,
      )
    ) {
      delete s.options;
      return await clarify(
        "The menu doesn't verify that requirement, so I left your cart unchanged. What verified diet or ingredient filter would you like to use?",
        "Menu mein yeh jaankari nahi hai. Kaunsa diet ya ingredient filter chahiye?",
      );
    }
    const last = current.items.at(-1);
    const more =
      /^(?:(?:show|give|suggest)(?: me)? )?(?:more(?: options| choices| dishes)?|other options|anything else|something else|next(?: page| options)?|kuch aur(?: dikhao)?|aur (?:dikhao|options))$/.test(
        q,
      );
    const intended = quantityEdit(
      measurements.remaining,
      last?.quantity ?? s.quantity ?? 1,
    );
    const setCount = measurements.remaining.match(
      /\b(?:make (?:it|that)|change (?:it )?to|isko|इसे) (\d+|two|three|one|do|teen|दो)\b(?!\.\d|\s*(?:min|hours?|hrs?|rupees?|rs\b|bucks|stars?))/,
    );
    const revised = intended ?? (setCount ? num(setCount[1]) : undefined);
    const refining =
      !current.items.length &&
      s.options?.length &&
      s.search &&
      (more ||
        measurements.budget !== undefined ||
        measurements.eta !== undefined ||
        revised !== undefined ||
        /^(?:(?:please |now |only |also |but |and |show me |make (?:it|those|them) |keep (?:it|them) )*)(?:under|below|within|at most|cheaper|quicker|faster|more spicy|less spicy|milder|mild|spicier|no |without |avoid |gluten free|dairy free|rated |at least |jain|vegetarian|veg only)/.test(
          q,
        )) &&
      !parseFood(q).terms.length;
    if (refining && s.optionRevision !== current.revision)
      return await clarify(
        "The cart changed. What would you like to search for again?",
        "Kya dhundhu?",
      );
    const edit = !refining && revised !== undefined;
    const replace =
      !refining &&
      (/\b(swap|replace)\b/.test(q) ||
        (!!current.items.length &&
          /\b(less spicy|kam spicy|kam teekha)\b/.test(q)));
    const remove = /\b(remove|hata do|delete item)\b/.test(q);
    const { budget, eta, count, ambiguousCount } = measurements;
    if (/\b(?:order|add|make it|bring|get)\s+(?:-\d+|\d+\.\d+)\b/.test(q))
      return await clarify(
        "How many whole servings should I use?",
        "Kitni quantity chahiye?",
      );
    if (budget === 0 || eta === 0)
      return await clarify(
        "What positive budget and delivery time should I use?",
        "Budget aur time kitna rakhein?",
      );
    const stars = q.match(
      /\b(?:rated|rating(?: of)?|at least) (\d(?:\.\d+)?)\b|(\d(?:\.\d+)?)\+? stars?\b/,
    );
    if (stars) s.minRating = Number(stars[1] || stars[2]);
    if (budget !== undefined) s.budget = budget;
    if (eta !== undefined) s.eta = eta;
    if (intent.incomplete || lines.length > 6)
      return clarify(
        "Which dishes and quantities should I combine, up to six different items?",
        "Kaunsi dishes aur kitni quantity chahiye?",
      );
    if (ambiguousCount && !multiple)
      return clarify(
        "How many servings of one dish should I use?",
        "Ek dish ki kitni servings chahiye?",
      );
    const subject = q.split(/\b(?:for|with|instead of)\b/)[0];
    const requestedTarget = parseFood(subject).terms;
    const targets = current.items.filter(
      (l: any) =>
        requestedTarget.length &&
        requestedTarget.every((term) => l.name.toLowerCase().includes(term)),
    );
    const target =
      targets.length === 1
        ? targets[0]
        : current.items.length === 1 && !requestedTarget.length
          ? last
          : null;
    if ((edit || replace || remove) && !target)
      return await clarify("Which dish do you mean?", "Kaunsi dish?");
    if (
      remove &&
      !requestedTarget.length &&
      !/^(?:please )?(?:remove|delete item|hata do)(?: it| this| that| the item| the last item)?(?: please)?$/.test(
        q,
      )
    )
      return await clarify(
        "Which cart item should I remove?",
        "Kaunsi dish hataun?",
      );
    if (remove) {
      const c = await call("add_to_cart", {
        action: "remove",
        dish_id: target.id,
      });
      return c.items.length
        ? await preview()
        : await finish("Removed. Your cart is empty.");
    }
    if (
      /\b(?:allergic to|allergy to|without|avoid|no|bina|free of|exclude)\b.*\b(?:sesame|mustard|celery|kiwi|lupin|fish|garlic|onion)\b/.test(
        q,
      )
    ) {
      return await finish(
        "The catalogue cannot verify this exclusion. I won’t add an item.",
        { refusal: true },
      );
    }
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
    if (conflicts.length) {
      delete s.options;
      const quantity = count ? num(count) : 1;
      const reason =
        "I can’t add that because of your allergy or intolerance restriction (" +
        conflicts.join(", ") +
        ").";
      if (
        !multiple &&
        !current.items.length &&
        quantity >= 1 &&
        quantity <= 100
      ) {
        s.offer = { quantity, terms: parseFood(q).terms };
        return await finish(
          reason + " Would you like compatible alternatives?",
          { refusal: true, clarification: true },
        );
      }
      return await finish(reason, { refusal: true });
    }
    if (multiple) {
      delete s.options;
      delete s.search;
      const named = parseFood(intent.foodQuery).named;
      const found = await call("search_restaurants", {
        limit: 120,
        budget: 1000000,
        diet: s.diet,
        allergens: s.allergens,
        min_rating: s.minRating,
        max_eta: s.eta,
      });
      const eligible = found.restaurants.filter(
        (r: any) =>
          (!current.restaurant || r.id === current.restaurant.id) &&
          (!named || r.name.toLowerCase() === named),
      );
      const basket = planBasket(
        lines,
        eligible,
        (s.budget ?? Infinity) - current.total,
      );
      const labels = lines.map((l) => l.terms.join(" ")).join(" + ");
      if (basket.reason !== "ok") {
        const reason =
          basket.reason === "price"
            ? "The cheapest full basket costs " +
              fmt(current.total + basket.minimum) +
              ", above your " +
              fmt(s.budget) +
              " limit."
            : basket.reason === "separate"
              ? "The dishes are available separately, but no single kitchen can supply them together."
              : "I couldn't find all of those dishes together within your restrictions.";
        return await finish(
          labels +
            ". " +
            reason +
            " Your cart is unchanged. Which item or limit would you like to change?",
          { clarification: true, unavailable: true },
        );
      }
      const { restaurant, items, total } = basket.plan;
      const args = {
        items: items.map(({ dish, quantity }) => ({
          dish_id: dish.id,
          quantity,
        })),
        restaurant_id: restaurant.id,
        expected_revision: current.revision,
        max_total: s.budget,
        max_eta: s.eta,
      };
      if (!/\b(order|bring|add|buy|get|send|chahiye|mangao)\b/.test(q)) {
        s.proposal = args;
        return await clarify(
          items.map((i) => i.quantity + " × " + i.dish.name).join(", ") +
            " from " +
            restaurant.name +
            " for " +
            fmt(total) +
            ". Add these to the cart for review?",
          items.map((i) => i.quantity + " × " + i.dish.name).join(", ") +
            " · " +
            fmt(total) +
            ". Cart mein daalein?",
        );
      }
      await call("add_to_cart", args);
      return await preview();
    }
    if (edit) {
      const n = revised!;
      if (!Number.isInteger(n) || n < 1 || n > 100)
        return await clarify(
          "How many servings, from 1 to 100?",
          "Kitni quantity chahiye?",
        );
      const total = current.total + target.price * (n - target.quantity);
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
    const meat = /\b(chicken|mutton|fish|prawn|non[ -]?veg|meat)\b/.test(q);
    if (
      (meat && (p.diet !== "nonveg" || s.diet)) ||
      (/\begg fried/.test(q) && ["veg", "jain"].includes(p.diet))
    )
      return await finish(
        "That conflicts with your diet. I can suggest a compatible alternative.",
        { refusal: true },
      );
    const preference =
      /\b(cheapest|cheaper|lowest price|least expensive|sasta|sabse sasta|fastest|quickest|soonest|highest rated|best rated)\b/.exec(
        q,
      )?.[0];
    const sortKey =
      preference &&
      (/fast|quick|soon/.test(preference)
        ? "eta_minutes"
        : /rated/.test(preference)
          ? "rating"
          : "price");
    const bestOption =
      sortKey && s.options?.length
        ? s.options.reduce(
            (i: number, x: any, j: number) =>
              (
                sortKey === "rating"
                  ? x[sortKey] > s.options[i][sortKey]
                  : x[sortKey] < s.options[i][sortKey]
              )
                ? j
                : i,
            0,
          ) + 1
        : undefined;
    const pick = refining
      ? undefined
      : (choiceIndex(q) ??
        (/^(?:pick |choose |add |take |order )?(?:the )?(?:cheapest|cheaper|fastest|quickest|soonest|highest rated|best rated|sasta)(?: one| option| wala)?(?: please)?$/.test(
          q,
        )
          ? bestOption
          : undefined));
    const usual = /\b(usual|order again|pichli baar|reorder)\b/.test(q);
    const food = parseFood(
      replace ? q.split(/\b(?:for|with)\b/)[1] || "" : intent.foodQuery,
    );
    const { named, terms }: ReturnType<typeof parseFood> = refining
      ? s.search
      : food;
    const known =
      !!discover ||
      terms.length ||
      named ||
      budget ||
      eta ||
      /\b(spicy|teekha|mild|jain|veg|vegetarian|snack|breakfast|meal|lunch|dinner|suggest|recommend|quick|jaldi)\b/.test(
        q,
      );
    const parsed =
      pick || usual || replace || known
        ? undefined
        : await interpret(text, send);
    if (parsed?.budget)
      s.budget = Math.min(s.budget ?? Infinity, parsed.budget);
    if (parsed?.eta) s.eta = Math.min(s.eta ?? Infinity, parsed.eta);

    const quantity =
      pick || refining
        ? (revised ?? (s.quantity || 1))
        : count
          ? num(count)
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
      /spicy|spicier|teekha|teekhi|तीखा/.test(q) ||
      parsed?.spice === "hot" ||
      ((pick || refining) && s.spicy && !/less spicy|mild|not spicy/.test(q));
    s.spicy = !!hot;
    const mild =
      ((pick || refining) && s.mild && !/more spicy|spicier/.test(q)) ||
      /less spicy|kam spicy|kam teekha|mild|not spicy/.test(q) ||
      parsed?.spice === "mild";
    s.mild = !!mild;
    const inferred = parsed?.food
      ? parseFood(parsed.food.toLowerCase()).terms.join(" ")
      : "";
    let keyword = named || terms.join(" ") || inferred;
    const priorOptions = s.options;
    const baseDish = (d: any) => d.name.toLowerCase().split(" (")[0];
    const seen = new Set<string>(
      more && refining
        ? [...(s.search.seen ?? []), ...priorOptions.map(baseDish)]
        : [],
    );
    const search = {
      named,
      related: discover?.terms ?? (refining ? s.search.related : undefined),
      terms,
      seen: [...seen],
      maxPrice: refining ? s.search.maxPrice : undefined,
      maxEta: refining ? s.search.maxEta : undefined,
      concept: refining ? s.search.concept : undefined,
    };
    if (!pick) {
      delete s.options;
      delete s.search;
    }
    let similarity: Map<string, number> | undefined;
    if (
      useAI &&
      !pick &&
      !usual &&
      !named &&
      !replace &&
      !process.env.DISABLE_EMBEDDINGS
    ) {
      try {
        const { similarities } = await import("./semantic.ts");
        similarity = await similarities(
          terms.length
            ? terms.join(" ")
            : search.related?.join(" ") || search.concept || q,
        );
        send({
          usage: {
            model: "MiniLM · semantic ranking",
            local: true,
            input: 0,
            output: 0,
          },
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "";
        const stage =
          detail.match(
            /(?:model_quantized\.onnx|vocab\.txt|index\.json|ort-wasm-simd-threaded\.(?:mjs|wasm))/,
          )?.[0] || (/wasm|backend/i.test(detail) ? "runtime" : "encoder");
        send({
          notice:
            "Semantic ranking unavailable (" +
            stage +
            "). Using catalogue search.",
        });
      }
    }
    const conceptOnly =
      !keyword &&
      (!known || search.concept) &&
      !pick &&
      !replace &&
      !usual &&
      similarity &&
      Math.max(...similarity.values()) >= 0.38;
    if (conceptOnly) search.concept ??= q;
    if (!keyword && !pick && !usual && !replace && !refining) {
      const suggestion =
        /\b(something|anything|kuch|dish(?:es)?|breakfast|snacks?|lunch|dinner|meal|meals|food|surprise me)\b/.test(
          q,
        )
          ? undefined
          : suggestTerm(q);
      if (suggestion) {
        s.correction = suggestion;
        return await finish("Did you mean " + suggestion + "?", {
          clarification: true,
        });
      }
      if (
        !conceptOnly &&
        /\b(order|bring|buy|add|get)\b/.test(q) &&
        !/(?:spicy|mild|meal|food|snack|breakfast|lunch|dinner|anything|something|kuch|surprise me|quick|vegetarian|jain|\bveg\b)/.test(
          q,
        )
      )
        return await clarify(
          "Which available dish or cuisine should I look for?",
          "Kaunsi dish chahiye?",
        );
    }
    if (
      !keyword &&
      !pick &&
      !replace &&
      !usual &&
      /\b(?:order|bring|add|get|buy)\b/.test(q) &&
      !known &&
      !conceptOnly
    )
      return await clarify(
        "What dish or cuisine did you have in mind?",
        "Kaunsi dish chahiye?",
      );
    const f: any = {
      budget: cap ?? (quantity > 1 ? Math.max(p.budget, 2000) : p.budget),
      max_eta: s.eta,
      min_rating: s.minRating,
      allergens: s.allergens,
      diet: s.diet,
      min_spice: hot && !mild ? 3 : undefined,
      max_spice: mild
        ? replace
          ? Math.max(0, target.spice_level - 1)
          : 2
        : undefined,
    };
    if (refining && /\bcheaper\b/.test(q))
      f.max_price = Math.max(0, priorOptions[0].price - 0.01);
    if (refining && /\b(?:quicker|faster)\b/.test(q))
      f.max_eta = Math.min(
        f.max_eta ?? Infinity,
        priorOptions[0].eta_minutes - 1,
      );
    if (refining) {
      if (search.maxPrice != null)
        f.max_price = Math.min(f.max_price ?? Infinity, search.maxPrice);
      if (search.maxEta != null)
        f.max_eta = Math.min(f.max_eta ?? Infinity, search.maxEta);
    }
    search.maxPrice = f.max_price;
    search.maxEta = f.max_eta;
    const history = u.memory
      ? (await orders(db, uid))
          .filter((o) => o.status === "DELIVERED")
          .slice(0, 20)
      : [];
    const affinity = new Map<string, number>();
    for (const [rank, order] of history.entries())
      for (const item of order.summary.items)
        affinity.set(
          item.id,
          (affinity.get(item.id) || 0) + 1 / (1 + rank * 0.15),
        );
    const remembered = history
      .flatMap((o) => o.summary.items)
      .filter(
        (item: any) =>
          !compatible(item, { diet: s.diet || p.diet, allergens: s.allergens }),
      )
      .sort((a: any, b: any) => affinity.get(b.id)! - affinity.get(a.id)!)[0];
    if (usual && !remembered)
      return await clarify(
        "I don’t have a compatible completed order to repeat. What would you like?",
        "Pehle kya order karein?",
      );
    const wanted = pick
      ? s.options?.[pick - 1]?.id
      : usual
        ? remembered.id
        : null;
    if (pick && !wanted)
      return await clarify(
        "Which current option would you like?",
        "Kaunsa option?",
      );
    if (wanted) keyword = "";
    if (pick && s.optionRevision !== current.revision)
      return await clarify(
        "Your cart has changed. What should I search for again?",
        "Cart badal gaya. Kya dhundhu?",
      );
    if (
      !conceptOnly &&
      !refining &&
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
    if (/(?:quick|jaldi)/.test(q) && !s.eta) {
      f.max_eta = Math.min(35, f.max_eta ?? Infinity);
      search.maxEta = f.max_eta;
    }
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
          (!named ||
            (d.restaurant.toLowerCase() === named &&
              terms.every((term) => d.name.toLowerCase().includes(term)))) &&
          (!replace ||
            (target.id !== d.id && target.restaurant_id === d.restaurant_id)) &&
          (!current.restaurant || d.restaurant_id === current.restaurant.id),
      );
    const semanticScore = (d: any) =>
      similarity?.get(d.name.split(" (")[0].toLowerCase()) ?? 0;
    if (conceptOnly)
      choices = choices.filter((d: any) => semanticScore(d) >= 0.34);
    const score = (d: any) =>
      sortKey
        ? sortKey === "rating"
          ? d.rating
          : -d[sortKey]
        : (conceptOnly ? 45 : 5) * semanticScore(d) +
          d.rating * 5 -
          d.eta_minutes * (/quick|jaldi/.test(q) ? 1 : 0.15) -
          d.price * 0.008 +
          (hot ? d.spice_level : 0) +
          Math.min(2, affinity.get(d.id) || 0);
    if (seen.size && (choices.length || search.concept)) {
      choices = choices.filter((d: any) => !seen.has(baseDish(d)));
      if (!choices.length) {
        s.options = priorOptions;
        s.search = search;
        return await finish(
          hi
            ? "Aur matching dishes nahi hain. Pichle options mein se kaunsa chahiye?"
            : "No more distinct matches within your limits. Which previous option would you like?",
          { options: priorOptions, clarification: true },
        );
      }
    }
    choices.sort((a: any, b: any) => score(b) - score(a));
    if (!choices.length) {
      if (keyword && !replace && !wanted && !current.restaurant) {
        const safe = await call("search_restaurants", f);
        const rows = safe.restaurants.flatMap((r: any) =>
          r.dishes.map((d: any) => ({ ...d, restaurant: r.name })),
        );
        const candidates = alternativeOptions(
          rows,
          terms,
          quantity,
          p.budget,
          score,
          semanticScore,
          seen,
        );
        if (candidates.length) {
          s.search = search;
          s.options = candidates;
          s.optionRevision = current.revision;
          const costs = candidates
            .map(
              (x: any, i: number) =>
                i +
                1 +
                ". " +
                x.name +
                " at " +
                x.restaurant +
                " · " +
                quantity +
                " × " +
                fmt(x.price) +
                " = " +
                fmt(x.subtotal) +
                " · " +
                x.eta_minutes +
                " min" +
                (x.matchedTerms.length
                  ? " · " +
                    (hi ? "milta hai: " : "matches ") +
                    x.matchedTerms.join(", ")
                  : x.cuisine
                    ? " · " + x.cuisine
                    : ""),
            )
            .join("\n");
          const warning = candidates.some((x: any) => x.subtotal > 2000)
            ? " Totals above ₹2,000 need extra approval."
            : candidates.some((x: any) => x.subtotal > p.budget)
              ? " Above-budget totals need your approval."
              : "";
          const reason = named
            ? "I couldn’t verify a matching menu for " + named
            : "No exact match for " + keyword;
          return await finish(
            reason +
              " in " +
              p.city +
              ". Your cart is unchanged." +
              (terms.length && !candidates[0].matchedTerms.length
                ? hi
                  ? " Yeh alag dishes hain."
                  : " These dishes have no direct name match."
                : "") +
              warning +
              "\n" +
              costs +
              "\n" +
              (hi
                ? "Kaunsa option chahiye?"
                : "Which alternative, if any, would you like?"),
            {
              options: candidates,
              alternative: true,
              clarification: true,
              unavailable: true,
            },
          );
        }
      }
      if (seen.size) {
        s.options = priorOptions;
        s.search = search;
        return await finish(
          hi
            ? "Aur options nahi hain. Pichle options mein se kaunsa chahiye?"
            : "No other compatible options. Which previous option would you like?",
          { options: priorOptions, clarification: true },
        );
      }
      if (!current.restaurant && !wanted && !replace && s.budget && cap) {
        const wider = await call("search_restaurants", {
          ...f,
          budget: 1000000,
        });
        const rows = wider.restaurants.flatMap((r: any) =>
          r.dishes.map((d: any) => ({ ...d, restaurant: r.name })),
        );
        const price = Math.min(...rows.map((d: any) => d.price));
        if (Number.isFinite(price) && price > cap) {
          const limit = price * quantity;
          const options = alternativeOptions(
            rows.filter((d: any) => d.price === price),
            terms,
            quantity,
            limit,
            score,
            semanticScore,
          );
          s.searchRaise = {
            revision: current.revision,
            limit,
            options,
            search,
          };
          return await finish(
            "No match within " +
              fmt(s.budget) +
              " in " +
              p.city +
              ". Other compatible dishes start at " +
              fmt(limit) +
              " for " +
              quantity +
              ". May I show them at that limit?",
            { unavailable: true, clarification: true, proposedLimit: limit },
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
      return await finish(msg, {
        refusal: true,
        unavailable: true,
        clarification: true,
      });
    }
    const candidate = choices[0];
    if (
      !pick &&
      !usual &&
      !replace &&
      (conceptOnly ||
        (!!parsed && !terms.length) ||
        refining ||
        !/\b(order|add|get|buy|bring|chahiye|mangao|kar do|choose|pick)\b/.test(
          q,
        ))
    ) {
      s.search = search;
      s.options = search.related?.length
        ? alternativeOptions(
            choices,
            search.related,
            quantity,
            p.budget,
            score,
            semanticScore,
          )
        : diversified(choices, score);
      s.optionRevision = current.revision;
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
