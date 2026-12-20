import { checkSigned, type Entry, type LaneOrderIn, type Member, type Offer, type Roster, type Signed, type SignedEntry, type TripIn } from "@kiranaq/shared/lane";
import type { z } from "zod";

export type LaneOrderStatus = "waiting" | "planned" | "picking" | "on_the_way" | "delivered" | "cancelled";
export interface LaneOrder extends LaneOrderIn { status: LaneOrderStatus; tripId: string | null; deliveredAt: number | null; proofSha256?: string }
export interface LaneTrip extends z.infer<typeof TripIn> { planId: string; plannedAt: number; offers: Signed<Offer>[]; status: "assigned" | "started" | "completed" | "void"; startedAt: number | null; packed: string[]; picked: string[]; delivered: string[]; pickedAt: Record<string, number>; voidReason: string | null }
export interface Iou { orderId: string; tripId: string; from: string; to: string; productId: string; qtyMilli: number; pricePaise: number; at: number }

/** Checks every signature in an entry. Slow, so each phone does it once per entry. */
export function authentic(roster: Roster, e: SignedEntry): boolean {
  const who = roster.members.find((m) => m.deviceId === e.by); if (!who || !checkSigned(roster.laneId, e, who.publicKey)) return false;
  return e.body.type !== "plan" || e.body.offers.every((o) => { const m = roster.members.find((x) => x.deviceId === o.by); return m?.kind === "shop" && m.id === o.body.shopId && checkSigned(roster.laneId, o, m.publicKey); });
}

/**
 * The lane as the log describes it. Every phone and the server run this same function over the same entries, so they agree.
 * An entry that breaks a rule is skipped, never half applied. `apply` returns the reason, or null when it took effect.
 */
export class LaneState {
  orders = new Map<string, LaneOrder>(); trips = new Map<string, LaneTrip>(); private seen = new Set<string>();
  constructor(readonly members: Member[]) {}
  has = (entryId: string) => this.seen.has(entryId);
  clone() { const c = new LaneState(this.members); c.orders = structuredCloneMap(this.orders); c.trips = structuredCloneMap(this.trips); c.seen = new Set(this.seen); return c; }
  /** A trip can be planned again until it leaves or a shop has packed for it. */
  movable = (t: LaneTrip) => t.status === "assigned" && !t.packed.length;
  private free(t: LaneTrip, why: string) { t.status = "void"; t.voidReason = why; for (const id of t.orderIds) { const o = this.orders.get(id)!; if (o.tripId === t.id) { o.status = "waiting"; o.tripId = null; } } }

  apply(e: SignedEntry): string | null {
    const b = e.body, who = this.members.find((m) => m.deviceId === e.by);
    if (this.seen.has(b.id)) return "repeat";
    const why = who ? this.run(b, who) : "unknown device"; this.seen.add(b.id); return why;
  }
  /** Would this entry take effect now? Changes nothing. */
  refusal(e: SignedEntry): string | null { if (this.seen.has(e.body.id)) return "repeat"; const who = this.members.find((m) => m.deviceId === e.by); return who ? this.clone().run(e.body, who) : "unknown device"; }

  private run(b: Entry, who: Member): string | null {
    if (b.type === "noop") return null;
    if (b.type === "order.placed") { if (who.kind !== "shop" || who.id !== b.order.originShopId) return "Only the shop that took an order can add it."; if (this.orders.has(b.order.id)) return "repeat"; this.orders.set(b.order.id, { ...b.order, status: "waiting", tripId: null, deliveredAt: null }); return null; }
    if (b.type === "order.cancelled") {
      const o = this.orders.get(b.orderId); if (!o || who.id !== o.originShopId) return "Only the shop that took an order can cancel it.";
      const t = o.tripId ? this.trips.get(o.tripId) : null; if (o.status === "cancelled") return "repeat"; if (o.status !== "waiting" && !(t && this.movable(t))) return "It is already being packed or on its way.";
      if (t) this.free(t, "An order was cancelled."); o.status = "cancelled"; return null;
    }
    if (b.type === "plan") return who.kind === "shop" ? this.plan(b) : "Only a shop's phone can plan.";
    const t = this.trips.get(b.tripId); if (!t) return "That trip is not known yet."; if (t.status === "void") return "The lane planned again and this trip no longer exists.";
    const supplies = t.uses.some((u) => u.shopId === who.id), rides = who.kind === "rider" && who.id === t.riderId;
    if (b.type === "trip.packed") { if (!supplies) return "That shop is not on this trip."; if (!t.packed.includes(who.id)) t.packed.push(who.id); return null; }
    if (b.type === "trip.failed") { if (!supplies) return "That shop is not on this trip."; if (t.status !== "assigned") return "The rider has already set off."; this.free(t, b.reason); return null; }
    if (!rides) return "Only the rider on this trip can do that.";
    if (b.type === "trip.started") { if (t.status !== "assigned") return "repeat"; if ([...this.trips.values()].some((x) => x.riderId === t.riderId && x.status === "started")) return "Finish the current trip first."; t.status = "started"; t.startedAt = b.at; for (const id of t.orderIds) this.orders.get(id)!.status = "picking"; return null; }
    if (t.status !== "started") return t.status === "completed" ? "repeat" : "Start the trip first.";
    if (b.type === "trip.picked") {
      if (!t.uses.some((u) => u.shopId === b.shopId)) return "That shop is not on this trip."; if (t.picked.includes(b.shopId)) return "repeat";
      t.picked.push(b.shopId); t.pickedAt[b.shopId] = b.at; if (t.stops.every((s) => s.kind === "drop" || t.picked.includes(s.shopId!))) for (const id of t.orderIds) this.orders.get(id)!.status = "on_the_way"; return null;
    }
    const o = this.orders.get(b.orderId); if (!o || o.tripId !== t.id) return "That order is not on this trip."; if (o.status === "delivered") return "repeat"; if (o.status !== "on_the_way") return "Collect everything first.";
    o.status = "delivered"; o.deliveredAt = b.at; o.proofSha256 = b.proofSha256; t.delivered.push(o.id); if (t.delivered.length === t.orderIds.length) t.status = "completed"; return null;
  }

  /** A plan counts only if nothing it relied on has changed, every line is covered, and each shop signed for what is taken from it. */
  private plan(b: Extract<Entry, { type: "plan" }>): string | null {
    const old = b.replaces.map((id) => this.trips.get(id)); if (old.some((t) => !t || !this.movable(t))) return "stale";
    const freed = new Set(old.flatMap((t) => t!.orderIds)), planned = new Set<string>(), left = new Map<string, number>(), riders = new Set<string>();
    for (const o of b.offers) if (o.body.qid === b.qid) for (const i of o.body.items) left.set(`${o.body.shopId}|${i.productId}`, i.qtyMilli);
    for (const t of b.trips) {
      if (this.trips.has(t.id) || riders.has(t.riderId) || !this.members.some((m) => m.kind === "rider" && m.id === t.riderId)) return "stale"; riders.add(t.riderId);
      for (const id of t.orderIds) {
        const o = this.orders.get(id); if (!o || planned.has(id) || !(o.status === "waiting" || (o.status === "planned" && freed.has(id)))) return "stale"; planned.add(id);
        const need = new Map<string, number>(); for (const i of o.items) need.set(i.productId, (need.get(i.productId) ?? 0) + i.qtyMilli);
        for (const u of t.uses.filter((x) => x.orderId === id)) need.set(u.productId, (need.get(u.productId) ?? 0) - u.qtyMilli);
        if ([...need.values()].some((v) => v !== 0)) return "A line is not covered.";
      }
      for (const u of t.uses) { const k = `${u.shopId}|${u.productId}`, n = (left.get(k) ?? 0) - u.qtyMilli; if (n < 0 || !t.orderIds.includes(u.orderId)) return "A shop did not offer that much."; left.set(k, n); }
      const pickups = new Set(t.stops.filter((s) => s.kind === "pickup").map((s) => s.shopId)); if (t.uses.some((u) => !pickups.has(u.shopId)) || t.orderIds.some((id) => !t.stops.some((s) => s.orderId === id))) return "The route misses a stop.";
    }
    for (const t of old) this.free(t!, "The lane planned again.");
    for (const t of b.trips) {
      this.trips.set(t.id, { ...t, planId: b.id, plannedAt: b.at, offers: b.offers.filter((o) => t.uses.some((u) => u.shopId === o.body.shopId)), status: "assigned", startedAt: null, packed: [], picked: [], delivered: [], pickedAt: {}, voidReason: null });
      for (const id of t.orderIds) { const o = this.orders.get(id)!; o.status = "planned"; o.tripId = t.id; }
    }
    return null;
  }

  /** What a shop has promised (still on its shelf) or handed over, by product. Trips in `skip` are left out. */
  taken(shopId: string, skip: Set<string>): { promised: Map<string, number>; gone: Map<string, number> } {
    const promised = new Map<string, number>(), gone = new Map<string, number>();
    for (const t of this.trips.values()) if (t.status !== "void" && !skip.has(t.id)) for (const u of t.uses) if (u.shopId === shopId) { const m = t.picked.includes(shopId) ? gone : promised; m.set(u.productId, (m.get(u.productId) ?? 0) + u.qtyMilli); }
    return { promised, gone };
  }
  /** What one shop owes another, from goods a rider has collected. The server turns these into signed ledger entries later. */
  ious(): Iou[] { return [...this.trips.values()].flatMap((t) => t.uses.flatMap((u) => { const from = this.orders.get(u.orderId)!.originShopId; return t.picked.includes(u.shopId) && from !== u.shopId ? [{ orderId: u.orderId, tripId: t.id, from, to: u.shopId, productId: u.productId, qtyMilli: u.qtyMilli, pricePaise: u.pricePaise, at: t.pickedAt[u.shopId]! }] : []; })); }
}
const structuredCloneMap = <T extends object>(m: Map<string, T>) => new Map([...m].map(([k, v]) => [k, JSON.parse(JSON.stringify(v)) as T]));
