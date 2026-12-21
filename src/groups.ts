import { tx, ensure, user, byDish, byRest, id, type DB } from "./store.ts";
import { saveCart, validate } from "./commerce.ts";
import { z } from "zod";
const input = z.object({
  action: z.enum(["create", "join", "view", "edit", "lock", "remove"]),
  gid: z.string().optional(),
  restaurant_id: z.string().optional(),
  label: z.string().trim().min(1).max(40).default("Guest"),
  dish_id: z.string().optional(),
  quantity: z.number().int().min(0).max(25).optional(),
  member: z.string().optional(),
});
export async function group(uid: string, body: unknown) {
  const a = input.parse(body);
  return tx(async (t) => {
    const gid = a.action === "create" ? id() : a.gid;
    ensure(gid, "INVALID_INVITE");
    if (a.action === "create") {
      const r = byRest.get(a.restaurant_id || "");
      ensure(
        r?.is_open && r.city === (await user(t, uid)).profile.city,
        "RESTAURANT_UNAVAILABLE",
      );
      await t.query("INSERT INTO groups(id,owner_id,rid) VALUES($1,$2,$3)", [
        gid,
        uid,
        r.id,
      ]);
    }
    const g = (
      await t.query(
        "SELECT * FROM groups WHERE id=$1 AND expires>now() FOR UPDATE",
        [gid],
      )
    ).rows[0];
    ensure(g, "INVALID_INVITE");
    const rest = byRest.get(g.rid)!;
    const host = g.owner_id === uid;
    if (a.action !== "view") ensure(!g.locked, "GROUP_LOCKED");
    if (a.action === "join" || a.action === "create") {
      ensure(rest.city === (await user(t, uid)).profile.city, "OUTSIDE_CITY");
      await t.query(
        "INSERT INTO members(gid,uid,label) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [gid, uid, a.label],
      );
    }
    const me = (
      await t.query("SELECT * FROM members WHERE gid=$1 AND uid=$2", [gid, uid])
    ).rows[0];
    ensure(me, "JOIN_FIRST");
    if (a.action === "edit") {
      const d = byDish.get(a.dish_id || "");
      ensure(d && a.quantity != null, "DISH_NOT_FOUND");
      const lines = me.items.filter((x: any) => x.dish_id !== d.id);
      if (a.quantity) {
        validate(rest, d, (await user(t, uid)).profile);
        lines.push({ dish_id: d.id, quantity: a.quantity });
      }
      await t.query("UPDATE members SET items=$1 WHERE gid=$2 AND uid=$3", [
        JSON.stringify(lines),
        gid,
        uid,
      ]);
    }
    if (a.action === "remove") {
      ensure(host && a.member !== uid, "HOST_ONLY");
      await t.query("DELETE FROM members WHERE gid=$1 AND uid=$2", [
        gid,
        a.member,
      ]);
    }
    const members = (
      await t.query("SELECT * FROM members WHERE gid=$1 ORDER BY uid", [gid])
    ).rows;
    if (a.action === "lock") {
      ensure(host, "HOST_ONLY");
      const u = await user(t, uid, true);
      ensure(!u.cart.length, "CLEAR_CART_FIRST");
      const lines = [];
      for (const m of members) {
        const p = (await user(t, m.uid, true)).profile;
        for (const l of m.items) {
          validate(rest, byDish.get(l.dish_id), p);
          lines.push({ ...l, member: m.label, participant: m.uid });
        }
      }
      ensure(lines.length, "CART_EMPTY");
      await saveCart(t, u, lines);
      await t.query("UPDATE groups SET locked=true WHERE id=$1", [gid]);
      g.locked = true;
    }
    return {
      gid,
      restaurant: rest,
      host,
      locked: g.locked,
      members: members.map((m) => ({
        label: m.label,
        member: host ? m.uid : undefined,
        me: m.uid === uid,
        owner: m.uid === g.owner_id,
        items: m.items.map((l: any) => ({
          ...byDish.get(l.dish_id),
          quantity: l.quantity,
        })),
      })),
    };
  });
}
