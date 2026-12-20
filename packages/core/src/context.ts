import { and, eq, inArray, isNull, schema as s, type DB } from "@kiranaq/database";
import type { AIProvider } from "@kiranaq/ai-core";
import { AppError, type Role } from "@kiranaq/shared";

export interface Mail { to: string; subject: string; text: string }
export interface Storage { put(key: string, bytes: Uint8Array, type: string): Promise<void>; get(key: string): Promise<Uint8Array | null> }
export interface Env {
  authSecret: string; appUrl: string; production: boolean; demo: boolean; driver: "postgres" | "pglite";
  /** Null when no key is configured. Munshi then answers from rules and orders use the deterministic parser alone. */
  ai: AIProvider | null;
  /** Null when no email service is configured. Outside production the link is returned to the caller instead. */
  mail: ((m: Mail) => Promise<void>) | null;
  storage: Storage;
  push?: ((tokens: string[], n: { title: string; body: string; href?: string }) => Promise<void>) | null;
}
export interface Actor { id: string; email: string; roles: Role[]; isDemo: boolean }
export interface Ctx { db: DB; env: Env; user: Actor | null; sessionId: string | null; now: () => Date; inTx?: boolean; /** Set inside a transaction: the ctx outside it, and work to do once it commits. */ root?: Ctx; after?: (() => Promise<unknown>)[]; /** Lanes with new events, announced after commit. */ touched: Set<string> }
export type AuthedCtx = Ctx & { user: Actor };

/** Runs `fn` in a transaction, or joins the current one. Always use the ctx passed to `fn`. */
export async function tx<C extends Ctx, T>(ctx: C, fn: (c: C) => Promise<T>): Promise<T> {
  if (ctx.inTx) return fn(ctx);
  for (let attempt = 1; ; attempt++) {
    const after: (() => Promise<unknown>)[] = []; let out: T;
    try { out = await ctx.db.transaction((db) => fn({ ...ctx, db: db as unknown as DB, inTx: true, root: ctx, after })); } catch (e) {
      // Postgres undid everything because two requests waited for each other. Doing it again is safe and usually works.
      if (attempt >= 5 || !clashed(e)) throw e; await new Promise((r) => setTimeout(r, attempt * 20 + Math.random() * 40)); continue;
    }
    for (const f of after) await f();
    return out;
  }
}
const clashed = (e: unknown): boolean => { const x = e as { code?: string; cause?: unknown } | undefined; return !!x && (x.code === "40P01" || x.code === "40001" || (!!x.cause && clashed(x.cause))); };
/** One change at a time on a lane. "No key" matters: a plain update lock would clash with every new row that refers to the lane. */
export const lockLane = (c: Ctx, laneId: string) => c.db.select({ id: s.lanes.id }).from(s.lanes).where(eq(s.lanes.id, laneId)).for("no key update");

export const one = <T>(rows: T[], what = "That"): T => { if (!rows[0]) throw new AppError("not_found", `${what} was not found.`); return rows[0]; };
export const forbid = (message = "You do not have access to that."): never => { throw new AppError("forbidden", message); };
export const isPlatformAdmin = (ctx: AuthedCtx) => ctx.user.roles.includes("platform_admin");

export interface LaneAccess { laneId: string; roles: Role[]; shopIds: string[]; isAdmin: boolean }

/** The tenant wall: every lane read or write passes through here. */
export async function laneAccess(ctx: AuthedCtx, laneId: string, need?: Role[]): Promise<LaneAccess> {
  const rows = await ctx.db.select({ role: s.laneMembers.role, shopId: s.laneMembers.shopId }).from(s.laneMembers)
    .innerJoin(s.lanes, eq(s.lanes.id, s.laneMembers.laneId))
    .where(and(eq(s.laneMembers.laneId, laneId), eq(s.laneMembers.userId, ctx.user.id), isNull(s.laneMembers.removedAt), isNull(s.lanes.deletedAt)));
  const roles: Role[] = [...new Set(rows.map((r) => r.role as Role))];
  if (isPlatformAdmin(ctx)) roles.push("platform_admin");
  // A lane you are not in looks the same as one that does not exist.
  if (!roles.length) throw new AppError("not_found", "That lane was not found.");
  const a = { laneId, roles, shopIds: rows.flatMap((r) => (r.shopId ? [r.shopId] : [])), isAdmin: roles.includes("lane_admin") || roles.includes("platform_admin") };
  if (need && !need.some((r) => roles.includes(r)) && !roles.includes("platform_admin")) forbid();
  return a;
}
export const requireLaneAdmin = async (ctx: AuthedCtx, laneId: string) => { const a = await laneAccess(ctx, laneId); if (!a.isAdmin) forbid("Only the lane admin can do that."); return a; };

/** Only the owner sees inside a shop. Platform admins get no exception: a shop's stock and sales are its own. */
export async function ownShop(ctx: AuthedCtx, shopId: string) {
  return one(await ctx.db.select().from(s.shops).where(and(eq(s.shops.id, shopId), eq(s.shops.ownerId, ctx.user.id), isNull(s.shops.deletedAt))), "That shop");
}
export const myShopIds = async (ctx: AuthedCtx) => (await ctx.db.select({ id: s.shops.id }).from(s.shops).where(and(eq(s.shops.ownerId, ctx.user.id), isNull(s.shops.deletedAt)))).map((r) => r.id);
export async function laneOfShop(ctx: Ctx, shopId: string): Promise<string | null> {
  return (await ctx.db.select({ laneId: s.laneMembers.laneId }).from(s.laneMembers).where(and(eq(s.laneMembers.shopId, shopId), isNull(s.laneMembers.removedAt))))[0]?.laneId ?? null;
}
export async function myRider(ctx: AuthedCtx) {
  const r = (await ctx.db.select().from(s.riders).where(eq(s.riders.userId, ctx.user.id)))[0];
  if (!r) throw new AppError("bad_request", "Set up your rider profile first.");
  return r;
}

/* Live events */
const listeners = new Map<string, Set<() => void>>();
export function onLaneActivity(laneId: string, fn: () => void): () => void {
  const set = listeners.get(laneId) ?? new Set();
  listeners.set(laneId, set); set.add(fn);
  return () => { set.delete(fn); if (!set.size) listeners.delete(laneId); };
}
/** Call after commit. Other server instances pick the event up from the table on their next check. */
export const announce = (ctx: Ctx) => { for (const id of ctx.touched) for (const fn of listeners.get(id) ?? []) fn(); ctx.touched.clear(); };

/** Audience keys: `user:<id>`, `shop:<id>`, `admin`. An empty list means every shop and admin in the lane, so it must hold no customer data. */
export async function emit(ctx: Ctx, laneId: string, type: string, audience: string[], data: Record<string, unknown> = {}) {
  await ctx.db.insert(s.laneEvents).values({ laneId, type, audience: [...new Set(audience)], data });
  ctx.touched.add(laneId);
}
export async function notify(ctx: Ctx, userIds: (string | null | undefined)[], n: { type: string; title: string; body: string; href?: string }) {
  const ids = [...new Set(userIds.filter((u): u is string => !!u))];
  if (ids.length) await ctx.db.insert(s.notifications).values(ids.map((userId) => ({ userId, ...n, createdAt: ctx.now() })));
}
export async function shopOwners(ctx: Ctx, shopIds: string[]): Promise<string[]> {
  return shopIds.length ? (await ctx.db.select({ id: s.shops.ownerId }).from(s.shops).where(inArray(s.shops.id, shopIds))).map((r) => r.id) : [];
}

export const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;
export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
export const log = (level: "info" | "warn" | "error", msg: string, data: Record<string, unknown> = {}) => {
  if (process.env.NODE_ENV === "test" && level === "info") return;
  console[level === "info" ? "log" : level](JSON.stringify({ level, msg, at: new Date().toISOString(), ...data }));
};
