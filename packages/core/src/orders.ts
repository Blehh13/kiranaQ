import { and, asc, desc, eq, ilike, inArray, isNull, lt, or, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, haversineM, isLoose, lineTotalPaise, OPEN_ORDER_STATUSES, type OrderStatus } from "@kiranaq/shared";
import { upiIntent } from "@kiranaq/ledger";
import { addMinutes, emit, laneAccess, minutesBetween, notify, one, tx, type AuthedCtx, type Ctx, lockLane } from "./context";
import { laneCatalogue, lanePrices, understand } from "./inventory";
import { laneRow, laneShops } from "./lanes";
import { applyFind, autoPlan, unplan } from "./plan";
import { findForOrder, liveHolds, releaseHolds } from "./stock";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
type Order = typeof s.orders.$inferSelect;
const MAX_DROP_M = 3000;

/** Moves an order on and records it. A null message changes the status without a timeline entry. */
export async function setStatus(c: Ctx, o: { id: string; status: OrderStatus | null }, to: OrderStatus, message: string | null, data: Record<string, unknown> = {}, simulated = false) {
  if (o.status !== to) await c.db.insert(s.orderStatusHistory).values({ orderId: o.id, from: o.status, to, byUserId: c.user?.id });
  await c.db.update(s.orders).set({ status: to, ...(to === "delivered" ? { deliveredAt: c.now() } : to === "cancelled" ? { cancelledAt: c.now() } : {}) }).where(eq(s.orders.id, o.id));
  if (message) await c.db.insert(s.orderEvents).values({ orderId: o.id, type: to, message, data, simulated, createdAt: c.now() });
  o.status = to;
}

export async function parse(ctx: AuthedCtx, { body }: H<"orders.parse">) {
  await laneAccess(ctx, body.laneId);
  const t0 = performance.now(), parsed = await understand(ctx, body.text, await laneCatalogue(ctx, body.laneId), { useAi: body.useAi, userId: ctx.user.id }), ms = performance.now() - t0;
  const env = (await ctx.db.insert(s.orderEnvelopes).values({ laneId: body.laneId, userId: ctx.user.id, channel: body.channel, rawText: body.text, lang: parsed.lang, parser: parsed.parser, parsed: parsed.lines, confidence: parsed.confidence, needsReview: parsed.needsReview, parseMs: ms, createdAt: ctx.now() }).returning())[0]!;
  return { ...parsed, ms, envelopeId: env.id };
}

export async function create(ctx: AuthedCtx, { body }: H<"orders.create">): Promise<View<"OrderView">> {
  const a = await laneAccess(ctx, body.laneId), staff = a.roles.includes("shopkeeper"), { lane, settings } = await laneRow(ctx, body.laneId), shops = await laneShops(ctx, body.laneId);
  if (haversineM(lane, body.drop) > MAX_DROP_M) throw new AppError("validation", "That address is more than 3 km from this lane, which is too far to deliver.");
  const originShopId = body.originShopId ?? (staff ? a.shopIds[0] : undefined) ?? lane.hubShopId ?? shops[0]?.id;
  if (!originShopId || !shops.some((x) => x.id === originShopId)) throw new AppError("validation", "Choose a shop in this lane to take the order.");
  // A shopkeeper may take an order for a walk-in or caller. Everyone else orders as themselves.
  const counter = staff && a.shopIds.includes(originShopId) && !!body.customerName;
  const prof = one(await ctx.db.select({ name: s.userProfiles.name }).from(s.userProfiles).where(eq(s.userProfiles.userId, ctx.user.id)));
  const want = new Map<string, number>();
  for (const i of body.items) want.set(i.productId, (want.get(i.productId) ?? 0) + i.qtyMilli);

  const id = await tx(ctx, async (c) => {
    await lockLane(c, lane.id); // one order code at a time, and a stable view of stock
    const prods = await c.db.select().from(s.products).where(and(inArray(s.products.id, [...want.keys()]), isNull(s.products.deletedAt)));
    if (prods.length !== want.size) throw new AppError("validation", "One of these products is no longer sold. Refresh and try again.");
    for (const p of prods) {
      if (p.ownerShopId && !shops.some((x) => x.id === p.ownerShopId)) throw new AppError("validation", "One of these products is not sold in this lane.");
      if (!isLoose(p.unit) && want.get(p.id)! % 1000) throw new AppError("validation", `${p.name} is sold whole. Choose a whole number.`);
    }
    const next = one(await c.db.select({ n: sql<number>`coalesce(max(substring(${s.orders.code} from 4)::int) filter (where ${s.orders.code} ~ '^KQ-[0-9]+$'), 100) + 1` /* codes made offline hold a letter */ }).from(s.orders).where(eq(s.orders.laneId, lane.id))).n;
    const o = (await c.db.insert(s.orders).values({ code: `KQ-${next}`, laneId: lane.id, customerId: counter ? null : ctx.user.id, customerName: counter ? body.customerName! : prof.name, originShopId, channel: counter ? "counter" : body.channel, status: "held", dropLat: body.drop.lat, dropLng: body.drop.lng, dropAddress: body.drop.address, note: body.note, promiseMin: settings.promiseMin, placedAt: c.now() }).returning())[0]!;
    // The price is fixed here, at the highest current price among shops that can supply the item.
    const prices = await lanePrices(c, lane.id, [...want.keys()]);
    const lines = [...want].map(([productId, qtyMilli]) => { const pricePaise = prices.get(productId) ?? prods.find((p) => p.id === productId)!.mrpPaise ?? 0; return { orderId: o.id, productId, qtyMilli, pricePaise, totalPaise: lineTotalPaise(pricePaise, qtyMilli) }; });
    await c.db.insert(s.orderItems).values(lines);
    await c.db.update(s.orders).set({ totalPaise: lines.reduce((t, l) => t + l.totalPaise, 0) }).where(eq(s.orders.id, o.id));
    if (body.envelopeId) await c.db.update(s.orderEnvelopes).set({ orderId: o.id }).where(and(eq(s.orderEnvelopes.id, body.envelopeId), eq(s.orderEnvelopes.userId, c.user.id)));
    await c.db.insert(s.orderEvents).values({ orderId: o.id, type: "placed", message: "Order placed.", createdAt: c.now() });
    await applyFind(c, o, await findForOrder(c, { laneId: lane.id, orderId: o.id, items: lines, promiseMin: o.promiseMin }), true);
    await emit(c, lane.id, "order.created", [`user:${o.customerId}`, `shop:${originShopId}`, "admin"], { orderId: o.id, code: o.code });
    await notify(c, [shops.find((x) => x.id === originShopId)!.ownerId].filter((u) => u !== c.user.id), { type: "order", title: `New order ${o.code}`, body: `${lines.length} item${lines.length > 1 ? "s" : ""} for ${o.customerName}.`, href: `/app/orders/${o.id}` });
    return o.id;
  });
  await autoPlan(ctx, lane.id, "new_order", { orderId: id });
  return view(ctx, id);
}

/* Who may see what. Customer details go to the customer, the shop that took the order and the rider carrying it. */
export interface Sight { order: Order; isCustomer: boolean; isOrigin: boolean; isRider: boolean; isAdmin: boolean; shopIds: string[] }
export async function sight(ctx: AuthedCtx, id: string): Promise<Sight> {
  const order = one(await ctx.db.select().from(s.orders).where(eq(s.orders.id, id)), "That order"), a = await laneAccess(ctx, order.laneId);
  const isCustomer = order.customerId === ctx.user.id, isOrigin = a.shopIds.includes(order.originShopId);
  const rider = (await ctx.db.select({ u: s.riders.userId }).from(s.orderAssignments).innerJoin(s.riderAssignments, eq(s.riderAssignments.id, s.orderAssignments.assignmentId)).innerJoin(s.riders, eq(s.riders.id, s.riderAssignments.riderId)).where(and(eq(s.orderAssignments.orderId, id), eq(s.orderAssignments.active, true))))[0];
  const isRider = rider?.u === ctx.user.id;
  if (!isCustomer && !isOrigin && !isRider && !a.isAdmin) throw new AppError("not_found", "That order was not found.");
  return { order, isCustomer, isOrigin, isRider, isAdmin: a.isAdmin, shopIds: a.shopIds };
}

async function riderOf(ctx: Ctx, ids: string[]) {
  return ids.length ? ctx.db.select({ orderId: s.orderAssignments.orderId, id: s.riders.id, name: s.userProfiles.name, lat: s.riders.lat, lng: s.riders.lng, at: s.riders.locationAt, status: s.riderAssignments.status }).from(s.orderAssignments).innerJoin(s.riderAssignments, eq(s.riderAssignments.id, s.orderAssignments.assignmentId)).innerJoin(s.riders, eq(s.riders.id, s.riderAssignments.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId)).where(and(inArray(s.orderAssignments.orderId, ids), eq(s.orderAssignments.active, true))) : [];
}
export function isAtRisk(o: Pick<Order, "status" | "placedAt" | "promiseMin" | "etaAt">, now: Date): boolean {
  if (!OPEN_ORDER_STATUSES.includes(o.status)) return false;
  const due = addMinutes(o.placedAt, o.promiseMin);
  return o.etaAt ? o.etaAt > due || now > due : minutesBetween(o.placedAt, now) > o.promiseMin * 0.5;
}
export async function summaries(ctx: Ctx, rows: Order[], showName: (o: Order) => boolean): Promise<View<"OrderSummary">[]> {
  const ids = rows.map((r) => r.id);
  if (!ids.length) return [];
  const shops = await ctx.db.select({ id: s.shops.id, name: s.shops.name }).from(s.shops).where(inArray(s.shops.id, [...new Set(rows.map((r) => r.originShopId))])), riders = await riderOf(ctx, ids);
  const counts = await ctx.db.select({ id: s.orderItems.orderId, n: sql<number>`count(*)::int` }).from(s.orderItems).where(and(inArray(s.orderItems.orderId, ids), sql`${s.orderItems.status} <> 'removed'`)).groupBy(s.orderItems.orderId);
  return rows.map((o) => ({ id: o.id, code: o.code, laneId: o.laneId, status: o.status, channel: o.channel, customerName: showName(o) ? o.customerName : null, originShopId: o.originShopId, originShop: shops.find((x) => x.id === o.originShopId)?.name ?? "", itemCount: counts.find((x) => x.id === o.id)?.n ?? 0, totalPaise: o.totalPaise, priority: o.priority, promiseMin: o.promiseMin, placedAt: o.placedAt.toISOString(), etaAt: o.etaAt?.toISOString() ?? null, deliveredAt: o.deliveredAt?.toISOString() ?? null, riderName: riders.find((x) => x.orderId === o.id)?.name ?? null, needsPooling: o.needsPooling, atRisk: isAtRisk(o, ctx.now()) }));
}
export async function list(ctx: AuthedCtx, { query }: H<"orders.list">) {
  const mine = eq(s.orders.customerId, ctx.user.id);
  let scope = mine, shopIds: string[] = [];
  if (query.laneId && !query.mine) {
    const a = await laneAccess(ctx, query.laneId); shopIds = a.shopIds;
    scope = (a.isAdmin ? eq(s.orders.laneId, query.laneId) : and(eq(s.orders.laneId, query.laneId), shopIds.length ? or(mine, inArray(s.orders.originShopId, shopIds)) : mine))!;
  }
  const rows = await ctx.db.select().from(s.orders).where(and(scope, query.status ? eq(s.orders.status, query.status) : query.open === true ? inArray(s.orders.status, OPEN_ORDER_STATUSES) : query.open === false ? inArray(s.orders.status, ["delivered", "cancelled"]) : undefined, query.cursor ? lt(s.orders.id, query.cursor) : undefined, query.q ? ilike(s.orders.code, `%${query.q.replace(/[%_]/g, "")}%`) : undefined)).orderBy(desc(s.orders.id)).limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  return { items: await summaries(ctx, page, (o) => o.customerId === ctx.user.id || shopIds.includes(o.originShopId)), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null };
}

export async function view(ctx: AuthedCtx, id: string): Promise<View<"OrderView">> {
  const v = await sight(ctx, id), { order: o } = v, personal = v.isCustomer || v.isOrigin || (v.isRider && o.status !== "delivered");
  const [summary] = await summaries(ctx, [o], () => personal), rider = (await riderOf(ctx, [id]))[0], shops = await laneShops(ctx, o.laneId);
  const items = await ctx.db.select({ i: s.orderItems, p: s.products }).from(s.orderItems).innerJoin(s.products, eq(s.products.id, s.orderItems.productId)).where(eq(s.orderItems.orderId, id)).orderBy(asc(s.orderItems.id));
  const events = await ctx.db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, id)).orderBy(asc(s.orderEvents.createdAt), asc(s.orderEvents.id));
  const proof = (await ctx.db.select({ id: s.deliveryProofs.id }).from(s.deliveryProofs).where(eq(s.deliveryProofs.orderId, id)))[0], dispute = (await ctx.db.select().from(s.deliveryDisputes).where(eq(s.deliveryDisputes.orderId, id)).orderBy(desc(s.deliveryDisputes.createdAt)))[0];
  // While the customer decides about a short line, show the most any one shop can give, capped at what they asked for.
  const short = items.filter((x) => x.i.status === "unavailable"), avail = new Map<string, number>();
  if (short.length && o.status === "needs_action") {
    const lastOffers = await ctx.db.select({ items: s.stockOffers.items }).from(s.stockOffers).innerJoin(s.stockQueries, eq(s.stockQueries.id, s.stockOffers.queryId)).where(and(eq(s.stockQueries.orderId, id), eq(s.stockQueries.createdAt, sql`(select max(q.created_at) from stock_queries q where q.order_id = ${id})`)));
    for (const { items: off } of lastOffers) for (const x of off) avail.set(x.productId, Math.max(avail.get(x.productId) ?? 0, x.qtyMilli));
  }
  const moving = o.status === "picking" || o.status === "on_the_way", canAct = v.isCustomer || v.isOrigin;
  return {
    ...summary!, dropAddress: personal ? o.dropAddress : null, drop: personal ? { lat: o.dropLat, lng: o.dropLng } : null, note: personal ? o.note : null, paymentStatus: o.paymentStatus,
    items: items.map(({ i, p }) => ({ id: i.id, productId: p.id, name: p.name, size: p.size, unit: p.unit, qtyMilli: i.qtyMilli, pricePaise: i.pricePaise, totalPaise: i.totalPaise, shopName: shops.find((x) => x.id === i.shopId)?.name ?? null, status: i.status, availableMilli: i.status === "unavailable" ? (avail.get(p.id) ?? 0) : null })),
    shops: shops.filter((x) => items.some(({ i }) => i.shopId === x.id)).map(({ id: sid, name, lat, lng }) => ({ id: sid, name, lat, lng })),
    rider: rider ? { id: rider.id, name: rider.name, lat: moving ? rider.lat : null, lng: moving ? rider.lng : null, locationAt: moving ? (rider.at?.toISOString() ?? null) : null } : null,
    timeline: events.map((e) => ({ type: e.type, message: e.message, simulated: e.simulated, at: e.createdAt.toISOString() })), proofId: proof?.id ?? null, disputeStatus: dispute?.status ?? null,
    can: { cancel: canAct && ["needs_action", "held", "planned"].includes(o.status), resolve: canAct && o.status === "needs_action", pay: v.isCustomer && o.paymentStatus === "unpaid" && !["needs_action", "cancelled"].includes(o.status) && !!shops.find((x) => x.id === o.originShopId)?.upiId, confirmPayment: v.isOrigin && o.paymentStatus !== "confirmed" && o.status !== "cancelled", dispute: v.isCustomer && o.status === "delivered" && dispute?.status !== "open", prioritise: (v.isOrigin || v.isAdmin) && ["held", "planned"].includes(o.status) },
  };
}
export const get = (ctx: AuthedCtx, { params }: H<"orders.get">) => view(ctx, params.id);

export async function cancel(ctx: AuthedCtx, { params }: H<"orders.cancel">) {
  const v = await sight(ctx, params.id);
  if (!v.isCustomer && !v.isOrigin) throw new AppError("forbidden", "Only the customer or the shop that took the order can cancel it.");
  const others = await tx(ctx, async (c) => {
    await lockLane(c, v.order.laneId);
    const o = one(await c.db.select().from(s.orders).where(eq(s.orders.id, params.id)));
    if (!["needs_action", "held", "planned"].includes(o.status)) throw new AppError("conflict", o.status === "cancelled" ? "This order is already cancelled." : "The rider has already started this trip, so the order cannot be cancelled.");
    const link = (await c.db.select().from(s.orderAssignments).where(and(eq(s.orderAssignments.orderId, o.id), eq(s.orderAssignments.active, true))))[0];
    let rest: string[] = [];
    if (link) { // the rest of that trip goes back to waiting and is planned again
      rest = (await c.db.select({ id: s.orderAssignments.orderId }).from(s.orderAssignments).where(and(eq(s.orderAssignments.assignmentId, link.assignmentId), eq(s.orderAssignments.active, true)))).map((r) => r.id).filter((x) => x !== o.id);
      await unplan(c, [link.assignmentId], "cancelled");
      if (rest.length) await c.db.update(s.orders).set({ status: "held", etaAt: null }).where(inArray(s.orders.id, rest));
    }
    await releaseHolds(c, await liveHolds(c, [o.id]), "cancelled");
    await setStatus(c, o, "cancelled", v.isCustomer ? "Cancelled by the customer." : "Cancelled by the shop.");
    await notify(c, [v.isCustomer ? (await c.db.select({ u: s.shops.ownerId }).from(s.shops).where(eq(s.shops.id, o.originShopId)))[0]?.u : o.customerId], { type: "order", title: `Order ${o.code} was cancelled`, body: "Held stock has been released.", href: `/app/orders/${o.id}` });
    await emit(c, o.laneId, "order.updated", [`user:${o.customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id });
    return rest;
  });
  await autoPlan(ctx, v.order.laneId, others.length ? "order_cancelled" : "stock_released");
  return view(ctx, params.id);
}

export async function resolve(ctx: AuthedCtx, { params, body }: H<"orders.resolve">) {
  const v = await sight(ctx, params.id);
  if (!v.isCustomer && !v.isOrigin) throw new AppError("forbidden", "Only the customer or the shop that took the order can change it.");
  await tx(ctx, async (c) => {
    await lockLane(c, v.order.laneId);
    const o = one(await c.db.select().from(s.orders).where(eq(s.orders.id, params.id)));
    if (o.status !== "needs_action") throw new AppError("conflict", "This order does not need changes any more.");
    const rows = await c.db.select({ i: s.orderItems, unit: s.products.unit, name: s.products.name }).from(s.orderItems).innerJoin(s.products, eq(s.products.id, s.orderItems.productId)).where(eq(s.orderItems.orderId, o.id));
    for (const ch of body.items) {
      const r = rows.find((x) => x.i.id === ch.orderItemId);
      if (!r || r.i.status === "removed") throw new AppError("validation", "One of these items is not in the order.");
      if (ch.qtyMilli > r.i.qtyMilli) throw new AppError("validation", "You can only reduce or remove items here. Place a new order to add more.");
      if (!isLoose(r.unit) && ch.qtyMilli % 1000) throw new AppError("validation", `${r.name} is sold whole.`);
      if (ch.qtyMilli === 0) { await c.db.update(s.orderItems).set({ status: "removed" }).where(eq(s.orderItems.id, r.i.id)); r.i.status = "removed"; }
      else { r.i.qtyMilli = ch.qtyMilli; r.i.totalPaise = lineTotalPaise(r.i.pricePaise, ch.qtyMilli); await c.db.update(s.orderItems).set({ qtyMilli: r.i.qtyMilli, totalPaise: r.i.totalPaise }).where(eq(s.orderItems.id, r.i.id)); }
    }
    const left = rows.filter((r) => r.i.status !== "removed").map((r) => r.i);
    if (!left.length) throw new AppError("validation", "Nothing is left in the order. Cancel it instead.");
    await c.db.update(s.orders).set({ totalPaise: left.reduce((t, l) => t + l.totalPaise, 0) }).where(eq(s.orders.id, o.id));
    await releaseHolds(c, await liveHolds(c, [o.id]), "replanned");
    await applyFind(c, o, await findForOrder(c, { laneId: o.laneId, orderId: o.id, items: left, promiseMin: o.promiseMin }));
    await emit(c, o.laneId, "order.updated", [`user:${o.customerId}`, `shop:${o.originShopId}`, "admin"], { orderId: o.id });
  });
  await autoPlan(ctx, v.order.laneId, "order_changed");
  return view(ctx, params.id);
}

export async function prioritise(ctx: AuthedCtx, { params, body }: H<"orders.priority">) {
  const v = await sight(ctx, params.id);
  if (!v.isOrigin && !v.isAdmin) throw new AppError("forbidden", "Only the shop that took the order or the lane admin can do that.");
  if (!["held", "planned", "needs_action"].includes(v.order.status)) throw new AppError("conflict", "The rider has already left with this order.");
  await ctx.db.update(s.orders).set({ priority: body.priority }).where(eq(s.orders.id, params.id));
  await autoPlan(ctx, v.order.laneId, "priority_changed");
  return view(ctx, params.id);
}

/* Customer to shop payment. The money moves in the customer's own UPI app; we only make the link and record what people confirm. */
export async function pay(ctx: AuthedCtx, { params }: H<"orders.pay">) {
  const v = await sight(ctx, params.id), o = v.order;
  if (!v.isCustomer) throw new AppError("forbidden", "Only the customer can pay for this order.");
  if (o.paymentStatus === "confirmed") throw new AppError("conflict", "This order is already paid.");
  if (["needs_action", "cancelled"].includes(o.status)) throw new AppError("conflict", "This order is not ready for payment.");
  const shop = one(await ctx.db.select().from(s.shops).where(eq(s.shops.id, o.originShopId)));
  if (!shop.upiId) throw new AppError("not_configured", "This shop has not added a UPI ID yet. Please pay in cash.");
  const prior = (await ctx.db.select().from(s.paymentIntents).where(and(eq(s.paymentIntents.orderId, o.id), eq(s.paymentIntents.amountPaise, o.totalPaise), eq(s.paymentIntents.payeeUpi, shop.upiId))))[0];
  if (prior) return prior;
  const note = `KiranaQ ${o.code}`, uri = upiIntent({ payeeUpi: shop.upiId, payeeName: shop.name, amountPaise: o.totalPaise, note, reference: o.id });
  return (await ctx.db.insert(s.paymentIntents).values({ kind: "order", orderId: o.id, payeeUpi: shop.upiId, payeeName: shop.name, amountPaise: o.totalPaise, note, uri }).returning())[0]!;
}
export async function reportPaid(ctx: AuthedCtx, { params, body }: H<"orders.reportPaid">) {
  const v = await sight(ctx, params.id);
  if (!v.isCustomer) throw new AppError("forbidden", "Only the customer can do that.");
  if (v.order.paymentStatus === "unpaid" && v.order.status !== "cancelled") await tx(ctx, async (c) => {
    await c.db.update(s.orders).set({ paymentStatus: "reported" }).where(eq(s.orders.id, v.order.id));
    await c.db.update(s.paymentIntents).set({ status: "reported", reference: body.reference }).where(eq(s.paymentIntents.orderId, v.order.id));
    await notify(c, [(await c.db.select({ u: s.shops.ownerId }).from(s.shops).where(eq(s.shops.id, v.order.originShopId)))[0]?.u], { type: "payment", title: `${v.order.code}: customer says they paid`, body: "Check your UPI app, then confirm.", href: `/app/orders/${v.order.id}` });
    await emit(c, v.order.laneId, "order.updated", [`user:${v.order.customerId}`, `shop:${v.order.originShopId}`], { orderId: v.order.id });
  });
  return view(ctx, params.id);
}
export async function confirmPaid(ctx: AuthedCtx, { params }: H<"orders.confirmPaid">) {
  const v = await sight(ctx, params.id);
  if (!v.isOrigin) throw new AppError("forbidden", "Only the shop that took the order can confirm payment.");
  await ctx.db.update(s.orders).set({ paymentStatus: "confirmed" }).where(eq(s.orders.id, v.order.id));
  await ctx.db.update(s.paymentIntents).set({ status: "confirmed" }).where(eq(s.paymentIntents.orderId, v.order.id));
  await emit(ctx, v.order.laneId, "order.updated", [`user:${v.order.customerId}`, `shop:${v.order.originShopId}`], { orderId: v.order.id });
  return view(ctx, params.id);
}
