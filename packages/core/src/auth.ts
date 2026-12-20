import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, ilike, inArray, isNull, lt, or, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, isValidPublicKey, keyFingerprint, randomToken, sha256Hex, type Role } from "@kiranaq/shared";
import { one, tx, type Actor, type AuthedCtx, type Ctx } from "./context";

const N = 2 ** 15, R = 8, P = 1, SESSION_DAYS = 30;
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string): Promise<string> { const salt = randomBytes(16); return `scrypt$${N}$${salt.toString("base64")}$${(await derive(pw, salt)).toString("base64")}`; }
async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, , salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64"), got = await derive(pw, Buffer.from(salt, "base64"));
  return want.length === got.length && timingSafeEqual(want, got);
}
let decoy: Promise<string> | undefined;

export async function userFromToken(ctx: Ctx, token: string): Promise<{ user: Actor; sessionId: string } | null> {
  const row = (await ctx.db.select({ id: s.users.id, email: s.users.email, isDemo: s.users.isDemo, sid: s.sessions.id, seen: s.sessions.lastSeenAt }).from(s.sessions).innerJoin(s.users, eq(s.users.id, s.sessions.userId))
    .where(and(eq(s.sessions.tokenHash, sha256Hex(token)), isNull(s.sessions.revokedAt), gt(s.sessions.expiresAt, ctx.now()), isNull(s.users.deletedAt))))[0];
  if (!row) return null;
  const roles = (await ctx.db.select({ role: s.userRoles.role }).from(s.userRoles).where(eq(s.userRoles.userId, row.id))).map((r) => r.role);
  if (ctx.now().getTime() - row.seen.getTime() > 300_000) await ctx.db.update(s.sessions).set({ lastSeenAt: ctx.now() }).where(eq(s.sessions.id, row.sid));
  return { user: { id: row.id, email: row.email, isDemo: row.isDemo, roles }, sessionId: row.sid };
}
export async function openSession(ctx: Ctx, userId: string, client: string, userAgent: string | null): Promise<string> {
  const token = randomToken();
  await ctx.db.insert(s.sessions).values({ userId, tokenHash: sha256Hex(token), client, userAgent: userAgent?.slice(0, 200) ?? null, expiresAt: new Date(ctx.now().getTime() + SESSION_DAYS * 86_400_000) });
  return token;
}
async function issueLink(ctx: Ctx, user: { id: string; email: string }, kind: "verify_email" | "reset_password"): Promise<string | null> {
  const token = randomToken(), reset = kind === "reset_password", url = `${ctx.env.appUrl}/${reset ? "reset" : "verify-email"}?token=${token}`;
  await ctx.db.insert(s.authTokens).values({ userId: user.id, kind, tokenHash: sha256Hex(token), expiresAt: new Date(ctx.now().getTime() + (reset ? 3_600_000 : 86_400_000 * 2)) });
  if (ctx.env.mail) { await ctx.env.mail({ to: user.email, subject: reset ? "Reset your KiranaQ password" : "Confirm your email for KiranaQ", text: reset ? `Set a new password within an hour:\n${url}\n\nIf you did not ask for this, ignore this email.` : `Confirm your email address:\n${url}` }); return null; }
  return ctx.env.production ? null : url;
}
async function spendToken(ctx: Ctx, token: string, kind: "verify_email" | "reset_password"): Promise<string> {
  const row = (await ctx.db.update(s.authTokens).set({ usedAt: ctx.now() }).where(and(eq(s.authTokens.tokenHash, sha256Hex(token)), eq(s.authTokens.kind, kind), isNull(s.authTokens.usedAt), gt(s.authTokens.expiresAt, ctx.now()))).returning({ userId: s.authTokens.userId }))[0];
  if (!row) throw new AppError("bad_request", "This link has expired or was already used. Ask for a new one.");
  return row.userId;
}

export async function userView(ctx: Ctx, id: string): Promise<View<"UserView">> {
  const r = one(await ctx.db.select().from(s.users).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.users.id)).where(eq(s.users.id, id)), "That account"), p = r.user_profiles;
  const roles = (await ctx.db.select({ role: s.userRoles.role }).from(s.userRoles).where(eq(s.userRoles.userId, id))).map((x) => x.role);
  return { id, email: r.users.email, name: p.name, phone: p.phone, language: p.language, roles, emailVerified: !!r.users.emailVerifiedAt, isDemo: r.users.isDemo, address: p.address, lat: p.lat, lng: p.lng };
}
export async function meView(ctx: Ctx, id: string): Promise<View<"MeView">> {
  const user = await userView(ctx, id);
  const members = await ctx.db.select({ lane: s.lanes, role: s.laneMembers.role }).from(s.laneMembers).innerJoin(s.lanes, eq(s.lanes.id, s.laneMembers.laneId)).where(and(eq(s.laneMembers.userId, id), isNull(s.laneMembers.removedAt), isNull(s.lanes.deletedAt))).orderBy(s.laneMembers.createdAt);
  const lanes = new Map<string, View<"MeView">["lanes"][number]>();
  for (const m of members) { const l = lanes.get(m.lane.id) ?? { id: m.lane.id, name: m.lane.name, area: m.lane.area, roles: [], isDemo: m.lane.isDemo, hubShopId: m.lane.hubShopId }; if (!l.roles.includes(m.role)) l.roles.push(m.role); lanes.set(m.lane.id, l); }
  const shops = await ctx.db.select({ id: s.shops.id, name: s.shops.name, verification: s.shops.verification, laneId: s.laneMembers.laneId }).from(s.shops).leftJoin(s.laneMembers, and(eq(s.laneMembers.shopId, s.shops.id), isNull(s.laneMembers.removedAt))).where(and(eq(s.shops.ownerId, id), isNull(s.shops.deletedAt))).orderBy(s.shops.createdAt);
  const rider = (await ctx.db.select({ id: s.riders.id }).from(s.riders).where(eq(s.riders.userId, id)))[0];
  return { user, lanes: [...lanes.values()], shops, riderId: rider?.id ?? null };
}

export async function createUser(ctx: Ctx, u: { email: string; password: string; /** Skips hashing when many accounts share one unusable password. */ passwordHash?: string; name: string; phone?: string; roles: Role[]; language?: string; isDemo?: boolean; verified?: boolean; address?: string; lat?: number; lng?: number }): Promise<string> {
  const hash = u.passwordHash ?? (await hashPassword(u.password));
  return tx(ctx, async (c) => {
    const row = (await c.db.insert(s.users).values({ email: u.email.toLowerCase(), passwordHash: hash, isDemo: u.isDemo ?? false, emailVerifiedAt: u.verified ? c.now() : null }).onConflictDoNothing().returning({ id: s.users.id }))[0];
    if (!row) throw new AppError("conflict", "An account with this email already exists. Sign in instead.");
    await c.db.insert(s.userProfiles).values({ userId: row.id, name: u.name, phone: u.phone, language: u.language ?? "en", address: u.address, lat: u.lat, lng: u.lng });
    await c.db.insert(s.userRoles).values(u.roles.map((role) => ({ userId: row.id, role })));
    return row.id;
  });
}

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
export async function register(ctx: Ctx, { body }: H<"auth.register">, ua: string | null) {
  const id = await createUser(ctx, { ...body, roles: [body.role] });
  const devLink = await issueLink(ctx, { id, email: body.email }, "verify_email");
  return { me: await meView(ctx, id), token: await openSession(ctx, id, body.client, ua), devLink };
}
export async function login(ctx: Ctx, { body }: H<"auth.login">, ua: string | null) {
  const u = (await ctx.db.select().from(s.users).where(and(sql`lower(${s.users.email}) = ${body.email}`, isNull(s.users.deletedAt))))[0];
  // Spend the same time whether or not the account exists, so timing reveals nothing.
  const ok = await checkPassword(body.password, u?.passwordHash ?? (await (decoy ??= hashPassword(randomToken()))));
  if (!u || !ok) throw new AppError("unauthenticated", "That email and password do not match.");
  return { me: await meView(ctx, u.id), token: await openSession(ctx, u.id, body.client, ua), devLink: null };
}
export async function logout(ctx: AuthedCtx) { if (ctx.sessionId) await ctx.db.update(s.sessions).set({ revokedAt: ctx.now() }).where(eq(s.sessions.id, ctx.sessionId)); return { ok: true as const }; }
export async function forgot(ctx: Ctx, { body }: H<"auth.forgot">) {
  const u = (await ctx.db.select({ id: s.users.id, email: s.users.email }).from(s.users).where(and(sql`lower(${s.users.email}) = ${body.email}`, isNull(s.users.deletedAt), eq(s.users.isDemo, false))))[0];
  return { ok: true as const, devLink: u ? await issueLink(ctx, u, "reset_password") : null };
}
export const reset = async (ctx: Ctx, { body }: H<"auth.reset">) => {
  const passwordHash = await hashPassword(body.password);
  return tx(ctx, async (c) => {
    const id = await spendToken(c, body.token, "reset_password");
    await c.db.update(s.users).set({ passwordHash, emailVerifiedAt: sql`coalesce(${s.users.emailVerifiedAt}, now())` }).where(eq(s.users.id, id));
    await c.db.update(s.sessions).set({ revokedAt: c.now() }).where(and(eq(s.sessions.userId, id), isNull(s.sessions.revokedAt)));
    return { ok: true as const };
  });
};
export async function verifyEmail(ctx: Ctx, { body }: H<"auth.verifyEmail">) { const id = await spendToken(ctx, body.token, "verify_email"); await ctx.db.update(s.users).set({ emailVerifiedAt: ctx.now() }).where(eq(s.users.id, id)); return { ok: true as const }; }
export const resendVerification = async (ctx: AuthedCtx) => ({ ok: true as const, devLink: await issueLink(ctx, ctx.user, "verify_email") });

export async function sessions(ctx: AuthedCtx) {
  const rows = await ctx.db.select().from(s.sessions).where(and(eq(s.sessions.userId, ctx.user.id), isNull(s.sessions.revokedAt), gt(s.sessions.expiresAt, ctx.now()))).orderBy(desc(s.sessions.lastSeenAt)).limit(30);
  return rows.map((r) => ({ id: r.id, client: r.client, userAgent: r.userAgent, lastSeenAt: r.lastSeenAt, current: r.id === ctx.sessionId }));
}
export async function revokeSession(ctx: AuthedCtx, { params }: H<"auth.revokeSession">) { await ctx.db.update(s.sessions).set({ revokedAt: ctx.now() }).where(and(eq(s.sessions.id, params.id), eq(s.sessions.userId, ctx.user.id))); return { ok: true as const }; }

export async function updateProfile(ctx: AuthedCtx, { body }: H<"users.update">) { if (Object.keys(body).length) await ctx.db.update(s.userProfiles).set(body).where(eq(s.userProfiles.userId, ctx.user.id)); return userView(ctx, ctx.user.id); }
export async function addRole(ctx: AuthedCtx, { body }: H<"users.addRole">) { await ctx.db.insert(s.userRoles).values({ userId: ctx.user.id, role: body.role }).onConflictDoNothing(); return meView(ctx, ctx.user.id); }
export async function listUsers(ctx: AuthedCtx, { query }: H<"users.list">) {
  const rows = await ctx.db.select({ id: s.users.id, createdAt: s.users.createdAt }).from(s.users).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.users.id))
    .where(and(isNull(s.users.deletedAt), eq(s.users.isDemo, false), query.cursor ? lt(s.users.id, query.cursor) : undefined, query.q ? or(ilike(s.users.email, `%${query.q}%`), ilike(s.userProfiles.name, `%${query.q}%`)) : undefined)).orderBy(desc(s.users.id)).limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  return { items: await Promise.all(page.map(async (r) => ({ ...(await userView(ctx, r.id)), createdAt: r.createdAt }))), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null };
}

const deviceView = (d: typeof s.devices.$inferSelect) => ({ id: d.id, name: d.name, platform: d.platform, keyBacking: d.keyBacking, fingerprint: keyFingerprint(d.publicKey), createdAt: d.createdAt });
export async function registerDevice(ctx: AuthedCtx, { body }: H<"devices.register">) {
  if (!isValidPublicKey(body.publicKey)) throw new AppError("validation", "That is not a valid P-256 public key.");
  const prior = (await ctx.db.select().from(s.devices).where(eq(s.devices.publicKey, body.publicKey)))[0];
  if (prior) { if (prior.userId !== ctx.user.id || prior.revokedAt) throw new AppError("conflict", "That key cannot be registered. Create a new one."); return deviceView(prior); }
  return deviceView((await ctx.db.insert(s.devices).values({ userId: ctx.user.id, ...body }).returning())[0]!);
}
export const listDevices = async (ctx: AuthedCtx) => (await ctx.db.select().from(s.devices).where(and(eq(s.devices.userId, ctx.user.id), isNull(s.devices.revokedAt))).orderBy(desc(s.devices.createdAt))).map(deviceView);
export async function savePushToken(ctx: AuthedCtx, { params, body }: H<"devices.push">) { await ctx.db.update(s.devices).set({ pushToken: body.token, lastSeenAt: ctx.now() }).where(and(eq(s.devices.id, params.id), eq(s.devices.userId, ctx.user.id))); return { ok: true as const }; }
export async function revokeDevice(ctx: AuthedCtx, { params }: H<"devices.revoke">) { await ctx.db.update(s.devices).set({ revokedAt: ctx.now(), pushToken: null }).where(and(eq(s.devices.id, params.id), eq(s.devices.userId, ctx.user.id))); return { ok: true as const }; }
/** The signing key behind a device id, if it belongs to this user and is still trusted. */
export async function trustedDevice(ctx: Ctx, userId: string, deviceId: string) {
  const d = (await ctx.db.select().from(s.devices).where(and(eq(s.devices.id, deviceId), eq(s.devices.userId, userId), isNull(s.devices.revokedAt))))[0];
  if (!d) throw new AppError("forbidden", "This device's signing key is not registered to you.");
  return d;
}
export const pushTokens = async (ctx: Ctx, userIds: string[]) => userIds.length ? (await ctx.db.select({ t: s.devices.pushToken }).from(s.devices).where(and(inArray(s.devices.userId, userIds), isNull(s.devices.revokedAt)))).flatMap((d) => (d.t ? [d.t] : [])) : [];
