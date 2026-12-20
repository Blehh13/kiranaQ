import { and, eq, gte, inArray, isNull, schema as s, sql, type SQL } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { isPlatformAdmin, laneAccess, minutesBetween, one, ownShop, type AuthedCtx, type Ctx } from "./context";
import { inventoryItems } from "./inventory";
import { laneRiders, laneRow, laneShops } from "./lanes";
import { balancesFor } from "./money";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const DAY = 86_400_000, IST = 5.5 * 3_600_000;
export const istDay = (d: Date) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const startOfDay = (now: Date) => new Date(Date.parse(`${istDay(now)}T00:00:00Z`) - IST);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (n: number, of: number) => (of ? (100 * n) / of : null);
const quantile = (xs: number[], q: number) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))]! : null; };
const linePaise = (i: { supplyPricePaise: number | null; pricePaise: number; qtyMilli: number }) => Math.round(((i.supplyPricePaise ?? i.pricePaise) * i.qtyMilli) / 1000);

async function scope(ctx: AuthedCtx, laneId: string, days: number) {
  const a = await laneAccess(ctx, laneId, ["lane_admin", "shopkeeper"]), to = ctx.now();
  // Whole days, so "7 days" is today and the six before it.
  return { a, to, from: new Date(startOfDay(to).getTime() - (days - 1) * DAY) };
}
const onTime = (o: { placedAt: Date; deliveredAt: Date | null; promiseMin: number }) => !!o.deliveredAt && minutesBetween(o.placedAt, o.deliveredAt) <= o.promiseMin;

/** Counts cover the lane. Money covers only the shops you own: no one sees a neighbour's takings. */
export async function overview(ctx: AuthedCtx, { query }: H<"analytics.overview">): Promise<View<"Overview">> {
  const { a, from, to } = await scope(ctx, query.laneId, query.days), lane = (await laneRow(ctx, query.laneId)).lane;
  const orders = await ctx.db.select().from(s.orders).where(and(eq(s.orders.laneId, query.laneId), gte(s.orders.placedAt, from)));
  const open = (await ctx.db.select({ status: s.orders.status }).from(s.orders).where(and(eq(s.orders.laneId, query.laneId), inArray(s.orders.status, OPEN_ORDER_STATUSES)))).map((x) => x.status);
  const done = orders.filter((o) => o.status === "delivered"), mine = done.filter((o) => a.shopIds.includes(o.originShopId)), recovered = done.filter((o) => o.needsPooling);
  const trips = await ctx.db.select({ id: s.riderAssignments.id, kind: s.routeStops.kind }).from(s.riderAssignments).innerJoin(s.routeStops, eq(s.routeStops.assignmentId, s.riderAssignments.id)).where(and(eq(s.riderAssignments.laneId, query.laneId), eq(s.riderAssignments.status, "completed"), gte(s.riderAssignments.completedAt, from)));
  const perTrip = new Map<string, { pickup: number; drop: number }>();
  for (const t of trips) { const v = perTrip.get(t.id) ?? { pickup: 0, drop: 0 }; v[t.kind]++; perTrip.set(t.id, v); }
  const iou = a.shopIds.length ? await ctx.db.select({ amt: s.ledgerEntries.amountPaise }).from(s.ledgerEntries).where(and(eq(s.ledgerEntries.laneId, query.laneId), inArray(s.ledgerEntries.status, ["pending", "confirmed"]), sql`(${inArray(s.ledgerEntries.fromShopId, a.shopIds)} or ${inArray(s.ledgerEntries.toShopId, a.shopIds)})`)) : [];
  const settled = a.shopIds.length ? await ctx.db.select({ amt: s.settlements.amountPaise }).from(s.settlements).where(and(eq(s.settlements.laneId, query.laneId), eq(s.settlements.status, "settled"), gte(s.settlements.settledAt, from), sql`(${inArray(s.settlements.fromShopId, a.shopIds)} or ${inArray(s.settlements.toShopId, a.shopIds)})`)) : [];
  const sum = (xs: { amt: number }[]) => xs.reduce((t, x) => t + x.amt, 0), stops = [...perTrip.values()];
  return {
    from: from.toISOString(), to: to.toISOString(), activeOrders: open.length, awaiting: open.filter((x) => x === "held" || x === "needs_action").length, completed: done.length, cancelled: orders.filter((o) => o.status === "cancelled").length,
    avgFulfilmentMin: mean(done.map((o) => minutesBetween(o.placedAt, o.deliveredAt!))), onTimePct: pct(done.filter(onTime).length, done.length), activeShops: (await laneShops(ctx, query.laneId)).filter((x) => x.open).length, availableRiders: (await laneRiders(ctx, query.laneId)).filter((r) => r.available).length,
    trips: stops.length, tripsSaved: stops.reduce((t, x) => t + Math.max(0, x.drop - 1), 0), recoveredOrders: recovered.length, recoveredPaise: recovered.filter((o) => a.shopIds.includes(o.originShopId)).reduce((t, o) => t + o.totalPaise, 0), revenuePaise: mine.reduce((t, o) => t + o.totalPaise, 0),
    pendingIouPaise: sum(iou), pendingIouCount: iou.length, settledPaise: sum(settled), avgPickups: mean(stops.map((x) => x.pickup)), simulated: lane.isDemo,
  };
}

export async function series(ctx: AuthedCtx, { query }: H<"analytics.series">): Promise<View<"SeriesPoint">[]> {
  const { a, from, to } = await scope(ctx, query.laneId, query.days);
  const key = (d: Date) => {
    const day = istDay(d);
    if (query.bucket === "day") return day;
    if (query.bucket === "month") return `${day.slice(0, 7)}-01`;
    const x = new Date(`${day}T00:00:00Z`); // weeks start on Monday
    return new Date(x.getTime() - ((x.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
  };
  const rows = await ctx.db.select().from(s.orders).where(and(eq(s.orders.laneId, query.laneId), gte(s.orders.placedAt, from)));
  const buckets = new Map<string, typeof rows>();
  for (let t = from.getTime(); t <= to.getTime(); t += DAY) buckets.set(key(new Date(t)), []); // days with no orders still show
  for (const o of rows) buckets.get(key(o.placedAt))?.push(o);
  return [...buckets].map(([bucket, os]) => {
    const d = os.filter((o) => o.status === "delivered");
    return { bucket, orders: os.length, delivered: d.length, onTime: d.filter(onTime).length, recovered: d.filter((o) => o.needsPooling).length, revenuePaise: d.filter((o) => a.shopIds.includes(o.originShopId)).reduce((t, o) => t + o.totalPaise, 0), avgMin: mean(d.map((o) => minutesBetween(o.placedAt, o.deliveredAt!))) };
  });
}

export async function breakdown(ctx: AuthedCtx, { query }: H<"analytics.breakdown">): Promise<View<"Breakdown">> {
  const { a, from } = await scope(ctx, query.laneId, query.days), L = query.laneId;
  const items = await ctx.db.select({ i: s.orderItems, name: s.products.name, unit: s.products.unit }).from(s.orderItems).innerJoin(s.orders, eq(s.orders.id, s.orderItems.orderId)).innerJoin(s.products, eq(s.products.id, s.orderItems.productId)).where(and(eq(s.orders.laneId, L), gte(s.orders.placedAt, from), sql`${s.orderItems.status} <> 'removed'`, sql`${s.orders.status} <> 'cancelled'`));
  const shops = (await laneShops(ctx, L)).map((x) => ({ ...x, mine: a.shopIds.includes(x.id) })).filter((x) => x.mine || a.isAdmin);
  const demand = new Map<string, { product: string; unit: (typeof items)[number]["unit"]; qtyMilli: number; ids: Set<string> }>();
  for (const { i, name, unit } of items) { const d = demand.get(i.productId) ?? { product: name, unit, qtyMilli: 0, ids: new Set<string>() }; d.qtyMilli += i.qtyMilli; d.ids.add(i.orderId); demand.set(i.productId, d); }
  const trips = await ctx.db.select().from(s.riderAssignments).where(and(eq(s.riderAssignments.laneId, L), eq(s.riderAssignments.status, "completed"), gte(s.riderAssignments.completedAt, from)));
  const drops = await ctx.db.select({ rider: s.deliveryProofs.riderId, o: s.orders }).from(s.deliveryProofs).innerJoin(s.orders, eq(s.orders.id, s.deliveryProofs.orderId)).where(and(eq(s.deliveryProofs.laneId, L), gte(s.orders.placedAt, from)));
  const riders = (await laneRiders(ctx, L)).map((r) => {
    const t = trips.filter((x) => x.riderId === r.id), d = drops.filter((x) => x.rider === r.id), days = new Map<string, { a: number; b: number; busy: number }>();
    for (const x of t) { const k = istDay(x.startedAt!), s0 = x.startedAt!.getTime(), e0 = x.completedAt!.getTime(), v = days.get(k) ?? { a: s0, b: e0, busy: 0 }; days.set(k, { a: Math.min(v.a, s0), b: Math.max(v.b, e0), busy: v.busy + e0 - s0 }); }
    const span = [...days.values()].reduce((n, v) => n + v.b - v.a, 0);
    // Busy share of the time between a rider's first start and last delivery each day.
    return { name: r.name, trips: t.length, deliveries: d.length, onTimePct: pct(d.filter((x) => onTime(x.o)).length, d.length), busyPct: t.length > 1 && span > 0 ? pct([...days.values()].reduce((n, v) => n + v.busy, 0), span) : null };
  });
  const runs = await ctx.db.select().from(s.solverRuns).where(and(eq(s.solverRuns.laneId, L), gte(s.solverRuns.createdAt, from)));
  const solver = [...new Set(runs.map((r) => r.strategy))].sort().map((strategy) => { const r = runs.filter((x) => x.strategy === strategy); return { strategy, runs: r.length, avgTrips: mean(r.map((x) => x.trips))!, avgLate: mean(r.map((x) => x.late))!, avgGapPct: mean(r.flatMap((x) => (x.gapPct === null ? [] : [x.gapPct]))), avgRuntimeMs: mean(r.map((x) => x.runtimeMs))!, avgDeliveryMin: mean(r.flatMap((x) => (x.avgDeliveryMin === null ? [] : [x.avgDeliveryMin]))) }; });
  const members = (await ctx.db.select({ id: s.laneMembers.userId }).from(s.laneMembers).where(and(eq(s.laneMembers.laneId, L), isNull(s.laneMembers.removedAt)))).map((m) => m.id);
  const env = await ctx.db.select({ ms: s.orderEnvelopes.parseMs, review: s.orderEnvelopes.needsReview }).from(s.orderEnvelopes).where(and(eq(s.orderEnvelopes.laneId, L), gte(s.orderEnvelopes.createdAt, from)));
  const usage = members.length ? await ctx.db.select().from(s.aiUsageLogs).where(and(inArray(s.aiUsageLogs.userId, members), gte(s.aiUsageLogs.createdAt, from))) : [];
  const tools = members.length ? one(await ctx.db.select({ n: sql<number>`count(*)::int` }).from(s.aiToolCalls).where(and(inArray(s.aiToolCalls.userId, members), gte(s.aiToolCalls.createdAt, from)))).n : 0;
  const sync = members.length ? await ctx.db.select().from(s.syncEvents).where(and(inArray(s.syncEvents.userId, members), gte(s.syncEvents.receivedAt, from))) : [];
  return {
    shops: shops.map((x) => { const own = items.filter((i) => i.i.shopId === x.id); return { name: x.name, mine: x.mine, orders: new Set(own.map((i) => i.i.orderId)).size, suppliedPaise: x.mine ? own.reduce((t, { i }) => t + linePaise(i), 0) : null }; }),
    riders, solver, demand: [...demand.values()].sort((x, y) => y.ids.size - x.ids.size).slice(0, 10).map((d) => ({ product: d.product, unit: d.unit, qtyMilli: d.qtyMilli, orders: d.ids.size })),
    ai: { parses: env.length, avgParseMs: mean(env.map((e) => e.ms)), p95ParseMs: quantile(env.map((e) => e.ms), 0.95), reviewPct: pct(env.filter((e) => e.review).length, env.length), llmCalls: usage.length, llmTokens: usage.reduce((t, u) => t + u.inputTokens + u.outputTokens, 0), llmFailures: usage.filter((u) => !u.ok).length, toolCalls: tools },
    offline: { events: sync.length, applied: sync.filter((e) => e.result === "applied").length, conflicts: sync.filter((e) => e.result === "conflict").length, rejected: sync.filter((e) => e.result === "rejected").length, avgDelaySec: mean(sync.map((e) => Math.max(0, (e.receivedAt.getTime() - e.occurredAt.getTime()) / 1000))) },
  };
}

export async function compareLanes(ctx: AuthedCtx, { query }: H<"analytics.lanes">) {
  const from = new Date(startOfDay(ctx.now()).getTime() - (query.days - 1) * DAY);
  const lanes = isPlatformAdmin(ctx) ? await ctx.db.select({ id: s.lanes.id, name: s.lanes.name }).from(s.lanes).where(and(isNull(s.lanes.deletedAt), isNull(s.lanes.demoExpiresAt))).limit(50)
    : await ctx.db.selectDistinct({ id: s.lanes.id, name: s.lanes.name }).from(s.lanes).innerJoin(s.laneMembers, eq(s.laneMembers.laneId, s.lanes.id)).where(and(eq(s.laneMembers.userId, ctx.user.id), isNull(s.laneMembers.removedAt), isNull(s.lanes.deletedAt), inArray(s.laneMembers.role, ["lane_admin", "shopkeeper"])));
  const rows = lanes.length ? await ctx.db.select().from(s.orders).where(and(inArray(s.orders.laneId, lanes.map((l) => l.id)), gte(s.orders.placedAt, from))) : [];
  return lanes.map((l) => { const o = rows.filter((r) => r.laneId === l.id), d = o.filter((r) => r.status === "delivered"); return { laneId: l.id, name: l.name, orders: o.length, delivered: d.length, onTimePct: pct(d.filter(onTime).length, d.length), avgMin: mean(d.map((x) => minutesBetween(x.placedAt, x.deliveredAt!))) }; });
}
export async function apiLatency(ctx: Ctx, { query }: H<"analytics.api">) {
  const ms = s.auditLogs.ms, q = (p: number): SQL<number> => sql<number>`(percentile_cont(${sql.raw(String(p))}) within group (order by ${ms}))::float8`;
  return ctx.db.select({ action: s.auditLogs.action, calls: sql<number>`count(*)::int`, p50: q(0.5), p95: q(0.95), failures: sql<number>`(count(*) filter (where not ${s.auditLogs.ok}))::int` }).from(s.auditLogs).where(and(gte(s.auditLogs.createdAt, new Date(ctx.now().getTime() - query.days * DAY)), sql`${ms} is not null`)).groupBy(s.auditLogs.action).orderBy(sql`count(*) desc`).limit(60);
}

export async function shopHome(ctx: AuthedCtx, { params }: H<"shops.home">): Promise<View<"ShopHome">> {
  const shop = await ownShop(ctx, params.id), day = startOfDay(ctx.now()), inv = await inventoryItems(ctx, { shopId: shop.id });
  const taken = await ctx.db.select({ id: s.orders.id }).from(s.orders).where(and(eq(s.orders.originShopId, shop.id), gte(s.orders.placedAt, day)));
  const supplied = await ctx.db.select({ i: s.orderItems }).from(s.orderItems).innerJoin(s.orders, eq(s.orders.id, s.orderItems.orderId)).where(and(eq(s.orderItems.shopId, shop.id), eq(s.orderItems.status, "picked"), gte(s.orders.placedAt, day)));
  const pending = one(await ctx.db.select({ n: sql<number>`count(distinct ${s.stockCommits.assignmentId})::int` }).from(s.stockCommits).innerJoin(s.stockHolds, eq(s.stockHolds.id, s.stockCommits.holdId)).where(and(eq(s.stockHolds.shopId, shop.id), eq(s.stockHolds.status, "committed")))).n;
  const laneId = (await ctx.db.select({ l: s.laneMembers.laneId }).from(s.laneMembers).where(and(eq(s.laneMembers.shopId, shop.id), isNull(s.laneMembers.removedAt))))[0]?.l, bal = laneId ? (await balancesFor(ctx, laneId, [shop.id])).map((b) => b.pendingPaise + b.confirmedPaise) : [];
  const unsigned = one(await ctx.db.select({ n: sql<number>`count(*)::int` }).from(s.ledgerEntries).where(and(eq(s.ledgerEntries.status, "pending"), sql`(${s.ledgerEntries.fromShopId} = ${shop.id} or ${s.ledgerEntries.toShopId} = ${shop.id})`, sql`not exists (select 1 from ledger_signatures g where g.entry_id = ${s.ledgerEntries.id} and g.shop_id = ${shop.id})`))).n;
  const free = (i: (typeof inv)[number]) => i.onHandMilli - i.heldMilli;
  return {
    shopId: shop.id, todayOrders: taken.length, pendingPickups: pending, products: inv.length, lowStock: inv.filter((i) => i.low && free(i) > 0).length, outOfStock: inv.filter((i) => free(i) <= 0).length, stockValuePaise: inv.reduce((t, i) => t + Math.round((i.pricePaise * i.onHandMilli) / 1000), 0),
    suppliedOrders: new Set(supplied.map((x) => x.i.orderId)).size, earningsPaise: supplied.reduce((t, { i }) => t + linePaise(i), 0), owedPaise: bal.filter((x) => x > 0).reduce((t, x) => t + x, 0), receivablePaise: bal.filter((x) => x < 0).reduce((t, x) => t - x, 0), unsigned,
  };
}
