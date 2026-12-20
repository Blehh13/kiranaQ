import { and, asc, eq, inArray, isNull, schema as s } from "@kiranaq/database";
import type { Contract, HandlerArgs } from "@kiranaq/api-client";
import { AppError, canonicalJson, lineTotalPaise, proofHash, sha256Hex } from "@kiranaq/shared";
import { authentic, LaneState, type Door, type LaneTrip, type Member, type Roster, type SignedEntry, type SignedProof } from "@kiranaq/sync-engine";
import { addMinutes, emit, laneAccess, log, notify, one, tx, type AuthedCtx, type Ctx, lockLane } from "./context";
import { complete, pickup, startTrip } from "./delivery";
import { moveStock } from "./inventory";
import { laneRow } from "./lanes";
import { hold } from "./stock";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;

/**
 * Everyone whose phone may speak in this lane. Only phones count, since a browser cannot join an offline lane.
 * `current` keeps the newest phone per person, which is what a live lane uses. Without it, every unrevoked phone of every
 * member past or present is returned, so a log written before someone changed phones can still be read.
 */
async function members(ctx: Ctx, laneId: string, current: boolean): Promise<Member[]> {
  const rows = await ctx.db.select({ role: s.laneMembers.role, userId: s.laneMembers.userId, shopId: s.laneMembers.shopId, shop: s.shops.name, lat: s.shopLocations.lat, lng: s.shopLocations.lng, riderId: s.riders.id, name: s.userProfiles.name, deviceId: s.devices.id, key: s.devices.publicKey })
    .from(s.laneMembers).innerJoin(s.devices, and(eq(s.devices.userId, s.laneMembers.userId), eq(s.devices.platform, "android"), isNull(s.devices.revokedAt))).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.laneMembers.userId))
    .leftJoin(s.shops, eq(s.shops.id, s.laneMembers.shopId)).leftJoin(s.shopLocations, eq(s.shopLocations.shopId, s.laneMembers.shopId)).leftJoin(s.riders, eq(s.riders.userId, s.laneMembers.userId))
    .where(and(eq(s.laneMembers.laneId, laneId), current ? isNull(s.laneMembers.removedAt) : undefined, inArray(s.laneMembers.role, ["shopkeeper", "rider", "customer"]))).orderBy(asc(s.devices.id));
  const out = new Map<string, Member>(), rank = { shop: 0, rider: 1, customer: 2 }, newest = new Map<string, string>(); for (const r of rows) newest.set(r.userId, r.deviceId);
  for (const r of rows) {
    if (current && newest.get(r.userId) !== r.deviceId) continue;
    // Neighbours see a customer's key, never a name.
    const m: Member | null = r.role === "shopkeeper" && r.shopId ? { deviceId: r.deviceId, publicKey: r.key, kind: "shop", id: r.shopId, name: r.shop!, lat: r.lat, lng: r.lng } : r.role === "rider" && r.riderId ? { deviceId: r.deviceId, publicKey: r.key, kind: "rider", id: r.riderId, name: r.name, lat: null, lng: null } : r.role === "customer" ? { deviceId: r.deviceId, publicKey: r.key, kind: "customer", id: r.userId, name: "Customer", lat: null, lng: null } : null;
    const had = out.get(r.deviceId); if (m && (!had || rank[m.kind] < rank[had.kind])) out.set(r.deviceId, m); // one phone speaks for one part
  }
  return [...out.values()];
}
export async function roster(ctx: AuthedCtx, { query }: H<"sync.roster">): Promise<Roster> {
  await laneAccess(ctx, query.laneId);
  const { lane, settings: x } = await laneRow(ctx, query.laneId), body = { laneId: lane.id, hubShopId: lane.hubShopId, demo: lane.isDemo, settings: { promiseMin: x.promiseMin, riderSpeedMPerMin: x.riderSpeedMPerMin, maxOrdersPerTrip: x.maxOrdersPerTrip }, members: await members(ctx, lane.id, true) };
  return { ...body, version: sha256Hex(canonicalJson(body)).slice(0, 16) };
}

/**
 * Takes in what a lane did without internet. Phones may send the same lines many times and in any order; each line is
 * kept once. Trips that left the shops are then replayed through the same services the online app uses.
 */
export async function importLane(ctx: AuthedCtx, { body }: H<"sync.lane">) {
  const a = await laneAccess(ctx, body.laneId), { lane } = await laneRow(ctx, body.laneId), known = await members(ctx, lane.id, false), who: Roster = { laneId: lane.id, version: body.logId, hubShopId: null, demo: lane.isDemo, settings: { promiseMin: 10, riderSpeedMPerMin: 1, maxOrdersPerTrip: 1 }, members: known };
  const state = await tx(ctx, async (c) => {
    await lockLane(c, lane.id);
    const have = new Map((await c.db.select().from(s.offlineEntries).where(and(eq(s.offlineEntries.laneId, lane.id), eq(s.offlineEntries.logId, body.logId)))).map((r) => [r.idx, r]));
    for (const e of [...body.entries].sort((x, y) => x.index - y.index)) {
      const old = have.get(e.index);
      if (old) { if (old.entryId !== e.entry.body.id) throw new AppError("conflict", "Two phones disagree about what happened in this lane. Nothing was changed."); continue; }
      if (!authentic(who, e.entry)) { log("warn", "offline entry with a bad signature", { laneId: lane.id, index: e.index }); throw new AppError("validation", "Part of the lane's record is not signed by a phone we know. Nothing was changed."); }
      const row = { laneId: lane.id, logId: body.logId, idx: e.index, term: e.term, entryId: e.entry.body.id, entry: e.entry as unknown, uploadedBy: ctx.user.id, receivedAt: c.now() };
      await c.db.insert(s.offlineEntries).values(row); have.set(e.index, row);
    }
    const st = new LaneState(known); let n = 0; while (have.has(n + 1)) st.apply(have.get(++n)!.entry as SignedEntry);
    // An address is taken only from the shop that took the order, and a proof only from the phone's owner.
    const part = async (orderId: string, v: { door?: unknown; proof?: unknown }) => { await c.db.insert(s.offlineParts).values({ orderId, laneId: lane.id, ...v }).onConflictDoUpdate({ target: s.offlineParts.orderId, set: v, setWhere: eq(s.offlineParts.laneId, lane.id) }); };
    for (const d of body.doors) { const o = st.orders.get(d.orderId); if (o && a.shopIds.includes(o.originShopId) && o.status !== "cancelled") await part(d.orderId, { door: d }); }
    const mine = new Set((await c.db.select({ id: s.devices.id }).from(s.devices).where(eq(s.devices.userId, ctx.user.id))).map((x) => x.id));
    for (const p of body.proofs) if (mine.has(p.deviceId) && st.orders.has(p.orderId)) await part(p.orderId, { proof: p });
    return { st, n };
  });
  const imported: { tripId: string; orderIds: string[]; codes: string[]; done: boolean }[] = [], waiting: { tripId: string; codes: string[]; reason: string }[] = [];
  const name = (id: string) => known.find((m) => m.id === id)?.name ?? "a member who left";
  for (const t of state.st.trips.values()) {
    if (t.status !== "started" && t.status !== "completed") continue;
    const codes = t.orderIds.map((id) => state.st.orders.get(id)!.code);
    if (!t.stops.every((x) => x.kind === "drop" || t.picked.includes(x.shopId!))) { waiting.push({ tripId: t.id, codes, reason: "The rider is still collecting." }); continue; }
    try {
      await tx(ctx, (c) => create(c, lane.id, t, state.st, name)); const missing = await deliver(ctx, t, state.st), done = !missing && t.status === "completed";
      imported.push({ tripId: t.id, orderIds: t.orderIds, codes, done }); if (missing) waiting.push({ tripId: t.id, codes, reason: missing });
      if (done) await ctx.db.delete(s.offlineParts).where(inArray(s.offlineParts.orderId, t.orderIds));
    } catch (e) { if (!(e instanceof AppError)) throw e; waiting.push({ tripId: t.id, codes, reason: e.message }); }
  }
  return { have: state.n, imported, waiting, serverTime: ctx.now() };
}

/** The rider who did it, at the time it happened. Every check inside the delivery services still runs. */
async function asRider(c: Ctx, riderId: string, at: number): Promise<AuthedCtx> { const r = one(await c.db.select({ id: s.users.id, email: s.users.email, isDemo: s.users.isDemo }).from(s.riders).innerJoin(s.users, eq(s.users.id, s.riders.userId)).where(eq(s.riders.id, riderId)), "That rider"), when = new Date(Math.min(at, c.now().getTime())); return { ...c, user: { ...r, roles: ["rider"] }, now: () => when }; }

async function create(c: AuthedCtx, laneId: string, t: LaneTrip, st: LaneState, name: (id: string) => string) {
  if ((await c.db.select({ id: s.riderAssignments.id }).from(s.riderAssignments).where(eq(s.riderAssignments.id, t.id)))[0]) return;
  
  if ((await c.db.select({ id: s.orders.id }).from(s.orders).where(inArray(s.orders.id, t.orderIds)))[0]) throw new AppError("conflict", "One of these orders is already on the server.");
  const { lane } = await laneRow(c, laneId), parts = new Map((await c.db.select().from(s.offlineParts).where(inArray(s.offlineParts.orderId, t.orderIds))).map((p) => [p.orderId, p.door as Door | null])), orders = t.orderIds.map((id) => st.orders.get(id)!), simulated = lane.isDemo;
  for (const o of orders) if (!parts.get(o.id)) throw new AppError("conflict", `Waiting for ${name(o.originShopId)}'s phone, which holds the address.`);
  const sp = new Map((await c.db.select().from(s.shopProducts).where(inArray(s.shopProducts.shopId, t.uses.map((u) => u.shopId)))).map((x) => [`${x.shopId}|${x.productId}`, x.id])), customers = new Set((await c.db.select({ id: s.laneMembers.userId }).from(s.laneMembers).where(and(eq(s.laneMembers.laneId, laneId), eq(s.laneMembers.role, "customer")))).map((x) => x.id));
  await c.db.insert(s.dispatchPlans).values({ id: t.planId, laneId, laneVersion: lane.version, trigger: "offline", status: "superseded", orderIds: t.orderIds, deferredOrderIds: [], tripsSaved: Math.max(0, t.orderIds.length - 1), createdAt: new Date(t.plannedAt) }).onConflictDoNothing();
  await c.db.insert(s.riderAssignments).values({ id: t.id, planId: t.planId, laneId, riderId: t.riderId, costMin: t.costMin, plannedEndAt: addMinutes(new Date(t.plannedAt), t.endMin), createdAt: new Date(t.plannedAt) });
  for (const o of orders) {
    const d = parts.get(o.id)!, customerId = d.customerId && customers.has(d.customerId) ? d.customerId : null, clash = (await c.db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.laneId, laneId), eq(s.orders.code, o.code))))[0];
    const lines = o.items.map((i) => ({ i, use: t.uses.find((u) => u.orderId === o.id && u.productId === i.productId)!, totalPaise: lineTotalPaise(i.pricePaise, i.qtyMilli) })), placedAt = new Date(Math.min(o.placedAt, c.now().getTime()));
    await c.db.insert(s.orders).values({ id: o.id, code: clash ? `${o.code}-${o.id.slice(-3).toUpperCase()}` : o.code, laneId, customerId, customerName: d.name, originShopId: o.originShopId, channel: customerId ? "app" : "counter", status: "held", priority: Math.round(o.priority), dropLat: d.lat, dropLng: d.lng, dropAddress: d.address, note: d.note, promiseMin: Math.round(o.promiseMin), totalPaise: lines.reduce((x, l) => x + l.totalPaise, 0), needsPooling: new Set(lines.map((l) => l.use.shopId)).size > 1, placedAt });
    await c.db.insert(s.orderEvents).values([{ orderId: o.id, type: "placed", message: "Order placed while the lane had no internet.", simulated, createdAt: placedAt }, { orderId: o.id, type: "planned", message: "The shops' own phones planned the trip.", simulated, createdAt: new Date(t.plannedAt) }]);
    await c.db.insert(s.orderItems).values(lines.map(({ i, use, totalPaise }) => ({ orderId: o.id, productId: i.productId, qtyMilli: i.qtyMilli, pricePaise: i.pricePaise, totalPaise, shopId: use.shopId, supplyPricePaise: Math.min(use.pricePaise, i.pricePaise), status: "supplied" as const })));
    for (const { i, use } of lines) {
      const id = sp.get(`${use.shopId}|${i.productId}`); if (!id) throw new AppError("conflict", `${name(use.shopId)} no longer lists ${i.name}. Add it back, then sync again.`);
      const q = { laneId, orderId: o.id, shopId: use.shopId, shopProductId: id, productId: i.productId, qtyMilli: use.qtyMilli, status: "committed" as const };
      let h = await hold(c, q);
      if (!h) { // The goods did leave the shelf, so the recorded count was too low. Correct it in the open and ask for a recount.
        const inv = one(await c.db.select().from(s.inventory).where(eq(s.inventory.shopProductId, id))); await moveStock(c, { shopProductId: id, deltaMilli: use.qtyMilli - (inv.onHandMilli - inv.heldMilli), reason: "sync", refId: o.id, note: "Offline deliveries used more than was recorded" });
        const owner = one(await c.db.select({ id: s.shops.ownerId }).from(s.shops).where(eq(s.shops.id, use.shopId))).id; await notify(c, [owner], { type: "low_stock", title: `Please count ${i.name}`, body: "Offline deliveries used more than your recorded stock.", href: "/app/inventory" });
        h = (await hold(c, q))!;
      }
      await c.db.insert(s.stockCommits).values({ holdId: h.id, assignmentId: t.id, qtyMilli: use.qtyMilli, packedAt: t.packed.includes(use.shopId) ? new Date(t.pickedAt[use.shopId]!) : null });
    }
    await c.db.insert(s.orderAssignments).values({ orderId: o.id, assignmentId: t.id });
    const origin = one(await c.db.select({ id: s.shops.ownerId }).from(s.shops).where(eq(s.shops.id, o.originShopId))).id; await notify(c, [origin, customerId], { type: "order", title: `Order ${o.code} is saved`, body: "It was taken without internet and is now on the server.", href: `/app/orders/${o.id}` });
    await emit(c, laneId, "order.created", [`user:${customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id, code: o.code });
  }
  const shops = new Map((await c.db.select().from(s.shopLocations).where(inArray(s.shopLocations.shopId, t.uses.map((u) => u.shopId)))).map((x) => [x.shopId, x]));
  await c.db.insert(s.routeStops).values(t.stops.map((x, k) => { const at = x.kind === "pickup" ? shops.get(x.shopId!)! : parts.get(x.orderId!)!; return { id: x.id, assignmentId: t.id, seq: k + 1, kind: x.kind, shopId: x.shopId, orderId: x.orderId, lat: at.lat, lng: at.lng, etaAt: addMinutes(new Date(t.plannedAt), x.etaMin) }; }));
  await startTrip(await asRider(c, t.riderId, t.startedAt!), { params: { assignmentId: t.id } });
  for (const x of t.stops) if (x.kind === "pickup") await pickup(await asRider(c, t.riderId, t.pickedAt[x.shopId!]!), { params: { stopId: x.id } });
}
/** Completes each delivery whose signed proof has arrived. Returns what is still missing, if anything. */
async function deliver(ctx: AuthedCtx, t: LaneTrip, st: LaneState): Promise<string | null> {
  let missing: string | null = null; const parts = new Map((await ctx.db.select().from(s.offlineParts).where(inArray(s.offlineParts.orderId, t.orderIds))).map((p) => [p.orderId, p.proof as SignedProof | null]));
  for (const x of t.stops) {
    if (x.kind !== "drop" || st.orders.get(x.orderId!)!.status !== "delivered") continue;
    if ((await ctx.db.select({ id: s.deliveryProofs.id }).from(s.deliveryProofs).where(eq(s.deliveryProofs.orderId, x.orderId!)))[0]) continue;
    const p = parts.get(x.orderId!); if (!p) { missing ??= "Waiting for the rider's phone, which holds the signed proof."; continue; }
    if (st.orders.get(x.orderId!)!.proofSha256 !== proofHash(p.bundle)) throw new AppError("validation", "The proof is not the one the rider signed for at the door.");
    await complete(await asRider(ctx, t.riderId, Infinity), { params: { stopId: x.id }, body: { bundle: p.bundle, signature: p.signature, deviceId: p.deviceId } });
  }
  return missing;
}
