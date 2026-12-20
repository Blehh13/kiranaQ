import { and, count, desc, eq, inArray, isNotNull, isNull, max, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, gridDistanceM, haversineM, OPEN_ORDER_STATUSES, readInvite, signInvite } from "@kiranaq/shared";
import { isUpiId } from "@kiranaq/ledger";
import { emit, isPlatformAdmin, laneAccess, laneOfShop, minutesBetween, notify, one, ownShop, requireLaneAdmin, tx, type AuthedCtx, type Ctx } from "./context";
import { meView } from "./auth";
import { ensureLanePlan } from "./system";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const ok = { ok: true as const };

/** Lanes run on Indian time, whatever the server's clock zone. */
export function isOpenNow(hours: { day: number; opens: string; closes: string; closed: boolean }[], now: Date): boolean {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000), day = ist.getUTCDay(), t = ist.toISOString().slice(11, 16), h = hours.find((x) => x.day === day);
  if (!h) return true;
  if (h.closed) return false;
  return h.opens <= h.closes ? t >= h.opens && t < h.closes : t >= h.opens || t < h.closes;
}
export interface LaneShop { id: string; name: string; kind: string; ownerId: string; lat: number; lng: number; address: string; verification: string; upiId: string | null; open: boolean }
export async function laneShops(ctx: Ctx, laneId: string): Promise<LaneShop[]> {
  const rows = await ctx.db.select({ shop: s.shops, loc: s.shopLocations }).from(s.laneMembers).innerJoin(s.shops, eq(s.shops.id, s.laneMembers.shopId)).innerJoin(s.shopLocations, eq(s.shopLocations.shopId, s.shops.id))
    .where(and(eq(s.laneMembers.laneId, laneId), eq(s.laneMembers.role, "shopkeeper"), isNull(s.laneMembers.removedAt), isNull(s.shops.deletedAt))).orderBy(s.laneMembers.createdAt, s.laneMembers.id);
  const hours = rows.length ? await ctx.db.select().from(s.shopBusinessHours).where(inArray(s.shopBusinessHours.shopId, rows.map((r) => r.shop.id))) : [];
  return rows.map(({ shop, loc }) => ({ id: shop.id, name: shop.name, kind: shop.kind, ownerId: shop.ownerId, lat: loc.lat, lng: loc.lng, address: loc.address, verification: shop.verification, upiId: shop.upiId, open: isOpenNow(hours.filter((h) => h.shopId === shop.id), ctx.now()) }));
}
export async function laneRow(ctx: Ctx, laneId: string) {
  const r = one(await ctx.db.select().from(s.lanes).innerJoin(s.laneSettings, eq(s.laneSettings.laneId, s.lanes.id)).where(and(eq(s.lanes.id, laneId), isNull(s.lanes.deletedAt))), "That lane");
  return { lane: r.lanes, settings: r.lane_settings };
}

export async function laneRiders(ctx: Ctx, laneId: string): Promise<(View<"RiderView"> & { userId: string })[]> {
  const rows = await ctx.db.select({ r: s.riders, name: s.userProfiles.name, available: s.riderAvailability.available }).from(s.laneMembers).innerJoin(s.riders, eq(s.riders.userId, s.laneMembers.userId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId))
    .leftJoin(s.riderAvailability, and(eq(s.riderAvailability.riderId, s.riders.id), eq(s.riderAvailability.laneId, laneId))).where(and(eq(s.laneMembers.laneId, laneId), eq(s.laneMembers.role, "rider"), isNull(s.laneMembers.removedAt))).orderBy(s.laneMembers.createdAt, s.laneMembers.id);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.r.id);
  const busy = await ctx.db.select().from(s.riderAssignments).where(and(inArray(s.riderAssignments.riderId, ids), inArray(s.riderAssignments.status, ["assigned", "started"])));
  const done = await ctx.db.select({ id: s.riderAssignments.riderId, n: count() }).from(s.riderAssignments).where(and(inArray(s.riderAssignments.riderId, ids), eq(s.riderAssignments.status, "completed"))).groupBy(s.riderAssignments.riderId);
  return rows.map(({ r, name, available }) => {
    const trip = busy.filter((b) => b.riderId === r.id).sort((a, b) => b.plannedEndAt.getTime() - a.plannedEndAt.getTime())[0];
    return { id: r.id, userId: r.userId, name, vehicle: r.vehicle, available: available ?? false, lat: r.lat, lng: r.lng, locationAt: r.locationAt, busy: !!trip, freeInMin: trip ? Math.max(0, minutesBetween(ctx.now(), trip.plannedEndAt)) : null, completedTrips: done.find((d) => d.id === r.id)?.n ?? 0 } as View<"RiderView"> & { userId: string };
  });
}

export async function laneView(ctx: AuthedCtx, laneId: string): Promise<View<"LaneView">> {
  const a = await laneAccess(ctx, laneId), { lane, settings } = await laneRow(ctx, laneId), shops = await laneShops(ctx, laneId), staff = a.isAdmin || a.roles.some((r) => r === "shopkeeper" || r === "rider");
  const riders = staff ? await laneRiders(ctx, laneId) : [], owners = shops.map((x) => x.ownerId);
  const seen = owners.length ? await ctx.db.select({ userId: s.sessions.userId, at: max(s.sessions.lastSeenAt) }).from(s.sessions).where(inArray(s.sessions.userId, owners)).groupBy(s.sessions.userId) : [];
  const conflicts = owners.length ? await ctx.db.select({ userId: s.syncEvents.userId, n: count() }).from(s.syncEvents).where(and(inArray(s.syncEvents.userId, owners), eq(s.syncEvents.result, "conflict"), isNull(s.syncEvents.resolvedAt))).groupBy(s.syncEvents.userId) : [];
  const active = one(await ctx.db.select({ n: count() }).from(s.orders).where(and(eq(s.orders.laneId, laneId), inArray(s.orders.status, OPEN_ORDER_STATUSES)))).n;
  return {
    id: lane.id, name: lane.name, area: lane.area, city: lane.city, lat: lane.lat, lng: lane.lng, hubShopId: lane.hubShopId, isDemo: lane.isDemo, version: lane.version, settings, isAdmin: a.isAdmin,
    shops: shops.map((x) => ({ id: x.id, name: x.name, kind: x.kind, lat: x.lat, lng: x.lng, address: x.address, verification: x.verification, open: x.open, isHub: x.id === lane.hubShopId, online: ctx.now().getTime() - new Date(seen.find((o) => o.userId === x.ownerId)?.at ?? 0).getTime() < 15 * 60_000, pendingSync: conflicts.find((c) => c.userId === x.ownerId)?.n ?? 0 })),
    riders: riders.map(({ userId, ...r }) => (a.isAdmin || userId === ctx.user.id ? r : { ...r, lat: null, lng: null, locationAt: null })),
    distances: shops.flatMap((x, i) => shops.slice(i + 1).map((y) => ({ from: x.id, to: y.id, metres: Math.round(gridDistanceM(x, y)) }))), activeOrders: staff ? active : 0, openConflicts: conflicts.reduce((n, c) => n + c.n, 0),
  };
}

export async function createLaneFor(ctx: Ctx, o: { name: string; area: string; city: string; shopId: string; ownerId: string; lat: number; lng: number; isDemo?: boolean; demoExpiresAt?: Date }): Promise<string> {
  return tx(ctx, async (c) => {
    const lane = (await c.db.insert(s.lanes).values({ name: o.name, area: o.area, city: o.city, lat: o.lat, lng: o.lng, hubShopId: o.shopId, createdBy: o.ownerId, isDemo: o.isDemo ?? false, demoExpiresAt: o.demoExpiresAt }).returning())[0]!;
    await c.db.insert(s.laneSettings).values({ laneId: lane.id });
    await c.db.insert(s.laneMembers).values([{ laneId: lane.id, userId: o.ownerId, role: "lane_admin" }, { laneId: lane.id, userId: o.ownerId, role: "shopkeeper", shopId: o.shopId }]);
    await c.db.insert(s.userRoles).values({ userId: o.ownerId, role: "lane_admin" }).onConflictDoNothing();
    await ensureLanePlan(c, o.shopId);
    return lane.id;
  });
}
export async function createLane(ctx: AuthedCtx, { body }: H<"lanes.create">) {
  await ownShop(ctx, body.shopId);
  if (await laneOfShop(ctx, body.shopId)) throw new AppError("conflict", "This shop is already in a lane. Leave it first.");
  const loc = one(await ctx.db.select().from(s.shopLocations).where(eq(s.shopLocations.shopId, body.shopId)), "The shop's location");
  return laneView(ctx, await createLaneFor(ctx, { ...body, ownerId: ctx.user.id, lat: loc.lat, lng: loc.lng }));
}
export async function nearbyLanes(ctx: AuthedCtx, { query }: H<"lanes.nearby">) {
  const rows = await ctx.db.select({ lane: s.lanes, shops: count(s.laneMembers.shopId) }).from(s.lanes).leftJoin(s.laneMembers, and(eq(s.laneMembers.laneId, s.lanes.id), isNotNull(s.laneMembers.shopId), isNull(s.laneMembers.removedAt))).where(and(isNull(s.lanes.deletedAt), eq(s.lanes.isDemo, false))).groupBy(s.lanes.id).limit(500);
  const at = query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;
  return rows.map(({ lane, shops }) => ({ id: lane.id, name: lane.name, area: lane.area, city: lane.city, lat: lane.lat, lng: lane.lng, shops, distanceM: at ? Math.round(haversineM(at, lane)) : null })).filter((l) => l.distanceM === null || l.distanceM < 5000).sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0)).slice(0, 20);
}
export async function updateLane(ctx: AuthedCtx, { params, body }: H<"lanes.update">) {
  await requireLaneAdmin(ctx, params.id);
  if (Object.keys(body).length) await ctx.db.update(s.laneSettings).set(body).where(eq(s.laneSettings.laneId, params.id));
  await emit(ctx, params.id, "lane.updated", []);
  return laneView(ctx, params.id);
}

/* Invitations */
export async function invite(ctx: AuthedCtx, { params, body }: H<"lanes.invite">) {
  await requireLaneAdmin(ctx, params.id);
  const expiresAt = new Date(ctx.now().getTime() + body.hours * 3_600_000);
  const row = (await ctx.db.insert(s.laneInvitations).values({ laneId: params.id, role: body.role, createdBy: ctx.user.id, maxUses: body.maxUses, expiresAt }).returning())[0]!;
  const code = signInvite({ k: "lane", id: row.id, exp: expiresAt.getTime() }, ctx.env.authSecret);
  return { id: row.id, code, url: `${ctx.env.appUrl}/join?code=${encodeURIComponent(code)}`, role: body.role, expiresAt, uses: 0, maxUses: body.maxUses };
}
async function readLaneInvite(ctx: Ctx, code: string) {
  const inv = readInvite(code, ctx.env.authSecret, ctx.now().getTime());
  const row = inv?.k === "lane" ? (await ctx.db.select().from(s.laneInvitations).innerJoin(s.lanes, eq(s.lanes.id, s.laneInvitations.laneId)).where(and(eq(s.laneInvitations.id, inv.id), isNull(s.laneInvitations.revokedAt), isNull(s.lanes.deletedAt))))[0] : undefined;
  if (!row || row.lane_invitations.uses >= row.lane_invitations.maxUses || row.lane_invitations.expiresAt <= ctx.now()) throw new AppError("bad_request", "This invitation is not valid any more. Ask the lane admin for a new one.");
  return { invite: row.lane_invitations, lane: row.lanes };
}
export async function previewInvite(ctx: AuthedCtx, { query }: H<"lanes.previewInvite">) { const { invite: i, lane } = await readLaneInvite(ctx, query.code); return { laneId: lane.id, laneName: lane.name, area: lane.area, role: i.role, expiresAt: i.expiresAt }; }

export async function addMember(ctx: Ctx, m: { laneId: string; userId: string; role: "shopkeeper" | "rider" | "customer"; shopId?: string }) {
  const same = and(eq(s.laneMembers.laneId, m.laneId), eq(s.laneMembers.userId, m.userId), eq(s.laneMembers.role, m.role), m.shopId ? eq(s.laneMembers.shopId, m.shopId) : isNull(s.laneMembers.shopId));
  const prior = (await ctx.db.select().from(s.laneMembers).where(same))[0];
  if (prior) { if (prior.removedAt) await ctx.db.update(s.laneMembers).set({ removedAt: null }).where(eq(s.laneMembers.id, prior.id)); }
  else await ctx.db.insert(s.laneMembers).values(m);
  await ctx.db.insert(s.userRoles).values({ userId: m.userId, role: m.role }).onConflictDoNothing();
  if (m.shopId) await ensureLanePlan(ctx, m.shopId);
  if (m.role === "rider") {
    const r = (await ctx.db.insert(s.riders).values({ userId: m.userId }).onConflictDoUpdate({ target: s.riders.userId, set: { updatedAt: ctx.now() } }).returning())[0]!;
    await ctx.db.insert(s.riderAvailability).values({ riderId: r.id, laneId: m.laneId }).onConflictDoNothing();
  }
  if (m.role !== "customer") await emit(ctx, m.laneId, "lane.member_joined", [], { role: m.role });
}
export async function join(ctx: AuthedCtx, { body }: H<"lanes.join">) {
  await tx(ctx, async (c) => {
    const { invite: i } = await readLaneInvite(c, body.code);
    if (i.role === "shopkeeper") {
      if (!body.shopId) throw new AppError("bad_request", "Choose which shop should join.");
      await ownShop(c, body.shopId);
      if (await laneOfShop(c, body.shopId)) throw new AppError("conflict", "This shop is already in a lane.");
      if ((await laneShops(c, i.laneId)).length >= 8) throw new AppError("conflict", "This lane already has 8 shops, which is the limit.");
    }
    const used = await c.db.update(s.laneInvitations).set({ uses: sql`${s.laneInvitations.uses} + 1` }).where(and(eq(s.laneInvitations.id, i.id), sql`${s.laneInvitations.uses} < ${s.laneInvitations.maxUses}`)).returning({ id: s.laneInvitations.id });
    if (!used.length) throw new AppError("conflict", "This invitation was just used by someone else.");
    await addMember(c, { laneId: i.laneId, userId: c.user.id, role: i.role, shopId: i.role === "shopkeeper" ? body.shopId : undefined });
  });
  return meView(ctx, ctx.user.id);
}
export async function joinAsCustomer(ctx: AuthedCtx, { params }: H<"lanes.joinAsCustomer">) {
  const { lane } = await laneRow(ctx, params.id);
  if (lane.isDemo && !ctx.user.isDemo) throw new AppError("not_found", "That lane was not found.");
  await addMember(ctx, { laneId: lane.id, userId: ctx.user.id, role: "customer" });
  return meView(ctx, ctx.user.id);
}
export async function addShopByQr(ctx: AuthedCtx, { params, body }: H<"lanes.addShopByQr">) {
  await requireLaneAdmin(ctx, params.id);
  const inv = readInvite(body.code, ctx.env.authSecret, ctx.now().getTime());
  if (inv?.k !== "shop") throw new AppError("bad_request", "This is not a valid shop code. Ask the shop to open its QR again.");
  const shop = one(await ctx.db.select().from(s.shops).where(and(eq(s.shops.id, inv.id), isNull(s.shops.deletedAt))), "That shop");
  if (await laneOfShop(ctx, shop.id)) throw new AppError("conflict", "That shop is already in a lane.");
  if ((await laneShops(ctx, params.id)).length >= 8) throw new AppError("conflict", "This lane already has 8 shops, which is the limit.");
  await tx(ctx, async (c) => { await addMember(c, { laneId: params.id, userId: shop.ownerId, role: "shopkeeper", shopId: shop.id }); await notify(c, [shop.ownerId], { type: "lane", title: "You joined a lane", body: `${shop.name} can now share orders with its neighbours.`, href: "/app/lane" }); });
  return ok;
}
export async function removeMember(ctx: AuthedCtx, { params, body }: H<"lanes.removeMember">) {
  await requireLaneAdmin(ctx, params.id);
  return tx(ctx, async (c) => {
    if (body.shopId) {
      const { lane } = await laneRow(c, params.id);
      if (lane.hubShopId === body.shopId) throw new AppError("conflict", "The hub shop cannot be removed.");
      const busy = one(await c.db.select({ n: count() }).from(s.stockHolds).where(and(eq(s.stockHolds.shopId, body.shopId), eq(s.stockHolds.laneId, params.id), eq(s.stockHolds.status, "committed")))).n;
      if (busy) throw new AppError("conflict", "This shop still has goods promised to open orders. Try again once they are delivered.");
      await c.db.update(s.laneMembers).set({ removedAt: c.now() }).where(and(eq(s.laneMembers.laneId, params.id), eq(s.laneMembers.shopId, body.shopId)));
    } else if (body.riderId) {
      const r = one(await c.db.select().from(s.riders).where(eq(s.riders.id, body.riderId)), "That rider");
      const busy = one(await c.db.select({ n: count() }).from(s.riderAssignments).where(and(eq(s.riderAssignments.riderId, r.id), eq(s.riderAssignments.laneId, params.id), inArray(s.riderAssignments.status, ["assigned", "started"])))).n;
      if (busy) throw new AppError("conflict", "This rider is on a trip. Try again when it is finished.");
      await c.db.update(s.laneMembers).set({ removedAt: c.now() }).where(and(eq(s.laneMembers.laneId, params.id), eq(s.laneMembers.userId, r.userId), eq(s.laneMembers.role, "rider")));
      await c.db.update(s.riderAvailability).set({ available: false }).where(and(eq(s.riderAvailability.riderId, r.id), eq(s.riderAvailability.laneId, params.id)));
    } else throw new AppError("bad_request", "Say which shop or rider to remove.");
    await emit(c, params.id, "lane.member_left", []);
    return ok;
  });
}

/* Shops */
export async function shopView(ctx: Ctx, id: string): Promise<View<"ShopView">> {
  const r = one(await ctx.db.select().from(s.shops).innerJoin(s.shopLocations, eq(s.shopLocations.shopId, s.shops.id)).where(eq(s.shops.id, id)), "That shop"), laneId = await laneOfShop(ctx, id);
  const hours = await ctx.db.select().from(s.shopBusinessHours).where(eq(s.shopBusinessHours.shopId, id)).orderBy(s.shopBusinessHours.day);
  const sub = (await ctx.db.select({ code: s.subscriptionPlans.code }).from(s.subscriptions).innerJoin(s.subscriptionPlans, eq(s.subscriptionPlans.id, s.subscriptions.planId)).where(eq(s.subscriptions.shopId, id)))[0];
  return { id, name: r.shops.name, kind: r.shops.kind, ownerName: r.shops.ownerName, phone: r.shops.phone, upiId: r.shops.upiId, address: r.shop_locations.address, lat: r.shop_locations.lat, lng: r.shop_locations.lng, verification: r.shops.verification, laneId, laneName: laneId ? (await laneRow(ctx, laneId)).lane.name : null, hours, plan: sub?.code ?? null };
}
export async function createShopFor(ctx: Ctx, ownerId: string, b: H<"shops.create">["body"], o: { isDemo?: boolean; verification?: "verified" | "unverified"; plan?: string } = {}): Promise<string> {
  if (b.upiId && !isUpiId(b.upiId)) throw new AppError("validation", "That UPI ID does not look right. It should look like name@bank.");
  return tx(ctx, async (c) => {
    const shop = (await c.db.insert(s.shops).values({ ownerId, name: b.name, kind: b.kind, ownerName: b.ownerName, phone: b.phone, upiId: b.upiId, isDemo: o.isDemo ?? false, verification: o.verification ?? "unverified" }).returning())[0]!;
    await c.db.insert(s.shopLocations).values({ shopId: shop.id, lat: b.lat, lng: b.lng, address: b.address });
    await c.db.insert(s.shopBusinessHours).values(Array.from({ length: 7 }, (_, day) => ({ shopId: shop.id, day, ...(o.isDemo ? { opens: "00:00", closes: "24:00" } : {}) })));
    const plan = (await c.db.select().from(s.subscriptionPlans).where(eq(s.subscriptionPlans.code, o.plan ?? "solo")))[0];
    if (plan) await c.db.insert(s.subscriptions).values({ shopId: shop.id, planId: plan.id, status: "active", periodStart: c.now(), periodEnd: new Date(c.now().getTime() + 30 * 86_400_000) });
    return shop.id;
  });
}
export const createShop = async (ctx: AuthedCtx, { body }: H<"shops.create">) => shopView(ctx, await createShopFor(ctx, ctx.user.id, body));
export const myShops = async (ctx: AuthedCtx) => Promise.all((await ctx.db.select({ id: s.shops.id }).from(s.shops).where(and(eq(s.shops.ownerId, ctx.user.id), isNull(s.shops.deletedAt))).orderBy(s.shops.createdAt)).map((r) => shopView(ctx, r.id)));
export async function updateShop(ctx: AuthedCtx, { params, body }: H<"shops.update">) {
  await ownShop(ctx, params.id);
  const { lat, lng, address, hours, ...shop } = body;
  if (shop.upiId && !isUpiId(shop.upiId)) throw new AppError("validation", "That UPI ID does not look right. It should look like name@bank.");
  await tx(ctx, async (c) => {
    if (Object.values(shop).some((v) => v !== undefined)) await c.db.update(s.shops).set(shop).where(eq(s.shops.id, params.id));
    const loc = Object.fromEntries(Object.entries({ lat, lng, address }).filter(([, v]) => v !== undefined));
    if (Object.keys(loc).length) await c.db.update(s.shopLocations).set(loc).where(eq(s.shopLocations.shopId, params.id));
    for (const h of hours ?? []) await c.db.insert(s.shopBusinessHours).values({ shopId: params.id, ...h }).onConflictDoUpdate({ target: [s.shopBusinessHours.shopId, s.shopBusinessHours.day], set: h });
  });
  return shopView(ctx, params.id);
}
export async function shopQr(ctx: AuthedCtx, { params }: H<"shops.qr">) { await ownShop(ctx, params.id); const exp = ctx.now().getTime() + 24 * 3_600_000; return { code: signInvite({ k: "shop", id: params.id, exp }, ctx.env.authSecret), expiresAt: new Date(exp) }; }
export async function requestVerification(ctx: AuthedCtx, { params, body }: H<"shops.requestVerification">) {
  const shop = await ownShop(ctx, params.id);
  if (shop.verification === "verified" || shop.verification === "pending") throw new AppError("conflict", shop.verification === "verified" ? "This shop is already verified." : "A request is already waiting for review.");
  await tx(ctx, async (c) => { await c.db.insert(s.shopVerifications).values({ shopId: shop.id, ...body }); await c.db.update(s.shops).set({ verification: "pending" }).where(eq(s.shops.id, shop.id)); });
  return shopView(ctx, shop.id);
}
export const verificationQueue = async (ctx: AuthedCtx) => ctx.db.select({ id: s.shopVerifications.id, shopId: s.shops.id, shopName: s.shops.name, document: s.shopVerifications.document, reference: s.shopVerifications.reference, createdAt: s.shopVerifications.createdAt }).from(s.shopVerifications).innerJoin(s.shops, eq(s.shops.id, s.shopVerifications.shopId)).where(eq(s.shopVerifications.status, "pending")).orderBy(desc(s.shopVerifications.createdAt)).limit(100);
export async function decideVerification(ctx: AuthedCtx, { params, body }: H<"shops.decideVerification">) {
  if (!isPlatformAdmin(ctx)) throw new AppError("forbidden", "Only a platform admin can do that.");
  return tx(ctx, async (c) => {
    const status = body.approve ? "verified" as const : "rejected" as const;
    const v = one(await c.db.update(s.shopVerifications).set({ status, note: body.note, decidedBy: c.user.id, decidedAt: c.now() }).where(and(eq(s.shopVerifications.id, params.id), eq(s.shopVerifications.status, "pending"))).returning(), "That request");
    const shop = (await c.db.update(s.shops).set({ verification: status }).where(eq(s.shops.id, v.shopId)).returning())[0]!;
    await notify(c, [shop.ownerId], { type: "verification", title: body.approve ? `${shop.name} is verified` : `${shop.name} was not verified`, body: body.note ?? (body.approve ? "Neighbours and customers will now see a verified mark." : "Check the document number and send it again."), href: "/app/shop" });
    return ok;
  });
}

/* Riders */
export async function registerRider(ctx: AuthedCtx, { body }: H<"riders.register">) { await ctx.db.insert(s.riders).values({ userId: ctx.user.id, ...body }).onConflictDoUpdate({ target: s.riders.userId, set: body }); return meView(ctx, ctx.user.id); }
