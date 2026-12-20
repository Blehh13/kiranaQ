import { lineTotalPaise } from "@kiranaq/shared";
import type { Door, LaneNode, LaneOrder, LaneOrderIn, LaneTrip } from "@kiranaq/sync-engine";
import type { Data, Order, Pick, Snapshot, Trip } from "./types";

/* The lane's offline records in the same shapes the server uses, so one screen shows both. */
const iso = (ms: number) => new Date(ms).toISOString(), MIN = 60_000;
type Names = { shopName: (id: string) => string; riderName: (id: string) => string | undefined };
const total = (o: LaneOrderIn) => o.items.reduce((t, i) => t + lineTotalPaise(i.pricePaise, i.qtyMilli), 0);
const waiting = (o: LaneOrderIn): LaneOrder => ({ ...o, status: "waiting", tripId: null, deliveredAt: null });

export function tripView(t: LaneTrip, orders: LaneOrder[], doors: (Door | null)[], lane: Snapshot["lane"], n: Names, laneId: string): Trip {
  const at = (etaMin: number) => iso(t.plannedAt + etaMin * MIN);
  return {
    source: "lane", id: t.id, planId: t.planId, laneId, riderId: t.riderId, riderName: n.riderName(t.riderId) ?? "Rider", status: t.status === "void" ? "superseded" : t.status, costMin: t.costMin, createdAt: iso(t.plannedAt),
    startedAt: t.startedAt ? iso(t.startedAt) : t.status === "assigned" ? null : iso(t.plannedAt), completedAt: t.status === "completed" ? at(t.endMin) : null, orderCodes: orders.map((o) => o.code),
    stops: t.stops.map((s, i) => {
      const base = { id: s.id, seq: i + 1, kind: s.kind, shopId: s.shopId, orderId: s.orderId, etaAt: at(s.etaMin) };
      if (s.kind === "pickup") {
        const shop = lane?.shops.find((x) => x.id === s.shopId);
        return {
          ...base, title: n.shopName(s.shopId!), address: shop?.address ?? "", lat: shop?.lat ?? 0, lng: shop?.lng ?? 0, doneAt: t.picked.includes(s.shopId!) ? iso(t.pickedAt[s.shopId!] ?? t.plannedAt + s.etaMin * MIN) : null,
          lines: t.uses.filter((u) => u.shopId === s.shopId).map((u) => { const o = orders.find((x) => x.id === u.orderId)!, it = o.items.find((x) => x.productId === u.productId)!; return { name: it.name, qtyMilli: u.qtyMilli, unit: it.unit, orderCode: o.code, packed: t.packed.includes(u.shopId) }; }),
        };
      }
      const k = orders.findIndex((o) => o.id === s.orderId), o = orders[k]!, d = doors[k];
      return { ...base, title: d?.name ?? o.code, address: d?.address ?? `${n.shopName(o.originShopId)}'s phone has the address. Go within range of it.`, lat: d?.lat ?? o.lat, lng: d?.lng ?? o.lng, doneAt: o.status === "delivered" ? iso(o.deliveredAt ?? t.plannedAt + s.etaMin * MIN) : null, lines: o.items.map((i) => ({ name: i.name, qtyMilli: i.qtyMilli, unit: i.unit, orderCode: o.code, packed: true })) };
    }),
  };
}

export function orderView(o: LaneOrder, trip: LaneTrip | null, door: Door | null, short: boolean, laneId: string, n: Names): Order {
  const eta = trip ? trip.plannedAt + (trip.stops.find((s) => s.orderId === o.id)?.etaMin ?? 0) * MIN : null, open = o.status !== "delivered" && o.status !== "cancelled";
  return {
    source: "lane", id: o.id, code: o.code, laneId, status: o.status === "waiting" ? (short ? "needs_action" : "held") : o.status, channel: "counter", customerName: door?.name ?? null, originShopId: o.originShopId, originShop: n.shopName(o.originShopId),
    itemCount: o.items.length, totalPaise: total(o), priority: o.priority, promiseMin: o.promiseMin, placedAt: iso(o.placedAt), etaAt: eta ? iso(eta) : null, deliveredAt: o.deliveredAt ? iso(o.deliveredAt) : null, riderName: trip ? (n.riderName(trip.riderId) ?? null) : null,
    needsPooling: new Set(trip?.uses.filter((u) => u.orderId === o.id).map((u) => u.shopId)).size > 1, atRisk: open && (eta ?? Date.now()) > o.placedAt + o.promiseMin * MIN,
  };
}

/** Server copy plus the lane's copy. While both know a trip, the lane's is the fresher one until it is finished. */
export function merge(s: Snapshot, node: LaneNode | null): Data {
  const cloud = { source: "cloud" as const };
  const out: Data = { ...s, trips: s.trips.map((t) => ({ ...t, ...cloud })), pickLists: s.pickLists.map((p) => ({ ...p, ...cloud })), orders: s.orders.map((o) => ({ ...o, ...cloud })), laneDues: [] };
  if (!node || !s.lane) return out;
  const laneId = s.lane.id, me = node.me, put = <T extends { id: string }>(a: T[], x: T) => { const i = a.findIndex((y) => y.id === x.id); if (i < 0) a.unshift(x); else a[i] = x; };
  if (me.kind === "rider") for (const r of node.riderTrips()) { const v = tripView(r.trip, r.orders, r.doors, s.lane, node, laneId); if (!node.isImported(v.id) || v.status === "assigned" || v.status === "started") put(out.trips, v); }
  if (me.kind === "shop") {
    for (const o of node.state.orders.values()) if (o.originShopId === me.id && !(o.tripId && node.isImported(o.tripId))) put(out.orders, orderView(o, o.tripId ? node.state.trips.get(o.tripId)! : null, node.door(o.id), node.short.has(o.id), laneId, node));
    for (const u of node.untaken()) if (!out.orders.some((o) => o.id === u.order.id)) out.orders.unshift(orderView(waiting(u.order), null, u.door, false, laneId, node));
    for (const t of node.state.trips.values()) {
      const mine = t.uses.filter((u) => u.shopId === me.id); if (!mine.length || t.status === "void" || t.picked.includes(me.id) || node.isImported(t.id) || out.pickLists.some((x) => x.assignmentId === t.id)) continue;
      out.pickLists.unshift({ source: "lane", assignmentId: t.id, riderName: node.riderName(t.riderId) ?? "Rider", status: t.status, pickupAt: iso(t.plannedAt + (t.stops.find((x) => x.shopId === me.id)?.etaMin ?? 0) * MIN), packed: t.packed.includes(me.id), collected: false,
        lines: mine.map((u) => { const o = node.state.orders.get(u.orderId)!, i = o.items.find((x) => x.productId === u.productId)!; return { orderItemId: `${u.orderId}:${u.productId}`, orderCode: o.code, name: i.name, size: null, unit: i.unit, qtyMilli: u.qtyMilli, status: "committed" }; }) } satisfies Pick);
    }
    const dues = new Map<string, number>(), add = (id: string, p: number) => dues.set(id, (dues.get(id) ?? 0) + p); // positive: this shop owes the other
    for (const i of node.state.ious()) if (!node.isImported(i.tripId)) { const p = lineTotalPaise(i.pricePaise, i.qtyMilli); if (i.from === me.id) add(i.to, p); else if (i.to === me.id) add(i.from, -p); }
    out.laneDues = [...dues].map(([shopId, paise]) => ({ shopId, shop: node.shopName(shopId), paise }));
    const shelf = new Map(node.myShelf().map((x) => [x.productId, x]));
    out.inventory = s.inventory.map((i) => { const x = shelf.get(i.product.id); if (!x || (!x.goneMilli && !x.promisedMilli)) return i; const onHandMilli = i.onHandMilli - x.goneMilli, heldMilli = i.heldMilli + x.promisedMilli; return { ...i, onHandMilli, heldMilli, low: onHandMilli - heldMilli <= i.lowStockMilli }; });
  }
  if (me.kind === "customer") for (const { order: o } of node.openRequests()) {
    if (out.orders.some((x) => x.id === o.id && (x.status === "delivered" || x.status === "cancelled"))) continue;
    const st = node.statuses.get(o.id), fresh = !st || st.status === "waiting" || st.status === "sending";
    put(out.orders, { ...orderView(waiting(o), null, null, false, laneId, node), channel: "app", riderName: st?.rider ?? null, status: fresh ? "held" : (st.status as Order["status"]) });
  }
  return out;
}
