import { and, desc, eq, gte, inArray, isNull, or, schema as s } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { log, tx, type AuthedCtx } from "./context";
import { meView } from "./auth";
import { adjust, aliasesOf, inventoryItems, lanePrices, productView, visibleProducts } from "./inventory";
import { complete, pack, pickLists, pickup, riderTrips, setAvailability, startTrip } from "./delivery";
import { laneShops, laneView } from "./lanes";
import { entries, sign } from "./money";
import { create, summaries } from "./orders";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
type Event = H<"sync.push">["body"]["events"][number];

/** Each queued command runs through the same service as its online twin, with the same checks. There is no second path to the data. */
async function apply(c: AuthedCtx, e: Event): Promise<unknown> {
  const { type, payload: p } = e.command;
  switch (type) {
    case "inventory.adjust": return adjust(c, { params: { id: p.itemId }, body: { deltaMilli: p.deltaMilli, reason: p.reason, note: p.note } });
    case "picklist.pack": return pack(c, { params: { id: p.shopId, assignmentId: p.assignmentId }, query: undefined, body: undefined });
    case "trip.start": return startTrip(c, { params: p });
    case "trip.pickup": return pickup(c, { params: p });
    case "trip.deliver": return complete(c, { params: p, body: p });
    case "rider.availability": return setAvailability(c, { body: p });
    case "ledger.sign": return sign(c, { params: { id: p.entryId }, body: p });
    case "order.create": return create(c, { params: {}, query: undefined, body: p });
  }
}
const idOf = (x: unknown) => { const o = x as { id?: string; code?: string; proof?: { id: string; status: string } } | null; return o?.proof ? { proofId: o.proof.id, status: o.proof.status } : o?.id ? { id: o.id, ...(o.code ? { code: o.code } : {}) } : null; };

export async function push(ctx: AuthedCtx, { body }: H<"sync.push">) {
  const results: View<"SyncResult">[] = [];
  for (const e of body.events) {
    const row = { eventId: e.eventId, userId: ctx.user.id, deviceId: body.deviceId, type: e.command.type, version: e.version, payload: e.command.payload, occurredAt: new Date(e.occurredAt), receivedAt: ctx.now() };
    const prior = (await ctx.db.select().from(s.syncEvents).where(eq(s.syncEvents.eventId, e.eventId)))[0];
    if (prior) {
      const mine = prior.userId === ctx.user.id, d = prior.detail as { message?: string; data?: unknown } | null;
      results.push({ eventId: e.eventId, result: mine ? prior.result : "rejected", message: mine ? (d?.message ?? null) : "That event id is already used.", data: mine ? (d?.data ?? null) : null });
      continue;
    }
    try {
      // The command and the record that it ran commit together, so a lost reply can always be retried safely.
      const data = await tx(ctx, async (c) => { const out = idOf(await apply(c, e)); await c.db.insert(s.syncEvents).values({ ...row, result: "applied", detail: { data: out } }); return out; });
      results.push({ eventId: e.eventId, result: "applied", message: null, data });
    } catch (err) {
      if (!(err instanceof AppError)) { log("error", "sync command failed", { type: e.command.type, error: String(err) }); throw new AppError("internal", "Sync stopped part way. Nothing was lost. It will try again."); }
      // A conflict means the world moved while the phone was offline. It is kept for a person to see and changes nothing.
      const result = err.status === 409 ? "conflict" as const : "rejected" as const;
      await ctx.db.insert(s.syncEvents).values({ ...row, result, detail: { code: err.code, message: err.message } }).onConflictDoNothing();
      results.push({ eventId: e.eventId, result, message: err.message, data: null });
    }
  }
  return { results, serverTime: ctx.now() };
}

/** Everything a phone needs to keep working without a signal. Scoped to the person: no neighbour's stock or customers. */
export async function pull(ctx: AuthedCtx, { query }: H<"sync.pull">) {
  const me = await meView(ctx, ctx.user.id), laneId = query.laneId ?? me.lanes[0]?.id, inLane = laneId ? me.lanes.find((l) => l.id === laneId) : undefined;
  if (laneId && !inLane) throw new AppError("not_found", "That lane was not found.");
  const myShops = me.shops.filter((x) => x.laneId === laneId || !laneId).map((x) => x.id);
  const rows = await visibleProducts(ctx, laneId ? (await laneShops(ctx, laneId)).map((x) => x.id) : myShops), names = await aliasesOf(ctx, rows.map((r) => r.p.id)), prices = laneId ? await lanePrices(ctx, laneId) : new Map<string, number>();
  const since = new Date(ctx.now().getTime() - 3 * 86_400_000);
  const orders = laneId ? await ctx.db.select().from(s.orders).where(and(eq(s.orders.laneId, laneId), or(eq(s.orders.customerId, ctx.user.id), myShops.length ? inArray(s.orders.originShopId, myShops) : undefined), or(inArray(s.orders.status, OPEN_ORDER_STATUSES), gte(s.orders.placedAt, since)))).orderBy(desc(s.orders.placedAt)).limit(100) : [];
  return {
    serverTime: ctx.now(), me, lane: laneId ? await laneView(ctx, laneId) : null, catalogue: rows.map((r) => ({ ...productView(r.p, r.c), aliases: names.get(r.p.id) ?? [], pricePaise: prices.get(r.p.id) ?? 0 })),
    inventory: (await Promise.all(myShops.map((id) => inventoryItems(ctx, { shopId: id })))).flat(), pickLists: (await Promise.all(myShops.map((id) => pickLists(ctx, id)))).flat(), trips: me.riderId ? await riderTrips(ctx, { params: {}, query: { history: false }, body: undefined }) : [],
    orders: await summaries(ctx, orders, () => true), ledger: laneId && inLane!.roles.includes("shopkeeper") ? (await entries(ctx, laneId, { limit: 100 })).items : [],
  };
}
export const conflicts = async (ctx: AuthedCtx) => (await ctx.db.select().from(s.syncEvents).where(and(eq(s.syncEvents.userId, ctx.user.id), eq(s.syncEvents.result, "conflict"), isNull(s.syncEvents.resolvedAt))).orderBy(desc(s.syncEvents.receivedAt)).limit(50)).map((e) => ({ eventId: e.eventId, type: e.type, payload: e.payload, detail: e.detail, occurredAt: e.occurredAt }));
export async function resolveConflict(ctx: AuthedCtx, { params }: H<"sync.resolve">) { await ctx.db.update(s.syncEvents).set({ resolvedAt: ctx.now() }).where(and(eq(s.syncEvents.eventId, params.id), eq(s.syncEvents.userId, ctx.user.id))); return { ok: true as const }; }
