import { cpus } from "node:os";
import { and, asc, count, desc, eq, inArray, lt, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { DEFAULT_CONFIG, MAX_ORDERS, planDispatch, runBenchmark, type Lane } from "@kiranaq/dispatch-engine";
import { AppError, toLocal, type OrderStatus } from "@kiranaq/shared";
import { addMinutes, emit, laneAccess, log, minutesBetween, notify, one, requireLaneAdmin, shopOwners, tx, type AuthedCtx, type Ctx, lockLane } from "./context";
import { laneRiders, laneRow, laneShops } from "./lanes";
import { expireHolds, findForOrder, hold, liveHolds, queryLane, releaseHolds } from "./stock";
import { setStatus } from "./orders";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const LOCATION_FRESH_MIN = 30;

/** Cancels trips that have not left and frees their stock. Trips under way are never touched. */
export async function unplan(c: Ctx, assignmentIds: string[], reason: "replanned" | "cancelled" | "cannot_supply") {
  if (!assignmentIds.length) return;
  const links = await c.db.update(s.orderAssignments).set({ active: false }).where(and(inArray(s.orderAssignments.assignmentId, assignmentIds), eq(s.orderAssignments.active, true))).returning();
  await c.db.update(s.riderAssignments).set({ status: reason === "cancelled" ? "cancelled" : "superseded" }).where(inArray(s.riderAssignments.id, assignmentIds));
  const orderIds = links.map((l) => l.orderId);
  await releaseHolds(c, await liveHolds(c, orderIds), reason);
  if (orderIds.length) await c.db.update(s.orderItems).set({ shopId: null, supplyPricePaise: null, status: "open" }).where(and(inArray(s.orderItems.orderId, orderIds), inArray(s.orderItems.status, ["supplied", "packed"])));
}

/** A trip is settled once the rider has left or any shop has packed for it. Re-planning those would waste real work. */
async function movableTrips(c: Ctx, laneId: string, force?: string) {
  const rows = await c.db.select({ id: s.riderAssignments.id, packed: sql<number>`count(${s.stockCommits.packedAt})::int` }).from(s.riderAssignments).leftJoin(s.stockCommits, eq(s.stockCommits.assignmentId, s.riderAssignments.id))
    .where(and(eq(s.riderAssignments.laneId, laneId), eq(s.riderAssignments.status, "assigned"))).groupBy(s.riderAssignments.id);
  return rows.filter((r) => !r.packed || r.id === force).map((r) => r.id);
}

/**
 * PLAN. Pools every waiting order and every trip that has not left, asks the shops again, solves, checks and commits.
 * It is one transaction behind a lock on the lane, so two plans can never promise the same goods.
 */
export interface PlanOptions { unfreeze?: string; /** The order that asked for this plan. */ orderId?: string }
export async function planLane(ctx: Ctx, laneId: string, trigger: string, opts: PlanOptions = {}): Promise<string | null> {
  return tx(ctx, async (c) => {
    one(await lockLane(c, laneId), "That lane");
    if (opts.orderId) { // in a rush, one plan covers every order that arrived before it. The others find their order in it and stop here.
      const now = (await c.db.select({ id: s.dispatchPlans.id, orderIds: s.dispatchPlans.orderIds }).from(s.dispatchPlans).where(and(eq(s.dispatchPlans.laneId, laneId), eq(s.dispatchPlans.status, "current"))).limit(1))[0];
      if (now?.orderIds.includes(opts.orderId)) return now.id;
    }
    const { lane, settings } = await laneRow(c, laneId), now = c.now();
    await expireHolds(c, laneId);

    const trips = await movableTrips(c, laneId, opts.unfreeze);
    const before = new Map((trips.length ? await c.db.select({ orderId: s.orderAssignments.orderId, riderId: s.riderAssignments.riderId }).from(s.orderAssignments).innerJoin(s.riderAssignments, eq(s.riderAssignments.id, s.orderAssignments.assignmentId)).where(and(inArray(s.orderAssignments.assignmentId, trips), eq(s.orderAssignments.active, true))) : []).map((r) => [r.orderId, r.riderId]));
    await unplan(c, trips, "replanned");
    if (before.size) await c.db.update(s.orders).set({ status: "held", etaAt: null }).where(inArray(s.orders.id, [...before.keys()]));

    // Orders that were short get another chance: stock may have been released or added since.
    const waiting = await c.db.select().from(s.orders).where(and(eq(s.orders.laneId, laneId), inArray(s.orders.status, ["held", "needs_action"]))).orderBy(desc(s.orders.priority), asc(s.orders.placedAt));
    const items = waiting.length ? await c.db.select().from(s.orderItems).where(and(inArray(s.orderItems.orderId, waiting.map((o) => o.id)), sql`${s.orderItems.status} <> 'removed'`)) : [];
    const linesOf = (id: string) => items.filter((i) => i.orderId === id);
    await releaseHolds(c, await liveHolds(c, waiting.map((o) => o.id)), "replanned");

    const shops = (await laneShops(c, laneId)).filter((x) => x.open), riders = (await laneRiders(c, laneId)).filter((r) => r.available);
    const hub = shops.find((x) => x.id === lane.hubShopId) ?? shops[0];
    const orders = waiting.filter((o) => linesOf(o.id).length).slice(0, MAX_ORDERS);
    if (!orders.length || !hub) return null;
    // The hub leads the list because the engine returns riders to the first shop.
    const shopList = [hub, ...shops.filter((x) => x.id !== hub.id)].slice(0, 8);

    const products = [...new Set(orders.flatMap((o) => linesOf(o.id).map((i) => i.productId)))], sku = new Map(products.map((p, i) => [p, i]));
    const offers = await queryLane(c, { laneId, items: orders.flatMap((o) => linesOf(o.id).map((i) => ({ productId: i.productId, qtyMilli: i.qtyMilli }))), neededByMin: settings.promiseMin });
    const origin = { lat: hub.lat, lng: hub.lng }, stock = shopList.map((x) => products.map((p) => offers.find((o) => o.shopId === x.id && o.productId === p)?.qtyMilli ?? 0));
    const problem: Lane = {
      shops: shopList.map((x) => toLocal(origin, x)), stock,
      riders: riders.map((r) => {
        const fresh = r.lat !== null && r.lng !== null && r.locationAt && minutesBetween(new Date(r.locationAt), now) < LOCATION_FRESH_MIN;
        return r.busy ? { at: { x: 0, y: 0 }, ready: r.freeInMin ?? 0 } : { at: fresh ? toLocal(origin, { lat: r.lat!, lng: r.lng! }) : { x: 0, y: 0 }, ready: 0 };
      }),
      orders: orders.map((o) => { const need = new Map<number, number>(); for (const i of linesOf(o.id)) need.set(sku.get(i.productId)!, (need.get(sku.get(i.productId)!) ?? 0) + i.qtyMilli); return { at: toLocal(origin, { lat: o.dropLat, lng: o.dropLng }), items: [...need], waited: Math.max(0, minutesBetween(o.placedAt, now)), priority: o.priority }; }),
    };
    const result = planDispatch(problem, { ...DEFAULT_CONFIG, params: { ...DEFAULT_CONFIG.params, speed: settings.riderSpeedMPerMin, promise: settings.promiseMin, maxBundle: settings.maxOrdersPerTrip } });

    const chosen = result.chosen.map((i) => result.trips[i]!), planned = new Set(chosen.flatMap((t) => t.dropSeq)), deferred = orders.filter((_, i) => !planned.has(i));
    await c.db.update(s.dispatchPlans).set({ status: "superseded" }).where(and(eq(s.dispatchPlans.laneId, laneId), eq(s.dispatchPlans.status, "current")));
    const version = (await c.db.update(s.lanes).set({ version: sql`${s.lanes.version} + 1` }).where(eq(s.lanes.id, laneId)).returning({ v: s.lanes.version }))[0]!.v;
    const plan = (await c.db.insert(s.dispatchPlans).values({ laneId, laneVersion: version, trigger, orderIds: orders.map((o) => o.id), deferredOrderIds: deferred.map((o) => o.id), tripsSaved: planned.size - chosen.length, createdAt: now }).returning())[0]!;
    await c.db.insert(s.solverRuns).values(result.strategies.map((m) => ({ planId: plan.id, laneId, strategy: m.strategy, backend: result.backend, variables: result.qubo.variables, stockConflicts: result.qubo.stockConflicts, trips: m.trips, delivered: m.delivered, late: m.late, deferred: m.deferred, avgDeliveryMin: m.avgDeliveryMin, routeCost: m.routeCost, objective: m.objective, gapPct: m.gapPct, proven: m.proven, runtimeMs: m.runtimeMs, tripGenMs: result.tripGenMs, memoryBytes: result.memoryBytes, createdAt: now })));

    const value = (t: (typeof chosen)[number]) => DEFAULT_CONFIG.params.defer * t.dropSeq.length - t.cost, picked = new Set(result.chosen);
    const ranked = result.trips.map((t, i) => ({ t, i })).sort((a, b) => value(b.t) - value(a.t));
    const keep = [...ranked.filter((x) => picked.has(x.i)), ...ranked.filter((x) => !picked.has(x.i)).slice(0, 12)];
    if (keep.length) await c.db.insert(s.candidateTrips).values(keep.map(({ t, i }, rank) => ({ planId: plan.id, riderId: riders[t.rider]!.id, orderIds: t.dropSeq.map((o) => orders[o]!.id), shopIds: t.shopSeq.map((x) => shopList[x]!.id), costMin: t.cost, gain: value(t), etas: t.eta, chosen: picked.has(i), rank })));

    for (const t of chosen) {
      const rider = riders[t.rider]!, own = t.dropSeq.map((o) => orders[o]!);
      const asg = (await c.db.insert(s.riderAssignments).values({ planId: plan.id, laneId, riderId: rider.id, costMin: t.cost, plannedEndAt: addMinutes(now, t.end), createdAt: now }).returning())[0]!;
      await c.db.insert(s.routeStops).values([
        ...t.shopSeq.map((x, k) => ({ assignmentId: asg.id, seq: k + 1, kind: "pickup" as const, shopId: shopList[x]!.id, lat: shopList[x]!.lat, lng: shopList[x]!.lng, etaAt: addMinutes(now, t.shopEta[k]!) })),
        ...own.map((o, k) => ({ assignmentId: asg.id, seq: t.shopSeq.length + k + 1, kind: "drop" as const, orderId: o.id, lat: o.dropLat, lng: o.dropLng, etaAt: addMinutes(now, t.eta[k]!) })),
      ]);
      await c.db.insert(s.orderAssignments).values(own.map((o) => ({ orderId: o.id, assignmentId: asg.id })));
      for (const [k, o] of own.entries()) {
        for (const line of linesOf(o.id)) {
          const shop = shopList[t.uses.find((u) => u.sku === sku.get(line.productId))!.shop]!, offer = offers.find((x) => x.shopId === shop.id && x.productId === line.productId)!;
          const h = await hold(c, { laneId, orderId: o.id, shopId: shop.id, shopProductId: offer.shopProductId, productId: line.productId, qtyMilli: line.qtyMilli, status: "committed" });
          if (!h) throw new AppError("conflict", "Stock changed while planning. Please try again."); // rolls the whole plan back
          await c.db.insert(s.stockCommits).values({ holdId: h.id, assignmentId: asg.id, qtyMilli: line.qtyMilli });
          await c.db.update(s.orderItems).set({ shopId: shop.id, supplyPricePaise: Math.min(offer.pricePaise, line.pricePaise), status: "supplied" }).where(eq(s.orderItems.id, line.id));
        }
        await setStatus(c, o, "planned", before.has(o.id) ? null : `${rider.name} will deliver it in about ${Math.max(1, Math.round(t.eta[k]!))} minutes.`, { riderId: rider.id });
        await c.db.update(s.orders).set({ etaAt: addMinutes(now, t.eta[k]!) }).where(eq(s.orders.id, o.id));
        if (before.get(o.id) !== rider.id) await notify(c, [o.customerId], { type: "order", title: `Order ${o.code} is confirmed`, body: `${rider.name} will bring it in about ${Math.max(1, Math.round(t.eta[k]!))} minutes.`, href: `/app/orders/${o.id}` });
      }
      const supplying = t.shopSeq.map((x) => shopList[x]!.id);
      await notify(c, [rider.userId], { type: "trip", title: `New trip: ${t.shopSeq.length} pickups, ${own.length} ${own.length === 1 ? "delivery" : "deliveries"}`, body: `Start at ${shopList[t.shopSeq[0]!]!.name}.`, href: "/app/rider" });
      await notify(c, await shopOwners(c, supplying), { type: "pick_list", title: `Pack for ${rider.name}`, body: "A new pick list is ready.", href: "/app/shop" });
      await emit(c, laneId, "trip.assigned", [`user:${rider.userId}`, ...supplying.map((x) => `shop:${x}`), "admin"], { assignmentId: asg.id });
    }
    for (const o of deferred) { // keep their stock held while they wait for a free rider, or say what is missing
      const r = await findForOrder(c, { laneId, orderId: o.id, items: linesOf(o.id), promiseMin: o.promiseMin });
      await applyFind(c, o, r);
    }
    for (const o of orders) await emit(c, laneId, "order.updated", [`user:${o.customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id });
    await emit(c, laneId, "dispatch.planned", [], { planId: plan.id });
    const kq = result.strategies.find((m) => m.strategy === "kiranaq");
    log("info", "lane planned", { laneId, trigger, orders: orders.length, trips: chosen.length, deferred: deferred.length, variables: result.qubo.variables, tripGenMs: result.tripGenMs, solveMs: result.solveMs, proven: kq?.proven });
    return plan.id;
  });
}

export async function applyFind(c: Ctx, o: typeof s.orders.$inferSelect, r: { ok: boolean; shortages: { productId: string; availableMilli: number }[]; needsPooling: boolean }, isNew = false) {
  const status: OrderStatus = r.ok ? "held" : "needs_action", short = r.shortages.map((x) => x.productId);
  await c.db.update(s.orderItems).set({ status: "open" }).where(and(eq(s.orderItems.orderId, o.id), eq(s.orderItems.status, "unavailable")));
  if (short.length) await c.db.update(s.orderItems).set({ status: "unavailable" }).where(and(eq(s.orderItems.orderId, o.id), inArray(s.orderItems.productId, short), eq(s.orderItems.status, "open")));
  if (r.ok) await c.db.update(s.orders).set({ needsPooling: r.needsPooling }).where(eq(s.orders.id, o.id));
  if (isNew || o.status !== status) await setStatus(c, isNew ? { id: o.id, status: null } : o, status, r.ok ? "Stock is held. Waiting for a rider." : "The lane cannot supply every item right now.");
}

/** Planning must never make placing an order fail, so errors are logged and the order simply waits for the next plan. */
export async function autoPlan(ctx: Ctx, laneId: string, trigger: string, opts?: PlanOptions) {
  // Inside a transaction a failed plan would undo the caller's work, so it waits for the commit.
  if (ctx.inTx) { ctx.after!.push(() => autoPlan(ctx.root!, laneId, trigger, opts)); return null; }
  try {
    const { settings } = await laneRow(ctx, laneId);
    if (settings.autoDispatch || opts?.unfreeze) return await planLane(ctx, laneId, trigger, opts);
  } catch (e) { log("error", "automatic planning failed", { laneId, trigger, error: String(e) }); }
  return null;
}

export async function runDispatch(ctx: AuthedCtx, { params }: H<"dispatch.run">) {
  await requireLaneAdmin(ctx, params.laneId);
  const planId = await planLane(ctx, params.laneId, "manual");
  return { planId, message: planId ? "The lane has a new plan." : "There are no orders waiting to be planned." };
}

/* Views */
export async function assignmentViews(ctx: Ctx, where: { ids?: string[]; laneId?: string; riderId?: string; planId?: string; statuses?: ("assigned" | "started" | "completed" | "superseded" | "cancelled")[]; limit?: number }, viewer: { showCustomers: boolean; shopIds?: string[] }): Promise<View<"AssignmentView">[]> {
  if (where.ids?.length === 0) return [];
  const rows = await ctx.db.select({ a: s.riderAssignments, name: s.userProfiles.name }).from(s.riderAssignments).innerJoin(s.riders, eq(s.riders.id, s.riderAssignments.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId))
    .where(and(where.ids ? inArray(s.riderAssignments.id, where.ids) : undefined, where.laneId ? eq(s.riderAssignments.laneId, where.laneId) : undefined, where.riderId ? eq(s.riderAssignments.riderId, where.riderId) : undefined, where.planId ? eq(s.riderAssignments.planId, where.planId) : undefined, where.statuses ? inArray(s.riderAssignments.status, where.statuses) : undefined)).orderBy(desc(s.riderAssignments.createdAt)).limit(where.limit ?? 50);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.a.id);
  const stops = await ctx.db.select({ st: s.routeStops, shop: s.shops.name, addr: s.shopLocations.address, order: s.orders }).from(s.routeStops).leftJoin(s.shops, eq(s.shops.id, s.routeStops.shopId)).leftJoin(s.shopLocations, eq(s.shopLocations.shopId, s.routeStops.shopId)).leftJoin(s.orders, eq(s.orders.id, s.routeStops.orderId)).where(inArray(s.routeStops.assignmentId, ids)).orderBy(asc(s.routeStops.seq));
  const lines = await ctx.db.select({ asg: s.stockCommits.assignmentId, shopId: s.stockHolds.shopId, orderId: s.stockHolds.orderId, qty: s.stockCommits.qtyMilli, packedAt: s.stockCommits.packedAt, name: s.products.name, unit: s.products.unit, code: s.orders.code }).from(s.stockCommits).innerJoin(s.stockHolds, eq(s.stockHolds.id, s.stockCommits.holdId)).innerJoin(s.products, eq(s.products.id, s.stockHolds.productId)).innerJoin(s.orders, eq(s.orders.id, s.stockHolds.orderId)).where(inArray(s.stockCommits.assignmentId, ids)).orderBy(s.orders.code, s.products.name);
  return rows.map(({ a, name }) => {
    const mine = stops.filter((x) => x.st.assignmentId === a.id);
    return {
      id: a.id, planId: a.planId, laneId: a.laneId, riderId: a.riderId, riderName: name, status: a.status, costMin: a.costMin, createdAt: a.createdAt.toISOString(), startedAt: a.startedAt?.toISOString() ?? null, completedAt: a.completedAt?.toISOString() ?? null, orderCodes: mine.flatMap((x) => (x.order ? [x.order.code] : [])),
      stops: mine.map(({ st, shop, addr, order }) => {
        const see = viewer.showCustomers || (order && viewer.shopIds?.includes(order.originShopId)), coarse = (n: number) => (see || st.kind === "pickup" ? n : Math.round(n * 1000) / 1000);
        return {
          id: st.id, seq: st.seq, kind: st.kind, shopId: st.shopId, orderId: st.orderId, title: st.kind === "pickup" ? shop! : see ? order!.customerName : `Delivery ${order!.code}`, address: st.kind === "pickup" ? addr! : see ? order!.dropAddress : "", lat: coarse(st.lat), lng: coarse(st.lng), etaAt: st.etaAt.toISOString(), doneAt: st.doneAt?.toISOString() ?? null,
          lines: lines.filter((l) => l.asg === a.id && (st.kind === "pickup" ? l.shopId === st.shopId : l.orderId === st.orderId)).map((l) => ({ name: l.name, qtyMilli: l.qty, unit: l.unit, orderCode: l.code, packed: !!l.packedAt })),
        };
      }),
    };
  });
}
export async function currentTrips(ctx: AuthedCtx, { params }: H<"dispatch.current">) { const a = await laneAccess(ctx, params.laneId, ["lane_admin", "shopkeeper"]); return assignmentViews(ctx, { laneId: params.laneId, statuses: ["assigned", "started"] }, { showCustomers: false, shopIds: a.shopIds }); }

async function planSummaries(ctx: Ctx, rows: (typeof s.dispatchPlans.$inferSelect)[]): Promise<View<"PlanSummary">[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id), runs = await ctx.db.select().from(s.solverRuns).where(and(inArray(s.solverRuns.planId, ids), eq(s.solverRuns.strategy, "kiranaq")));
  const trips = await ctx.db.select({ id: s.riderAssignments.planId, n: count() }).from(s.riderAssignments).where(inArray(s.riderAssignments.planId, ids)).groupBy(s.riderAssignments.planId);
  return rows.map((p) => { const r = runs.find((x) => x.planId === p.id); return { id: p.id, createdAt: p.createdAt.toISOString(), trigger: p.trigger, status: p.status, orders: p.orderIds.length, deferred: p.deferredOrderIds.length, trips: trips.find((t) => t.id === p.id)?.n ?? 0, tripsSaved: p.tripsSaved, runtimeMs: r ? r.runtimeMs + r.tripGenMs : null, proven: r?.proven ?? false }; });
}
export async function listPlans(ctx: AuthedCtx, { params, query }: H<"dispatch.plans">) {
  await laneAccess(ctx, params.laneId, ["lane_admin", "shopkeeper"]);
  const rows = await ctx.db.select().from(s.dispatchPlans).where(and(eq(s.dispatchPlans.laneId, params.laneId), query.cursor ? lt(s.dispatchPlans.id, query.cursor) : undefined)).orderBy(desc(s.dispatchPlans.id)).limit(query.limit + 1), page = rows.slice(0, query.limit);
  return { items: await planSummaries(ctx, page), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null };
}
export async function getPlan(ctx: AuthedCtx, { params }: H<"dispatch.plan">): Promise<View<"PlanView">> {
  const p = one(await ctx.db.select().from(s.dispatchPlans).where(eq(s.dispatchPlans.id, params.id)), "That plan"), a = await laneAccess(ctx, p.laneId, ["lane_admin", "shopkeeper"]);
  const strategies = await ctx.db.select().from(s.solverRuns).where(eq(s.solverRuns.planId, p.id)).orderBy(asc(s.solverRuns.createdAt));
  const cand = await ctx.db.select({ t: s.candidateTrips, name: s.userProfiles.name }).from(s.candidateTrips).innerJoin(s.riders, eq(s.riders.id, s.candidateTrips.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId)).where(eq(s.candidateTrips.planId, p.id)).orderBy(asc(s.candidateTrips.rank));
  const orders = p.orderIds.length ? await ctx.db.select({ id: s.orders.id, code: s.orders.code, lat: s.orders.dropLat, lng: s.orders.dropLng, shop: s.orders.originShopId }).from(s.orders).where(inArray(s.orders.id, p.orderIds)) : [], shops = await laneShops(ctx, p.laneId);
  const code = (id: string) => orders.find((o) => o.id === id)?.code ?? "?";
  return {
    ...(await planSummaries(ctx, [p]))[0]!, assignments: await assignmentViews(ctx, { planId: p.id }, { showCustomers: false, shopIds: a.shopIds }), strategies,
    candidates: cand.map(({ t, name }) => ({ rider: name, orders: t.orderIds.map(code), shops: t.shopIds.map((id) => shops.find((x) => x.id === id)?.name ?? "A former member"), costMin: t.costMin, gain: t.gain, chosen: t.chosen })), deferredOrders: p.deferredOrderIds.map(code),
    drops: orders.map((o) => { const near = (n: number) => (a.shopIds.includes(o.shop) ? n : Math.round(n * 1000) / 1000); return { code: o.code, lat: near(o.lat), lng: near(o.lng) }; }), // other shops' customers stay approximate, as in the stops above
  };
}

const benchView = (b: typeof s.solverBenchmarks.$inferSelect) => ({ id: b.id, createdAt: b.createdAt, machine: b.machine, result: b.result as View<"BenchmarkView">["result"] });
export async function benchmark(ctx: AuthedCtx, { body }: H<"dispatch.benchmark">) {
  if (body.orders >= 20 && body.lanes > 5) throw new AppError("validation", "Use at most 5 lanes for 20 or more orders, so the run stays short.");
  const result = runBenchmark({ ...body, rush: body.orders <= 15 });
  return benchView((await ctx.db.insert(s.solverBenchmarks).values({ requestedBy: ctx.user.id, machine: `${cpus()[0]?.model.trim() ?? "unknown CPU"}, Node ${process.version}`, config: body, result }).returning())[0]!);
}
export const benchmarks = async (ctx: AuthedCtx) => (await ctx.db.select().from(s.solverBenchmarks).orderBy(desc(s.solverBenchmarks.createdAt)).limit(12)).map(benchView);
