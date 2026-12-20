import { and, asc, desc, eq, inArray, isNull, lt, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, keyFingerprint, proofHash, sha256Hex, verifyProof, type KeyBacking, type ProofBundle } from "@kiranaq/shared";
import { emit, laneAccess, minutesBetween, myRider, notify, one, ownShop, tx, type AuthedCtx, type Ctx, lockLane } from "./context";
import { trustedDevice } from "./auth";
import { moveStock } from "./inventory";
import { laneRow } from "./lanes";
import { createIous } from "./money";
import { setStatus, sight } from "./orders";
import { assignmentViews, autoPlan } from "./plan";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const ok = { ok: true as const };

/* Shop side: pack */
export async function pickLists(ctx: Ctx, shopId: string, done = false): Promise<View<"PickList">[]> {
  const rows = await ctx.db.select({ a: s.riderAssignments, rider: s.userProfiles.name, stop: s.routeStops, item: s.orderItems, code: s.orders.code, p: s.products, packedAt: s.stockCommits.packedAt }).from(s.stockCommits)
    .innerJoin(s.riderAssignments, eq(s.riderAssignments.id, s.stockCommits.assignmentId)).innerJoin(s.stockHolds, eq(s.stockHolds.id, s.stockCommits.holdId)).innerJoin(s.routeStops, and(eq(s.routeStops.assignmentId, s.riderAssignments.id), eq(s.routeStops.shopId, s.stockHolds.shopId)))
    .innerJoin(s.orders, eq(s.orders.id, s.stockHolds.orderId)).innerJoin(s.orderItems, and(eq(s.orderItems.orderId, s.orders.id), eq(s.orderItems.productId, s.stockHolds.productId))).innerJoin(s.products, eq(s.products.id, s.stockHolds.productId)).innerJoin(s.riders, eq(s.riders.id, s.riderAssignments.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId))
    .where(and(eq(s.stockHolds.shopId, shopId), inArray(s.riderAssignments.status, done ? ["completed"] : ["assigned", "started"]))).orderBy(desc(s.riderAssignments.createdAt), s.orders.code, s.products.name).limit(300);
  const out = new Map<string, View<"PickList">>();
  for (const r of rows) {
    const l = out.get(r.a.id) ?? { assignmentId: r.a.id, riderName: r.rider, status: r.a.status, pickupAt: r.stop.etaAt.toISOString(), packed: true, collected: !!r.stop.doneAt, lines: [] };
    l.packed &&= !!r.packedAt; l.lines.push({ orderItemId: r.item.id, orderCode: r.code, name: r.p.name, size: r.p.size, unit: r.p.unit, qtyMilli: r.item.qtyMilli, status: r.item.status });
    out.set(r.a.id, l);
  }
  return [...out.values()].filter((l) => done || !l.collected);
}
export async function listPickLists(ctx: AuthedCtx, { params, query }: H<"shops.pickLists">) { await ownShop(ctx, params.id); return pickLists(ctx, params.id, query.done); }

const commitsFor = (c: Ctx, assignmentId: string, shopId: string) => c.db.select({ commit: s.stockCommits, hold: s.stockHolds }).from(s.stockCommits).innerJoin(s.stockHolds, eq(s.stockHolds.id, s.stockCommits.holdId)).where(and(eq(s.stockCommits.assignmentId, assignmentId), eq(s.stockHolds.shopId, shopId)));

export async function pack(ctx: AuthedCtx, { params }: H<"shops.pack">) {
  await ownShop(ctx, params.id);
  return tx(ctx, async (c) => {
    await lockLaneOf(c, params.assignmentId); const asg = one(await c.db.select().from(s.riderAssignments).where(eq(s.riderAssignments.id, params.assignmentId)).for("update"), "That pick list"), rows = await commitsFor(c, asg.id, params.id);
    if (!rows.length) throw new AppError("not_found", "That pick list was not found.");
    if (asg.status === "superseded" || asg.status === "cancelled") throw new AppError("conflict", "The lane re-planned and this pick list changed. Check the new one.");
    const todo = rows.filter((r) => !r.commit.packedAt);
    if (!todo.length) return ok;
    await c.db.update(s.stockCommits).set({ packedAt: c.now() }).where(inArray(s.stockCommits.id, todo.map((r) => r.commit.id)));
    await c.db.update(s.orderItems).set({ status: "packed" }).where(and(inArray(s.orderItems.orderId, todo.map((r) => r.hold.orderId)), eq(s.orderItems.shopId, params.id), eq(s.orderItems.status, "supplied")));
    const rider = one(await c.db.select({ u: s.riders.userId }).from(s.riders).where(eq(s.riders.id, asg.riderId)));
    await emit(c, asg.laneId, "trip.packed", [`user:${rider.u}`, `shop:${params.id}`, "admin"], { assignmentId: asg.id, shopId: params.id });
    return ok;
  });
}

/** "It is not on the shelf after all." Zeroes the free count for that item and plans the lane again without it. */
export async function cannotSupply(ctx: AuthedCtx, { params }: H<"shops.cannotSupply">) {
  const shop = await ownShop(ctx, params.id);
  const { laneId, assignmentId } = await tx(ctx, async (c) => {
    const item = one(await c.db.select().from(s.orderItems).where(and(eq(s.orderItems.id, params.orderItemId), eq(s.orderItems.shopId, shop.id))), "That item");
    const h = one(await c.db.select().from(s.stockHolds).where(and(eq(s.stockHolds.orderId, item.orderId), eq(s.stockHolds.shopId, shop.id), eq(s.stockHolds.productId, item.productId), eq(s.stockHolds.status, "committed"))), "That item");
    const link = one(await c.db.select({ a: s.riderAssignments }).from(s.stockCommits).innerJoin(s.riderAssignments, eq(s.riderAssignments.id, s.stockCommits.assignmentId)).where(eq(s.stockCommits.holdId, h.id)), "That trip").a;
    if (link.status !== "assigned") throw new AppError("conflict", "The rider is already on the way. Call the rider instead.");
    const inv = one(await c.db.select().from(s.inventory).where(eq(s.inventory.shopProductId, h.shopProductId)).for("update"));
    // Remove this hold and everything free, keeping only what other orders were promised.
    const gone = inv.onHandMilli - (inv.heldMilli - h.qtyMilli);
    await c.db.update(s.stockHolds).set({ status: "released" }).where(eq(s.stockHolds.id, h.id));
    await c.db.insert(s.stockReleases).values({ holdId: h.id, qtyMilli: h.qtyMilli, reason: "cannot_supply" });
    await c.db.update(s.inventory).set({ heldMilli: sql`${s.inventory.heldMilli} - ${h.qtyMilli}` }).where(eq(s.inventory.shopProductId, h.shopProductId));
    if (gone > 0) await moveStock(c, { shopProductId: h.shopProductId, deltaMilli: -gone, reason: "adjustment", note: "Not on the shelf", userId: c.user.id });
    return { laneId: h.laneId, assignmentId: link.id };
  });
  await autoPlan(ctx, laneId, "shop_cannot_supply", { unfreeze: assignmentId });
  return ok;
}

/* Rider side */
export async function setAvailability(ctx: AuthedCtx, { body }: { body: { laneId: string; available: boolean } }) {
  const r = await myRider(ctx); await laneAccess(ctx, body.laneId, ["rider"]);
  await ctx.db.insert(s.riderAvailability).values({ riderId: r.id, laneId: body.laneId, available: body.available, since: ctx.now() }).onConflictDoUpdate({ target: [s.riderAvailability.riderId, s.riderAvailability.laneId], set: { available: body.available, since: ctx.now() } });
  await emit(ctx, body.laneId, "rider.availability", [], { riderId: r.id, available: body.available });
  await autoPlan(ctx, body.laneId, body.available ? "rider_available" : "rider_off_duty");
  return ok;
}
export async function setLocation(ctx: AuthedCtx, { body }: H<"riders.location">) {
  const r = await myRider(ctx);
  await ctx.db.update(s.riders).set({ lat: body.lat, lng: body.lng, locationAt: ctx.now() }).where(eq(s.riders.id, r.id));
  const trip = (await ctx.db.select({ laneId: s.riderAssignments.laneId, customer: s.orders.customerId, origin: s.orders.originShopId }).from(s.riderAssignments).innerJoin(s.orderAssignments, eq(s.orderAssignments.assignmentId, s.riderAssignments.id)).innerJoin(s.orders, eq(s.orders.id, s.orderAssignments.orderId)).where(and(eq(s.riderAssignments.riderId, r.id), eq(s.riderAssignments.status, "started"))));
  if (trip[0]) await emit(ctx, trip[0].laneId, "rider.moved", [...trip.flatMap((t) => [`user:${t.customer}`, `shop:${t.origin}`]), "admin"], { riderId: r.id });
  return ok;
}
export async function riderTrips(ctx: AuthedCtx, { query }: H<"riders.trips">) { const r = await myRider(ctx), t = await assignmentViews(ctx, { riderId: r.id, statuses: query.history ? ["completed"] : ["started", "assigned"], limit: 30 }, { showCustomers: true }); return query.history ? t : t.sort((a, b) => Number(b.status === "started") - Number(a.status === "started") || a.createdAt.localeCompare(b.createdAt)); }
export async function riderStats(ctx: AuthedCtx, { query }: H<"riders.stats">) {
  const r = await myRider(ctx), since = new Date(ctx.now().getTime() - query.days * 86_400_000);
  const trips = await ctx.db.select({ id: s.riderAssignments.id }).from(s.riderAssignments).where(and(eq(s.riderAssignments.riderId, r.id), eq(s.riderAssignments.status, "completed"), sql`${s.riderAssignments.completedAt} > ${since.toISOString()}::timestamptz`));
  const d = await ctx.db.select({ placed: s.orders.placedAt, at: s.orders.deliveredAt, promise: s.orders.promiseMin, proof: s.deliveryProofs.status }).from(s.deliveryProofs).innerJoin(s.orders, eq(s.orders.id, s.deliveryProofs.orderId)).where(and(eq(s.deliveryProofs.riderId, r.id), sql`${s.orders.deliveredAt} > ${since.toISOString()}::timestamptz`));
  const mins = d.map((x) => minutesBetween(x.placed, x.at!));
  return { trips: trips.length, deliveries: d.length, onTimePct: d.length ? (100 * d.filter((x, i) => mins[i]! <= x.promise).length) / d.length : null, avgMin: d.length ? mins.reduce((a, b) => a + b, 0) / d.length : null, proofsVerified: d.filter((x) => x.proof === "verified").length };
}

/** Every change to a trip takes the lane first, in the same order as the planner, so the two never wait for each other. */
async function lockLaneOf(c: Ctx, assignmentId: string) { const a = (await c.db.select({ laneId: s.riderAssignments.laneId }).from(s.riderAssignments).where(eq(s.riderAssignments.id, assignmentId)))[0]; if (a) await lockLane(c, a.laneId); }
async function myTrip(c: AuthedCtx, assignmentId: string) {
  await lockLaneOf(c, assignmentId);
  const r = await myRider(c), a = one(await c.db.select().from(s.riderAssignments).where(and(eq(s.riderAssignments.id, assignmentId), eq(s.riderAssignments.riderId, r.id))).for("update"), "That trip");
  if (a.status === "superseded" || a.status === "cancelled") throw new AppError("conflict", "The lane re-planned and this trip no longer exists. Check your new trip.");
  // Everything that happens in a demo lane is marked simulated, and nothing outside one ever is.
  const simulated = one(await c.db.select({ d: s.lanes.isDemo }).from(s.lanes).where(eq(s.lanes.id, a.laneId))).d;
  return { rider: r, asg: a, simulated };
}
const tripView = async (c: Ctx, id: string) => (await assignmentViews(c, { ids: [id] }, { showCustomers: true }))[0]!;
const ordersOf = (c: Ctx, assignmentId: string) => c.db.select({ o: s.orders }).from(s.orderAssignments).innerJoin(s.orders, eq(s.orders.id, s.orderAssignments.orderId)).where(and(eq(s.orderAssignments.assignmentId, assignmentId), eq(s.orderAssignments.active, true))).then((r) => r.map((x) => x.o));

export async function startTrip(ctx: AuthedCtx, { params }: { params: { assignmentId: string } }) {
  return tx(ctx, async (c) => {
    const { asg, rider, simulated } = await myTrip(c, params.assignmentId);
    if (asg.status !== "assigned") return tripView(c, asg.id); // a repeat tap is harmless
    if ((await c.db.select().from(s.riderAssignments).where(and(eq(s.riderAssignments.riderId, rider.id), eq(s.riderAssignments.status, "started"))))[0]) throw new AppError("conflict", "Finish your current trip first.");
    await c.db.update(s.riderAssignments).set({ status: "started", startedAt: c.now() }).where(eq(s.riderAssignments.id, asg.id));
    for (const o of await ordersOf(c, asg.id)) { await setStatus(c, o, "picking", "The rider has started collecting the items.", {}, simulated); await emit(c, asg.laneId, "order.updated", [`user:${o.customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id }); }
    return tripView(c, asg.id);
  });
}

/** Goods change hands here: stock leaves the shelf, and the order-taking shop starts to owe the supplier. */
export async function pickup(ctx: AuthedCtx, { params }: { params: { stopId: string } }) {
  return tx(ctx, async (c) => {
    const st = one(await c.db.select().from(s.routeStops).where(eq(s.routeStops.id, params.stopId)), "That stop"), { asg, rider, simulated } = await myTrip(c, st.assignmentId);
    if (st.kind !== "pickup" || !st.shopId) throw new AppError("bad_request", "That stop is a delivery, not a pickup.");
    if (st.doneAt) return tripView(c, asg.id);
    if (asg.status !== "started") throw new AppError("conflict", "Start the trip before picking up.");
    await c.db.update(s.routeStops).set({ doneAt: c.now() }).where(eq(s.routeStops.id, st.id));
    await c.db.update(s.riders).set({ lat: st.lat, lng: st.lng, locationAt: c.now() }).where(eq(s.riders.id, rider.id));
    const rows = await commitsFor(c, asg.id, st.shopId);
    for (const { hold, commit } of rows) {
      if (hold.status !== "committed") continue;
      await c.db.update(s.stockHolds).set({ status: "consumed" }).where(eq(s.stockHolds.id, hold.id));
      if (!commit.packedAt) await c.db.update(s.stockCommits).set({ packedAt: c.now() }).where(eq(s.stockCommits.id, commit.id));
      await moveStock(c, { shopProductId: hold.shopProductId, deltaMilli: -hold.qtyMilli, reason: "lane_order", refId: hold.orderId, userId: c.user.id, consumeHeld: true });
    }
    const orderIds = [...new Set(rows.map((r) => r.hold.orderId))];
    const items = orderIds.length ? await c.db.update(s.orderItems).set({ status: "picked" }).where(and(inArray(s.orderItems.orderId, orderIds), eq(s.orderItems.shopId, st.shopId), inArray(s.orderItems.status, ["supplied", "packed"]))).returning() : [];
    await createIous(c, asg.laneId, items);
    const shop = one(await c.db.select({ name: s.shops.name }).from(s.shops).where(eq(s.shops.id, st.shopId))), left = (await c.db.select().from(s.routeStops).where(and(eq(s.routeStops.assignmentId, asg.id), eq(s.routeStops.kind, "pickup"), isNull(s.routeStops.doneAt)))).length;
    for (const o of await ordersOf(c, asg.id)) {
      if (orderIds.includes(o.id)) await c.db.insert(s.orderEvents).values({ orderId: o.id, type: "picked", message: `Collected from ${shop.name}.`, simulated, createdAt: c.now() });
      if (!left) { await setStatus(c, o, "on_the_way", "Everything is collected. The rider is on the way.", {}, simulated); await notify(c, [o.customerId], { type: "order", title: `Order ${o.code} is on the way`, body: "Every item is collected.", href: `/app/orders/${o.id}` }); }
      await emit(c, asg.laneId, "order.updated", [`user:${o.customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id });
    }
    await emit(c, asg.laneId, "trip.pickup", [`shop:${st.shopId}`, "admin"], { assignmentId: asg.id });
    return tripView(c, asg.id);
  });
}

/* PROVE */
export async function complete(ctx: AuthedCtx, { params, body }: { params: { stopId: string }; body: { bundle: ProofBundle; signature: string; deviceId: string } }) {
  return tx(ctx, async (c) => {
    const st = one(await c.db.select().from(s.routeStops).where(eq(s.routeStops.id, params.stopId)), "That stop"), { asg, rider, simulated } = await myTrip(c, st.assignmentId);
    if (st.kind !== "drop" || !st.orderId) throw new AppError("bad_request", "That stop is a pickup, not a delivery.");
    const o = one(await c.db.select().from(s.orders).where(eq(s.orders.id, st.orderId)).for("update")), b = body.bundle;
    const prior = (await c.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.orderId, o.id)))[0];
    if (prior) return { proof: (await proofSummaries(c, [prior]))[0]!, trip: await tripView(c, asg.id) };
    if (o.status !== "on_the_way") throw new AppError("conflict", "Collect everything on this trip before delivering.");
    if (b.order_id !== o.id || b.rider_id !== rider.id) throw new AppError("validation", "This proof was made for a different delivery.");
    if (b.simulated !== simulated) throw new AppError("validation", simulated ? "A demo delivery needs a simulated proof." : "A simulated proof cannot complete a real delivery.");
    const device = await trustedDevice(c, c.user.id, body.deviceId), { settings } = await laneRow(c, asg.laneId);
    const hash = proofHash(b), verdict = verifyProof({ bundle: b, signature: body.signature, publicKey: device.publicKey, storedHash: hash, keyBacking: device.keyBacking, receivedAt: c.now(), dropAt: { lat: o.dropLat, lng: o.dropLng }, maxDistanceM: settings.proofMaxDistanceM });
    if (verdict.status === "invalid") throw new AppError("validation", "The proof's signature does not match this device. Try capturing it again.", verdict.checks);
    const p = (await c.db.insert(s.deliveryProofs).values({ orderId: o.id, riderId: rider.id, laneId: asg.laneId, bundle: b, bundleHash: hash, status: verdict.status, checks: verdict.checks, distanceM: verdict.distanceM, receivedAt: c.now() }).returning())[0]!;
    await c.db.insert(s.proofSignatures).values({ proofId: p.id, deviceId: device.id, signature: body.signature, publicKey: device.publicKey, keyBacking: device.keyBacking });
    await c.db.insert(s.proofVerificationEvents).values({ proofId: p.id, status: verdict.status, source: "submission" });
    await c.db.update(s.routeStops).set({ doneAt: c.now() }).where(eq(s.routeStops.id, st.id));
    // An offline proof is delivered when it was captured, not when the phone reconnected.
    const captured = new Date(Math.min(new Date(b.timestamp).getTime(), c.now().getTime()));
    await setStatus(c, o, "delivered", verdict.status === "verified" ? "Delivered, with a verified proof." : "Delivered. The proof needs a closer look.", { proofId: p.id }, simulated);
    await c.db.update(s.orders).set({ deliveredAt: captured > o.placedAt ? captured : c.now() }).where(eq(s.orders.id, o.id));
    await c.db.update(s.riders).set({ lat: st.lat, lng: st.lng, locationAt: c.now() }).where(eq(s.riders.id, rider.id));
    if (!(await c.db.select({ id: s.routeStops.id }).from(s.routeStops).where(and(eq(s.routeStops.assignmentId, asg.id), isNull(s.routeStops.doneAt)))).length) await c.db.update(s.riderAssignments).set({ status: "completed", completedAt: c.now() }).where(eq(s.riderAssignments.id, asg.id));
    await notify(c, [o.customerId], { type: "proof", title: `Order ${o.code} is delivered`, body: "Open it to check the signed delivery proof.", href: `/app/orders/${o.id}` });
    await emit(c, asg.laneId, "order.delivered", [`user:${o.customerId}`, `shop:${o.originShopId}`, `user:${c.user.id}`, "admin"], { orderId: o.id, proofId: p.id });
    return { proof: (await proofSummaries(c, [p]))[0]!, trip: await tripView(c, asg.id) };
  });
}

type Proof = typeof s.deliveryProofs.$inferSelect;
async function proofSummaries(ctx: Ctx, rows: Proof[]): Promise<View<"ProofSummary">[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id), orderIds = rows.map((r) => r.orderId);
  const sig = await ctx.db.select({ id: s.proofSignatures.proofId, kb: s.proofSignatures.keyBacking }).from(s.proofSignatures).where(inArray(s.proofSignatures.proofId, ids)), names = await ctx.db.select({ id: s.riders.id, name: s.userProfiles.name }).from(s.riders).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId)).where(inArray(s.riders.id, rows.map((r) => r.riderId)));
  const codes = await ctx.db.select({ id: s.orders.id, code: s.orders.code }).from(s.orders).where(inArray(s.orders.id, orderIds)), disputes = await ctx.db.select().from(s.deliveryDisputes).where(inArray(s.deliveryDisputes.orderId, orderIds)).orderBy(desc(s.deliveryDisputes.createdAt));
  return rows.map((p) => ({ id: p.id, orderId: p.orderId, orderCode: codes.find((x) => x.id === p.orderId)!.code, riderName: names.find((x) => x.id === p.riderId)!.name, status: p.status, keyBacking: sig.find((x) => x.id === p.id)?.kb ?? "software", simulated: p.bundle.simulated, capturedAt: p.bundle.timestamp, receivedAt: p.receivedAt.toISOString(), distanceM: p.distanceM, disputeStatus: disputes.find((d) => d.orderId === p.orderId)?.status ?? null }));
}
/** Re-checks the stored bundle from scratch. A row edited in the database fails here even though it passed on arrival. */
async function reverify(ctx: Ctx, p: Proof, source: "public_page" | "app") {
  const sig = one(await ctx.db.select().from(s.proofSignatures).where(eq(s.proofSignatures.proofId, p.id))), o = one(await ctx.db.select().from(s.orders).where(eq(s.orders.id, p.orderId))), { lane, settings } = await laneRow(ctx, p.laneId);
  const verdict = verifyProof({ bundle: p.bundle, signature: sig.signature, publicKey: sig.publicKey, storedHash: p.bundleHash, keyBacking: sig.keyBacking as KeyBacking, receivedAt: p.receivedAt, dropAt: { lat: o.dropLat, lng: o.dropLng }, maxDistanceM: settings.proofMaxDistanceM });
  await ctx.db.insert(s.proofVerificationEvents).values({ proofId: p.id, status: verdict.status, source });
  return { verdict, sig, o, lane };
}
export async function listProofs(ctx: AuthedCtx, { query }: H<"proofs.list">) {
  let scope = eq(s.orders.customerId, ctx.user.id);
  if (query.laneId) {
    const a = await laneAccess(ctx, query.laneId), rider = a.roles.includes("rider") ? (await ctx.db.select({ id: s.riders.id }).from(s.riders).where(eq(s.riders.userId, ctx.user.id)))[0]?.id : null;
    scope = and(eq(s.deliveryProofs.laneId, query.laneId), a.isAdmin ? undefined : a.shopIds.length ? inArray(s.orders.originShopId, a.shopIds) : rider ? eq(s.deliveryProofs.riderId, rider) : eq(s.orders.customerId, ctx.user.id))!;
  }
  const rows = await ctx.db.select({ p: s.deliveryProofs }).from(s.deliveryProofs).innerJoin(s.orders, eq(s.orders.id, s.deliveryProofs.orderId)).where(and(scope, query.status ? eq(s.deliveryProofs.status, query.status) : undefined, query.cursor ? lt(s.deliveryProofs.id, query.cursor) : undefined)).orderBy(desc(s.deliveryProofs.id)).limit(query.limit + 1);
  const page = rows.slice(0, query.limit).map((r) => r.p);
  return { items: await proofSummaries(ctx, page), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null };
}
export async function getProof(ctx: AuthedCtx, { params }: H<"proofs.get">): Promise<View<"ProofView">> {
  const p = one(await ctx.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.id, params.id)), "That proof"), v = await sight(ctx, p.orderId), { verdict, sig } = await reverify(ctx, p, "app");
  const full = v.isCustomer || v.isOrigin || v.isRider;
  const history = await ctx.db.select().from(s.proofVerificationEvents).where(eq(s.proofVerificationEvents.proofId, p.id)).orderBy(desc(s.proofVerificationEvents.createdAt)).limit(10), disputes = await ctx.db.select().from(s.deliveryDisputes).where(eq(s.deliveryDisputes.orderId, p.orderId)).orderBy(asc(s.deliveryDisputes.createdAt));
  return { ...(await proofSummaries(ctx, [p]))[0]!, status: verdict.status, checks: verdict.checks, bundleHash: p.bundleHash, bundle: full ? p.bundle : { ...p.bundle, gps: null }, signature: sig.signature, publicKey: sig.publicKey, history: history.map((h) => ({ status: h.status, source: h.source, at: h.createdAt.toISOString() })), verifyUrl: `${ctx.env.appUrl}/verify/${p.id}`, photoShared: !!p.photoKey, disputes: disputes.map((d) => ({ id: d.id, reason: d.reason, status: d.status, resolution: d.resolution, createdAt: d.createdAt.toISOString() })) };
}
export async function publicVerify(ctx: Ctx, { params }: H<"proofs.verify">) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new AppError("not_found", "That proof was not found.");
  const p = one(await ctx.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.id, params.id)), "That proof"), { verdict, sig, o, lane } = await reverify(ctx, p, "public_page");
  return { id: p.id, orderCode: o.code, laneName: lane.name, status: verdict.status, keyBacking: sig.keyBacking, keyFingerprint: keyFingerprint(sig.publicKey), simulated: p.bundle.simulated, capturedAt: p.bundle.timestamp, receivedAt: p.receivedAt, checks: verdict.checks, bundleHash: p.bundleHash };
}
/** Photos stay on the rider's phone. If a delivery is questioned the rider can share one, and it must be the exact file that was signed. */
export async function addPhoto(ctx: AuthedCtx, { params, body }: H<"proofs.addPhoto">) {
  const r = await myRider(ctx), p = one(await ctx.db.select().from(s.deliveryProofs).where(and(eq(s.deliveryProofs.id, params.id), eq(s.deliveryProofs.riderId, r.id))), "That proof");
  if (!p.bundle.photo_sha256) throw new AppError("conflict", "No photo was signed with this proof.");
  const bytes = new Uint8Array(Buffer.from(body.base64, "base64"));
  if (sha256Hex(bytes) !== p.bundle.photo_sha256) throw new AppError("validation", "This is not the photo that was signed at the doorstep.");
  const key = `proofs/${p.id}.jpg`;
  await ctx.env.storage.put(key, bytes, "image/jpeg");
  await ctx.db.update(s.deliveryProofs).set({ photoKey: key }).where(eq(s.deliveryProofs.id, p.id));
  return ok;
}
export async function photo(ctx: AuthedCtx, { params }: H<"proofs.photo">) {
  const p = one(await ctx.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.id, params.id)), "That proof"), v = await sight(ctx, p.orderId);
  const isRider = (await ctx.db.select({ u: s.riders.userId }).from(s.riders).where(eq(s.riders.id, p.riderId)))[0]?.u === ctx.user.id;
  const bytes = p.photoKey && (v.isCustomer || v.isOrigin || isRider) ? await ctx.env.storage.get(p.photoKey) : null;
  if (!bytes) throw new AppError("not_found", "No photo has been shared for this delivery.");
  return { base64: Buffer.from(bytes).toString("base64") };
}
export async function dispute(ctx: AuthedCtx, { params, body }: H<"orders.dispute">) {
  const v = await sight(ctx, params.id);
  if (!v.isCustomer) throw new AppError("forbidden", "Only the customer can dispute a delivery.");
  if (v.order.status !== "delivered") throw new AppError("conflict", "This order has not been marked as delivered.");
  return tx(ctx, async (c) => {
    if ((await c.db.select().from(s.deliveryDisputes).where(and(eq(s.deliveryDisputes.orderId, params.id), eq(s.deliveryDisputes.status, "open"))))[0]) throw new AppError("conflict", "You already have an open dispute for this order.");
    const p = (await c.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.orderId, params.id)))[0];
    await c.db.insert(s.deliveryDisputes).values({ orderId: params.id, proofId: p?.id, openedBy: c.user.id, reason: body.reason });
    await c.db.insert(s.orderEvents).values({ orderId: params.id, type: "dispute", message: "The customer disputed this delivery.", createdAt: c.now() });
    await notify(c, [one(await c.db.select({ u: s.shops.ownerId }).from(s.shops).where(eq(s.shops.id, v.order.originShopId))).u], { type: "dispute", title: `${v.order.code} is disputed`, body: body.reason.slice(0, 120), href: p ? `/app/proofs/${p.id}` : `/app/orders/${params.id}` });
    await emit(c, v.order.laneId, "dispute.opened", [`user:${v.order.customerId}`, `shop:${v.order.originShopId}`, "admin"], { orderId: params.id });
    return ok;
  });
}
export async function resolveDispute(ctx: AuthedCtx, { params, body }: H<"proofs.resolveDispute">) {
  const d = one(await ctx.db.select().from(s.deliveryDisputes).where(eq(s.deliveryDisputes.id, params.id)), "That dispute"), v = await sight(ctx, d.orderId);
  if (!v.isOrigin && !v.isAdmin) throw new AppError("forbidden", "Only the shop that took the order or the lane admin can close this.");
  if (d.status !== "open") throw new AppError("conflict", "This dispute is already closed.");
  return tx(ctx, async (c) => {
    await c.db.update(s.deliveryDisputes).set({ status: body.accept ? "resolved" : "rejected", resolution: body.resolution, resolvedBy: c.user.id, resolvedAt: c.now() }).where(eq(s.deliveryDisputes.id, d.id));
    await c.db.insert(s.orderEvents).values({ orderId: d.orderId, type: "dispute", message: body.accept ? "The shop accepted the dispute." : "The shop reviewed the dispute and closed it.", createdAt: c.now() });
    await notify(c, [d.openedBy], { type: "dispute", title: `Your dispute on ${v.order.code} was answered`, body: body.resolution.slice(0, 160), href: `/app/orders/${d.orderId}` });
    await emit(c, v.order.laneId, "dispute.closed", [`user:${v.order.customerId}`, `shop:${v.order.originShopId}`, "admin"], { orderId: d.orderId });
    return ok;
  });
}
