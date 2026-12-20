import { and, asc, count, desc, eq, gte, inArray, isNull, lt, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { CATEGORIES, STARTER_CATALOGUE } from "@kiranaq/ai-core";
import { AppError, type Lang } from "@kiranaq/shared";
import { log, one, ownShop, tx, type AuthedCtx, type Ctx } from "./context";
import { expireHolds } from "./stock";
import { netLane } from "./money";
import { planLane } from "./plan";
import { istDay } from "./analytics";
import { deleteDemoLane } from "./demo";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const ok = { ok: true as const }, DAY = 86_400_000;

/* Notifications */
export async function listNotifications(ctx: AuthedCtx) {
  const items = await ctx.db.select().from(s.notifications).where(eq(s.notifications.userId, ctx.user.id)).orderBy(desc(s.notifications.id)).limit(50);
  return { unread: one(await ctx.db.select({ n: count() }).from(s.notifications).where(and(eq(s.notifications.userId, ctx.user.id), isNull(s.notifications.readAt)))).n, items };
}
export async function readNotifications(ctx: AuthedCtx) { await ctx.db.update(s.notifications).set({ readAt: ctx.now() }).where(and(eq(s.notifications.userId, ctx.user.id), isNull(s.notifications.readAt))); return ok; }
/** Sends push messages for fresh notifications to phones that registered a token. */
export async function flushPush(ctx: Ctx): Promise<number> {
  if (!ctx.env.push) return 0;
  const rows = await ctx.db.select({ n: s.notifications, token: s.devices.pushToken }).from(s.notifications).innerJoin(s.devices, and(eq(s.devices.userId, s.notifications.userId), isNull(s.devices.revokedAt), sql`${s.devices.pushToken} is not null`)).where(and(isNull(s.notifications.pushedAt), gte(s.notifications.createdAt, new Date(ctx.now().getTime() - 10 * 60_000)))).orderBy(asc(s.notifications.id)).limit(100);
  const byId = new Map<string, { n: (typeof rows)[number]["n"]; tokens: string[] }>();
  for (const r of rows) { const v = byId.get(r.n.id) ?? { n: r.n, tokens: [] }; v.tokens.push(r.token!); byId.set(r.n.id, v); }
  let sent = 0;
  for (const { n, tokens } of byId.values()) {
    // Claim first: a message sent twice is worse than one that is missed, because it is also in the app's list.
    if (!(await ctx.db.update(s.notifications).set({ pushedAt: ctx.now() }).where(and(eq(s.notifications.id, n.id), isNull(s.notifications.pushedAt))).returning({ id: s.notifications.id })).length) continue;
    try { await ctx.env.push(tokens, { title: n.title, body: n.body, href: n.href ?? undefined }); sent++; } catch (e) { log("warn", "push failed", { error: String(e) }); }
  }
  return sent;
}

/* Plans. Prices live in the database. Nothing here charges anyone: a due record is an invoice line, not a payment. */
const planView = (p: typeof s.subscriptionPlans.$inferSelect): View<"PlanOption"> => ({ code: p.code, name: p.name, pricePaise: p.pricePaise, features: p.features });
export const listPlans = async (ctx: Ctx) => (await ctx.db.select().from(s.subscriptionPlans).where(eq(s.subscriptionPlans.active, true)).orderBy(asc(s.subscriptionPlans.sort))).map(planView);
export async function updatePlan(ctx: AuthedCtx, { params, body }: H<"plans.update">) { return planView(one(await ctx.db.update(s.subscriptionPlans).set({ pricePaise: body.pricePaise }).where(eq(s.subscriptionPlans.code, params.code)).returning(), "That plan")); }
export async function subscription(ctx: AuthedCtx, { params }: { params: { shopId: string } }): Promise<View<"SubscriptionView">> {
  await ownShop(ctx, params.shopId);
  const r = one(await ctx.db.select({ sub: s.subscriptions, p: s.subscriptionPlans }).from(s.subscriptions).innerJoin(s.subscriptionPlans, eq(s.subscriptionPlans.id, s.subscriptions.planId)).where(eq(s.subscriptions.shopId, params.shopId)), "That subscription");
  const records = await ctx.db.select().from(s.billingRecords).where(eq(s.billingRecords.subscriptionId, r.sub.id)).orderBy(desc(s.billingRecords.createdAt)).limit(24);
  return { shopId: params.shopId, plan: planView(r.p), status: r.sub.status, periodEnd: r.sub.periodEnd.toISOString(), records: records.map((b) => ({ amountPaise: b.amountPaise, status: b.status, periodStart: b.periodStart.toISOString(), periodEnd: b.periodEnd.toISOString() })) };
}
async function setPlan(c: Ctx, shopId: string, code: string, status: "trial" | "active") {
  const p = one(await c.db.select().from(s.subscriptionPlans).where(and(eq(s.subscriptionPlans.code, code), eq(s.subscriptionPlans.active, true))), "That plan"), set = { planId: p.id, status, periodStart: c.now(), periodEnd: new Date(c.now().getTime() + 30 * DAY) };
  await c.db.insert(s.subscriptions).values({ shopId, ...set }).onConflictDoUpdate({ target: s.subscriptions.shopId, set });
}
/** Sharing orders needs the LANE plan. Joining starts a 30-day trial rather than blocking the shop. */
export async function ensureLanePlan(c: Ctx, shopId: string) {
  const cur = (await c.db.select({ perms: s.subscriptionPlans.permissions }).from(s.subscriptions).innerJoin(s.subscriptionPlans, eq(s.subscriptionPlans.id, s.subscriptions.planId)).where(eq(s.subscriptions.shopId, shopId)))[0];
  if (!cur?.perms.includes("lane")) await setPlan(c, shopId, "lane", "trial");
}
export async function changePlan(ctx: AuthedCtx, { params, body }: H<"plans.change">) {
  await ownShop(ctx, params.shopId);
  const p = one(await ctx.db.select().from(s.subscriptionPlans).where(eq(s.subscriptionPlans.code, body.plan)), "That plan");
  const inLane = (await ctx.db.select({ id: s.laneMembers.id }).from(s.laneMembers).where(and(eq(s.laneMembers.shopId, params.shopId), isNull(s.laneMembers.removedAt))))[0];
  if (inLane && !p.permissions.includes("lane")) throw new AppError("conflict", "This shop is in a lane, which needs the LANE plan. Leave the lane first.");
  await setPlan(ctx, params.shopId, p.code, p.pricePaise ? "trial" : "active");
  return subscription(ctx, { params });
}
async function renewPlans(ctx: Ctx) {
  const due = await ctx.db.select({ sub: s.subscriptions, p: s.subscriptionPlans }).from(s.subscriptions).innerJoin(s.subscriptionPlans, eq(s.subscriptionPlans.id, s.subscriptions.planId)).where(and(inArray(s.subscriptions.status, ["trial", "active"]), lt(s.subscriptions.periodEnd, ctx.now()))).limit(200);
  for (const { sub, p } of due) await tx(ctx, async (c) => {
    const periodStart = sub.periodEnd, periodEnd = new Date(Math.max(sub.periodEnd.getTime() + 30 * DAY, c.now().getTime() + DAY));
    const moved = await c.db.update(s.subscriptions).set({ status: "active", periodStart, periodEnd }).where(and(eq(s.subscriptions.id, sub.id), eq(s.subscriptions.periodEnd, sub.periodEnd))).returning({ id: s.subscriptions.id });
    if (moved.length && p.pricePaise) await c.db.insert(s.billingRecords).values({ subscriptionId: sub.id, amountPaise: p.pricePaise, status: "due", periodStart, periodEnd });
  });
}

/** Reference data every installation needs. Safe to run on every start: it only adds what is missing. */
export async function seedBase(ctx: Ctx) {
  await ctx.db.insert(s.subscriptionPlans).values([
    { code: "solo", name: "SOLO", pricePaise: 0, sort: 0, permissions: ["inventory", "billing"], features: ["Stock and price book", "Voice billing", "Munshi assistant for your own shop", "Works offline"] },
    { code: "lane", name: "LANE", pricePaise: 29_900, sort: 1, permissions: ["inventory", "billing", "lane"], features: ["Everything in SOLO", "Share orders with up to 8 neighbour shops", "Pooled dispatch and riders", "Signed delivery proofs", "Shop-to-shop ledger and nightly netting"] },
  ]).onConflictDoNothing();
  await ctx.db.insert(s.productCategories).values(CATEGORIES.map(([slug, name], sort) => ({ slug, name, sort }))).onConflictDoNothing();
  const have = new Set((await ctx.db.select({ sku: s.products.sku }).from(s.products).where(inArray(s.products.sku, STARTER_CATALOGUE.map((p) => p.sku)))).map((p) => p.sku)), missing = STARTER_CATALOGUE.filter((p) => !have.has(p.sku));
  if (!missing.length) return;
  const cats = await ctx.db.select().from(s.productCategories);
  await tx(ctx, async (c) => {
    for (const p of missing) {
      const row = (await c.db.insert(s.products).values({ sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, mrpPaise: p.pricePaise, categoryId: cats.find((x) => x.slug === p.category)?.id }).onConflictDoNothing().returning({ id: s.products.id }))[0];
      if (!row) continue;
      const names = (["en", "hi", "kn"] as Lang[]).flatMap((lang) => (p.aliases[lang as "en" | "hi" | "kn"] ?? "").split("|").filter(Boolean).map((alias) => ({ productId: row.id, alias, lang })));
      if (names.length) await c.db.insert(s.productAliases).values(names).onConflictDoNothing();
      if (p.barcode) await c.db.insert(s.barcodeMappings).values({ code: p.barcode, productId: row.id }).onConflictDoNothing();
    }
  });
}

/* Background work. Every job is a sweep over the database, so it can be run by a timer, a cron call or a worker, and running it twice is harmless. */
const NETTING_HOUR_IST = 22;
async function claim(ctx: Ctx, key: string, value: string): Promise<boolean> {
  const r = await ctx.db.insert(s.appSettings).values({ key, value }).onConflictDoUpdate({ target: s.appSettings.key, set: { value, updatedAt: ctx.now() }, setWhere: sql`${s.appSettings.value} <> ${JSON.stringify(value)}::jsonb` }).returning({ key: s.appSettings.key });
  return r.length > 0;
}
export async function runJobs(ctx: Ctx): Promise<Record<string, number>> {
  const done: Record<string, number> = { expiredHolds: 0, planned: 0, netted: 0, demosRemoved: 0, pushes: 0, failures: 0 };
  const safely = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { done.failures!++; log("error", "job failed", { job: name, error: String(e) }); } };
  await safely("holds", async () => { done.expiredHolds = await tx(ctx, (c) => expireHolds(c)); });
  await safely("plan", async () => { // orders still waiting get another try, at most once a minute per lane
    const lanes = await ctx.db.selectDistinct({ id: s.orders.laneId }).from(s.orders).innerJoin(s.laneSettings, and(eq(s.laneSettings.laneId, s.orders.laneId), eq(s.laneSettings.autoDispatch, true))).where(eq(s.orders.status, "held"));
    for (const { id } of lanes) {
      const last = (await ctx.db.select({ at: s.dispatchPlans.createdAt }).from(s.dispatchPlans).where(eq(s.dispatchPlans.laneId, id)).orderBy(desc(s.dispatchPlans.createdAt)).limit(1))[0];
      if (!last || ctx.now().getTime() - last.at.getTime() > 60_000) await safely("plan", async () => { if (await planLane(ctx, id, "retry")) done.planned!++; });
    }
  });
  await safely("netting", async () => {
    if (new Date(ctx.now().getTime() + 5.5 * 3_600_000).getUTCHours() < NETTING_HOUR_IST) return;
    for (const { id } of await ctx.db.select({ id: s.lanes.id }).from(s.lanes).where(and(isNull(s.lanes.deletedAt), isNull(s.lanes.demoExpiresAt)))) await safely("netting", async () => { if (await claim(ctx, `netting:${id}`, istDay(ctx.now()))) done.netted! += (await netLane(ctx, id)).created; });
  });
  await safely("plans", () => renewPlans(ctx));
  await safely("demos", async () => { for (const l of await ctx.db.select({ id: s.lanes.id }).from(s.lanes).where(lt(s.lanes.demoExpiresAt, ctx.now())).limit(20)) { await deleteDemoLane(ctx, l.id); done.demosRemoved!++; } });
  await safely("push", async () => { done.pushes = await flushPush(ctx); });
  await safely("tidy", async () => {
    const ago = (d: number) => new Date(ctx.now().getTime() - d * DAY);
    await ctx.db.delete(s.rateLimits).where(lt(s.rateLimits.resetAt, ctx.now()));
    await ctx.db.delete(s.idempotencyKeys).where(lt(s.idempotencyKeys.createdAt, ago(2)));
    await ctx.db.delete(s.authTokens).where(lt(s.authTokens.expiresAt, ago(7)));
    await ctx.db.delete(s.laneEvents).where(lt(s.laneEvents.createdAt, ago(3)));
    await ctx.db.delete(s.sessions).where(lt(s.sessions.expiresAt, ago(7)));
  });
  return done;
}
