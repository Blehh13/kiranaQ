import { and, asc, desc, eq, gt, inArray, lt, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs } from "@kiranaq/api-client";
import { capOffer, HOLD_TTL_MS } from "@kiranaq/shared";
import { addMinutes, emit, ownShop, type AuthedCtx, type Ctx } from "./context";
import { laneShops } from "./lanes";

type Hold = typeof s.stockHolds.$inferSelect;
type Reason = (typeof s.stockReleases.$inferInsert)["reason"];

/** RELEASE: gives held stock back to the shop that offered it. */
export async function releaseHolds(c: Ctx, holds: Hold[], reason: Reason) {
  const live = holds.filter((h) => h.status === "active" || h.status === "committed");
  if (!live.length) return;
  // The status check inside the update means two callers can never release the same hold twice.
  const done = await c.db.update(s.stockHolds).set({ status: reason === "expired" ? "expired" : "released" }).where(and(inArray(s.stockHolds.id, live.map((h) => h.id)), inArray(s.stockHolds.status, ["active", "committed"]))).returning();
  const back = new Map<string, number>();
  for (const h of done) back.set(h.shopProductId, (back.get(h.shopProductId) ?? 0) + h.qtyMilli);
  for (const [id, q] of [...back].sort(([a], [b]) => (a < b ? -1 : 1))) await c.db.update(s.inventory).set({ heldMilli: sql`${s.inventory.heldMilli} - ${q}` }).where(eq(s.inventory.shopProductId, id));
  if (done.length) await c.db.insert(s.stockReleases).values(done.map((h) => ({ holdId: h.id, qtyMilli: h.qtyMilli, reason })));
}
/** Holds lapse after three minutes. Every plan and query sweeps them first, so no timer has to be trusted. */
export async function expireHolds(c: Ctx, laneId?: string): Promise<number> {
  const stale = await c.db.select().from(s.stockHolds).where(and(laneId ? eq(s.stockHolds.laneId, laneId) : undefined, eq(s.stockHolds.status, "active"), lt(s.stockHolds.expiresAt, c.now())));
  await releaseHolds(c, stale, "expired");
  return stale.length;
}
export const liveHolds = (c: Ctx, orderIds: string[]) => orderIds.length ? c.db.select().from(s.stockHolds).where(and(inArray(s.stockHolds.orderId, orderIds), inArray(s.stockHolds.status, ["active", "committed"]))) : Promise.resolve([]);

/** Takes `qty` from free stock and records who it is for. Returns null if it is no longer free. */
export async function hold(c: Ctx, h: { laneId: string; orderId: string; shopId: string; shopProductId: string; productId: string; qtyMilli: number; offerId?: string; status?: "active" | "committed" }): Promise<Hold | null> {
  const row = (await c.db.update(s.inventory).set({ heldMilli: sql`${s.inventory.heldMilli} + ${h.qtyMilli}` }).where(and(eq(s.inventory.shopProductId, h.shopProductId), sql`${s.inventory.onHandMilli} - ${s.inventory.heldMilli} >= ${h.qtyMilli}`)).returning())[0];
  if (!row) return null;
  return (await c.db.insert(s.stockHolds).values({ ...h, status: h.status ?? "active", expiresAt: new Date(c.now().getTime() + HOLD_TTL_MS) }).returning())[0]!;
}

export interface Offered { shopId: string; shopProductId: string; productId: string; qtyMilli: number; pricePaise: number }
/**
 * QUERY and OFFER. Each open shop answers only for itself, and every quantity is capped at what was asked for, so the
 * caller learns "enough" or "this much", never the shelf count. Rows are locked so the answer stays true until commit.
 */
export async function queryLane(c: Ctx, q: { laneId: string; orderId?: string; items: { productId: string; qtyMilli: number }[]; neededByMin: number }): Promise<Offered[]> {
  const ask = new Map<string, number>();
  for (const i of q.items) ask.set(i.productId, (ask.get(i.productId) ?? 0) + i.qtyMilli);
  if (!ask.size) return [];
  const shops = (await laneShops(c, q.laneId)).filter((x) => x.open);
  const query = (await c.db.insert(s.stockQueries).values({ laneId: q.laneId, orderId: q.orderId, items: [...ask].map(([productId, qtyMilli]) => ({ productId, qtyMilli })), neededBy: addMinutes(c.now(), q.neededByMin), createdAt: c.now() }).returning())[0]!;
  if (!shops.length) return [];
  const rows = await c.db.select({ sp: s.shopProducts, i: s.inventory }).from(s.shopProducts).innerJoin(s.inventory, eq(s.inventory.shopProductId, s.shopProducts.id)).where(and(inArray(s.shopProducts.shopId, shops.map((x) => x.id)), inArray(s.shopProducts.productId, [...ask.keys()]), eq(s.shopProducts.active, true))).orderBy(asc(s.shopProducts.id)).for("update", { of: s.inventory });
  const offers = rows.map(({ sp, i }) => ({ shopId: sp.shopId, shopProductId: sp.id, productId: sp.productId, pricePaise: sp.pricePaise, qtyMilli: capOffer(ask.get(sp.productId)!, i.onHandMilli - i.heldMilli) })).filter((o) => o.qtyMilli > 0);
  for (const shop of shops) {
    const mine = offers.filter((o) => o.shopId === shop.id);
    if (!mine.length) continue;
    await c.db.insert(s.stockOffers).values({ queryId: query.id, shopId: shop.id, items: mine.map(({ productId, qtyMilli, pricePaise }) => ({ productId, qtyMilli, pricePaise })), createdAt: c.now() });
    await emit(c, q.laneId, "stock.offered", [`shop:${shop.id}`, "admin"], { shopId: shop.id });
  }
  return offers;
}

export interface FindResult { ok: boolean; shortages: { productId: string; availableMilli: number }[]; needsPooling: boolean; offers: Offered[] }
/** FIND for one order: query the lane, hold what is offered for three minutes, and say what cannot be supplied. */
export async function findForOrder(c: Ctx, o: { laneId: string; orderId: string; items: { productId: string; qtyMilli: number }[]; promiseMin: number }): Promise<FindResult> {
  const offers = await queryLane(c, { laneId: o.laneId, orderId: o.orderId, items: o.items, neededByMin: o.promiseMin });
  const ask = new Map<string, number>();
  for (const i of o.items) ask.set(i.productId, (ask.get(i.productId) ?? 0) + i.qtyMilli);
  const shortages = [...ask].map(([productId, q]) => ({ productId, q, availableMilli: Math.max(0, ...offers.filter((x) => x.productId === productId).map((x) => x.qtyMilli)) })).filter((x) => x.availableMilli < x.q).map(({ productId, availableMilli }) => ({ productId, availableMilli }));
  const shops = [...new Set(offers.map((x) => x.shopId))];
  const single = shops.some((id) => [...ask].every(([p, q]) => offers.some((x) => x.shopId === id && x.productId === p && x.qtyMilli >= q)));
  if (!shortages.length) for (const x of offers) if (x.qtyMilli >= ask.get(x.productId)!) await hold(c, { laneId: o.laneId, orderId: o.orderId, shopId: x.shopId, shopProductId: x.shopProductId, productId: x.productId, qtyMilli: x.qtyMilli });
  return { ok: !shortages.length, shortages, needsPooling: !single, offers };
}

export async function shopOffers(ctx: AuthedCtx, { params }: HandlerArgs<Contract["shops.offers"]>) {
  await ownShop(ctx, params.id);
  const rows = await ctx.db.select({ o: s.stockOffers, q: s.stockQueries }).from(s.stockOffers).innerJoin(s.stockQueries, eq(s.stockQueries.id, s.stockOffers.queryId)).where(and(eq(s.stockOffers.shopId, params.id), gt(s.stockOffers.createdAt, new Date(ctx.now().getTime() - 86_400_000)))).orderBy(desc(s.stockOffers.createdAt)).limit(25);
  const ids = [...new Set(rows.flatMap((r) => r.q.items.map((i) => i.productId)))], prods = new Map((ids.length ? await ctx.db.select().from(s.products).where(inArray(s.products.id, ids)) : []).map((p) => [p.id, p]));
  const orderIds = rows.flatMap((r) => (r.q.orderId ? [r.q.orderId] : [])), holds = orderIds.length ? await ctx.db.select().from(s.stockHolds).where(and(eq(s.stockHolds.shopId, params.id), inArray(s.stockHolds.orderId, orderIds))).orderBy(desc(s.stockHolds.createdAt)) : [];
  return rows.map(({ o, q }) => ({
    id: o.id, createdAt: o.createdAt,
    items: q.items.flatMap((i) => { const p = prods.get(i.productId); return p ? [{ name: p.name, unit: p.unit, askedMilli: i.qtyMilli, offeredMilli: o.items.find((x) => x.productId === i.productId)?.qtyMilli ?? 0 }] : []; }),
    holds: holds.filter((h) => h.orderId === q.orderId).slice(0, 12).flatMap((h) => { const p = prods.get(h.productId); return p ? [{ name: p.name, unit: p.unit, qtyMilli: h.qtyMilli, status: h.status, expiresAt: h.expiresAt }] : []; }),
  }));
}
