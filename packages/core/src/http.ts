import { and, asc, eq, gt, max, schema as s, sql } from "@kiranaq/database";
import { contract, type Endpoint, type Name } from "@kiranaq/api-client";
import { AppError, constantTimeEqual, sha256Hex } from "@kiranaq/shared";
import { announce, laneAccess, log, onLaneActivity, type AuthedCtx, type Ctx } from "./context";
import { userFromToken } from "./auth";
import { handlers } from "./api";
import { flushPush, runJobs } from "./system";
import type { App } from "./app";

export const SESSION_COOKIE = "kq_session";
const MAX_BODY = 3_000_000;

/* Routing: literal segments win over parameters, so /orders/parse never reaches /orders/:id. */
interface Route { name: Name; ep: Endpoint; parts: string[] }
const routes: Route[] = (Object.entries(contract) as [Name, Endpoint][]).map(([name, ep]) => ({ name, ep, parts: ep.path.split("/").slice(1) }))
  .sort((a, b) => a.parts.filter((p) => p.startsWith(":")).length - b.parts.filter((p) => p.startsWith(":")).length);
export function match(method: string, path: string): { route: Route; params: Record<string, string> } | null {
  const parts = path.replace(/\/+$/, "").split("/").slice(1);
  for (const route of routes) {
    if (route.ep.method !== method || route.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (route.parts.every((p, i) => { if (!p.startsWith(":")) return p === parts[i]; try { params[p.slice(1)] = decodeURIComponent(parts[i]!); } catch { return false; } return !!parts[i]; })) return { route, params };
  }
  return null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, FREE_PARAMS = new Set(["code"]);

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const fail = (e: AppError, headers?: Record<string, string>) => json({ error: { code: e.code, message: e.message, ...(e.details !== undefined && e.status < 500 ? { details: e.details } : {}) } }, e.status, headers);
const cookie = (req: Request) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
const clientIp = (req: Request) => req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
export const newCtx = (app: App): Ctx => ({ db: app.db, env: app.env, user: null, sessionId: null, now: app.now, touched: new Set() });

async function authenticate(ctx: Ctx, req: Request): Promise<void> {
  const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1], fromCookie = cookie(req), token = bearer ?? fromCookie;
  if (!token) return;
  const r = await userFromToken(ctx, token);
  if (r) { ctx.user = r.user; ctx.sessionId = r.sessionId; }
}
/** A cookie travels with any request a browser makes, so a write that uses one must come from our own pages. */
function sameOrigin(app: App, req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) { if (req.headers.get("sec-fetch-site") === "cross-site") throw new AppError("forbidden", "This request came from another site."); return; }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin !== new URL(app.env.appUrl).origin && new URL(origin).host !== host) throw new AppError("forbidden", "This request came from another site.");
}
async function rateLimit(ctx: Ctx, name: string, who: string, limit: number) {
  const now = ctx.now(), bucket = sha256Hex(`${name}:${who}`).slice(0, 32), resetAt = new Date(now.getTime() + 60_000); // addresses are stored only as hashes
  const r = (await ctx.db.insert(s.rateLimits).values({ bucket, count: 1, resetAt }).onConflictDoUpdate({ target: s.rateLimits.bucket, set: { count: sql`case when ${s.rateLimits.resetAt} < ${now.toISOString()}::timestamptz then 1 else ${s.rateLimits.count} + 1 end`, resetAt: sql`case when ${s.rateLimits.resetAt} < ${now.toISOString()}::timestamptz then ${resetAt.toISOString()}::timestamptz else ${s.rateLimits.resetAt} end` } }).returning())[0]!;
  if (r.count > limit) throw new AppError("rate_limited", "Too many tries. Wait a minute and try again.", { retryAfterSec: Math.ceil((r.resetAt.getTime() - now.getTime()) / 1000) });
}
async function readBody(req: Request): Promise<{ raw: string; data: unknown }> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new AppError("bad_request", "That request is too large.");
  const raw = await req.text();
  if (raw.length > MAX_BODY) throw new AppError("bad_request", "That request is too large.");
  if (!raw) return { raw, data: {} };
  try { return { raw, data: JSON.parse(raw) }; } catch { throw new AppError("bad_request", "The request was not valid JSON."); }
}
function parse<T>(schema: { safeParse(v: unknown): { success: boolean; data?: T; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, v: unknown): T {
  const r = schema.safeParse(v);
  if (r.success) return r.data as T;
  const issues = r.error!.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
  throw new AppError("validation", issues[0] ? `${issues[0].field ? `${issues[0].field}: ` : ""}${issues[0].message}` : "Check the details and try again.", issues);
}

/** Every request to /api passes through here: route, sign-in, role, limit, validation, handler, response check, audit. */
export async function handle(app: App, req: Request): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/^\/api/, ""), ctx = newCtx(app), t0 = performance.now();
  if (req.method === "GET" && path === "/events") return events(app, req, url);
  if (path === "/jobs") return jobs(app, req);
  const m = match(req.method, path);
  if (!m) return fail(new AppError("not_found", "There is nothing here."));
  const { name, ep } = m.route, write = ep.method !== "GET";
  let ok = true, response: Response;
  try {
    await authenticate(ctx, req);
    if (write && !req.headers.get("authorization")) sameOrigin(app, req);
    if (ep.auth !== false) {
      if (!ctx.user) throw new AppError("unauthenticated", "Sign in to continue.");
      const need = ep.auth;
      if (need !== true && !ctx.user.roles.some((r) => r === "platform_admin" || need.includes(r))) throw new AppError("forbidden", "Your account does not have access to that.");
    }
    for (const [k, v] of Object.entries(m.params)) if (!FREE_PARAMS.has(k) && !UUID.test(v)) throw new AppError("not_found", "That was not found.");
    if (ep.rate) await rateLimit(ctx, name, ctx.user?.id ?? clientIp(req), ep.rate);
    const q: Record<string, string> = Object.fromEntries(url.searchParams), query = ep.query ? parse(ep.query, q) : undefined;
    const { raw, data } = ep.body ? await readBody(req) : { raw: "", data: undefined }, body = ep.body ? parse(ep.body, data) : undefined;
    const idem = ep.idempotent ? req.headers.get("idempotency-key") : null;
    if (idem && !/^[\w-]{8,80}$/.test(idem)) throw new AppError("bad_request", "The idempotency key is not valid.");
    const run = handlers[name] as (c: Ctx, a: unknown, meta: { userAgent: string | null }) => Promise<unknown>;
    const act = async () => ep.res.parse(await run(ctx, { params: m.params, query, body }, { userAgent: req.headers.get("user-agent") }));
    let out = idem && ctx.user ? await once(ctx as AuthedCtx, idem, name, sha256Hex(`${path}\n${raw}`), act) : await act();
    const headers: Record<string, string> = {};
    if (name === "auth.register" || name === "auth.login" || name === "demo.persona") {
      const session = out as { token: string | null };
      if ((body as { client: string }).client === "web") { headers["set-cookie"] = setCookie(app, session.token!, 30 * 86_400); out = { ...session, token: null }; } // browsers never see the token
    }
    if (name === "auth.logout") headers["set-cookie"] = setCookie(app, "", 0);
    response = json(out, 200, headers);
  } catch (e) {
    ok = false;
    if (e instanceof AppError) response = fail(e, e.code === "rate_limited" ? { "retry-after": String((e.details as { retryAfterSec: number }).retryAfterSec) } : undefined);
    else { log("error", "request failed", { endpoint: name, error: e instanceof Error ? (e.stack ?? e.message) : String(e) }); response = fail(new AppError("internal", "Something went wrong on our side. Please try again.")); }
  }
  for (const id of ctx.touched) app.bus?.publish(id);
  const changed = ctx.touched.size > 0;
  announce(ctx);
  if (write) {
    try { await app.db.insert(s.auditLogs).values({ userId: ctx.user?.id, action: name, target: Object.values(m.params)[0], ok, ms: performance.now() - t0, createdAt: app.now() }); } catch (e) { log("warn", "audit write failed", { error: String(e) }); }
    if (changed && app.env.push) app.later(() => flushPush(newCtx(app)));
  }
  return response;
}
const setCookie = (app: App, v: string, maxAge: number) => `${SESSION_COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${app.env.appUrl.startsWith("https:") ? "; Secure" : ""}`;

/** Runs `act` at most once per key. A retry gets the stored answer; a different request under the same key is refused. */
async function once(ctx: AuthedCtx, key: string, endpoint: string, requestHash: string, act: () => Promise<unknown>): Promise<unknown> {
  const mine = and(eq(s.idempotencyKeys.userId, ctx.user.id), eq(s.idempotencyKeys.key, key));
  const claimed = await ctx.db.insert(s.idempotencyKeys).values({ key, userId: ctx.user.id, endpoint, requestHash, createdAt: ctx.now() }).onConflictDoNothing().returning({ key: s.idempotencyKeys.key });
  if (!claimed.length) {
    const prior = (await ctx.db.select().from(s.idempotencyKeys).where(mine))[0];
    if (prior && prior.requestHash !== requestHash) throw new AppError("validation", "That key was already used for a different request.");
    if (!prior?.response) throw new AppError("conflict", "That request is still being processed.");
    return prior.response;
  }
  try { const out = await act(); await ctx.db.update(s.idempotencyKeys).set({ response: out }).where(mine); return out; }
  catch (e) { await ctx.db.delete(s.idempotencyKeys).where(mine); throw e; }
}

/** Runs the background sweep. Called by a cron schedule or the worker, with the shared secret. */
async function jobs(app: App, req: Request): Promise<Response> {
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!app.cronSecret || !constantTimeEqual(given, app.cronSecret)) return fail(new AppError("not_found", "There is nothing here."));
  const ctx = newCtx(app), done = await runJobs(ctx);
  for (const id of ctx.touched) app.bus?.publish(id);
  announce(ctx);
  return json(done);
}

/* Live updates over Server-Sent Events. Each event carries only ids; the screen then refetches through the normal checks. */
const STREAM_MS = 240_000, POLL_MS = 5_000;
async function events(app: App, req: Request, url: URL): Promise<Response> {
  const ctx = newCtx(app), laneId = url.searchParams.get("laneId") ?? "";
  try {
    await authenticate(ctx, req);
    if (!ctx.user) throw new AppError("unauthenticated", "Sign in to continue.");
    if (!UUID.test(laneId)) throw new AppError("not_found", "That lane was not found.");
    const a = await laneAccess(ctx as AuthedCtx, laneId), staff = a.isAdmin || a.roles.includes("shopkeeper");
    const keys = new Set([`user:${ctx.user.id}`, ...a.shopIds.map((x) => `shop:${x}`), ...(a.isAdmin ? ["admin"] : [])]);
    const last = Number(req.headers.get("last-event-id") ?? url.searchParams.get("after") ?? NaN);
    let seq = Number.isFinite(last) ? last : ((await ctx.db.select({ m: max(s.laneEvents.seq) }).from(s.laneEvents).where(eq(s.laneEvents.laneId, laneId)))[0]?.m ?? 0);
    const enc = new TextEncoder();
    let stop = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(ctl) {
        let closed = false, busy = false, again = false;
        const write = (t: string) => { if (!closed) try { ctl.enqueue(enc.encode(t)); } catch { stop(); } };
        const drain = async () => {
          if (busy) { again = true; return; }
          busy = true;
          try {
            do {
              again = false;
              const rows = await app.db.select().from(s.laneEvents).where(and(eq(s.laneEvents.laneId, laneId), gt(s.laneEvents.seq, seq))).orderBy(asc(s.laneEvents.seq)).limit(200);
              for (const r of rows) { seq = r.seq; if (r.audience.length ? r.audience.some((k) => keys.has(k)) : staff) write(`id: ${r.seq}\nevent: lane\ndata: ${JSON.stringify({ type: r.type, data: r.data, at: r.createdAt })}\n\n`); }
            } while (again && !closed);
          } catch (e) { log("warn", "event stream read failed", { error: String(e) }); } finally { busy = false; }
        };
        const off = onLaneActivity(laneId, () => void drain()), poll = setInterval(() => { write(": keep-alive\n\n"); void drain(); }, POLL_MS);
        // Close before a serverless limit does it for us; the browser reconnects and resumes from the last id.
        const end = setTimeout(() => stop(), STREAM_MS);
        stop = () => { if (closed) return; closed = true; off(); clearInterval(poll); clearTimeout(end); try { ctl.close(); } catch { /* already closed */ } };
        req.signal.addEventListener("abort", () => stop());
        write("retry: 2000\n\n"); void drain();
      },
      cancel() { stop(); },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  } catch (e) { return fail(e instanceof AppError ? e : new AppError("internal", "Live updates are not available right now.")); }
}
