import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { AwsClient } from "aws4fetch";
import { z } from "zod";
import { GrokProvider } from "@kiranaq/ai-core";
import type { Env, Mail, Storage } from "./context";
import { log } from "./context";

/* Every outside service sits behind a small interface with a working local fallback, so the app runs with no accounts at all. */

const blank = (v: unknown) => (v === "" ? undefined : v);
const opt = z.preprocess(blank, z.string().optional());
const EnvVars = z.object({
  NODE_ENV: z.string().default("development"), DATABASE_URL: opt, AUTH_SECRET: z.preprocess(blank, z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional()), NEXT_PUBLIC_APP_URL: z.preprocess(blank, z.url().optional()),
  GROK_API_KEY: opt, GROK_MODEL: z.preprocess(blank, z.string().default("grok-4.7")), GROK_BASE_URL: opt,
  STORAGE_ENDPOINT: opt, STORAGE_ACCESS_KEY: opt, STORAGE_SECRET_KEY: opt, STORAGE_REGION: z.preprocess(blank, z.string().default("auto")), REDIS_URL: opt,
  RESEND_API_KEY: opt, MAIL_FROM: opt, CRON_SECRET: opt, DEMO_MODE: z.preprocess(blank, z.enum(["on", "off"]).default("on")), DATA_DIR: opt, EXPO_ACCESS_TOKEN: opt, VERCEL_PROJECT_PRODUCTION_URL: opt,
});
export interface Settings extends Env { databaseUrl?: string; dataDir: string; redisUrl?: string; cronSecret?: string }

export function diskStorage(dir: string): Storage {
  const root = resolve(dir), at = (key: string) => { const p = resolve(root, key); if (!p.startsWith(root + sep)) throw new Error("bad storage key"); return p; };
  return { put: async (k, bytes) => { const p = at(k); await mkdir(dirname(p), { recursive: true }); await writeFile(p, bytes); }, get: async (k) => { try { return new Uint8Array(await readFile(at(k))); } catch { return null; } } };
}
/** Any S3-compatible store: R2, S3, MinIO, Backblaze. `endpoint` includes the bucket. */
export function s3Storage(o: { endpoint: string; accessKeyId: string; secretAccessKey: string; region: string; fetch?: typeof fetch }): Storage {
  const aws = new AwsClient({ accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey, region: o.region, service: "s3" }), base = o.endpoint.replace(/\/$/, "");
  const send = async (key: string, init?: RequestInit) => (o.fetch ?? fetch)(await aws.sign(`${base}/${key}`, init));
  return {
    put: async (k, bytes, type) => { const r = await send(k, { method: "PUT", body: bytes as BodyInit, headers: { "content-type": type } }); if (!r.ok) throw new Error(`storage write failed: ${r.status}`); },
    get: async (k) => { const r = await send(k); if (r.status === 404) return null; if (!r.ok) throw new Error(`storage read failed: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); },
  };
}
export const resendMail = (key: string, from: string, f: typeof fetch = fetch) => async (m: Mail) => {
  const r = await f("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ from, to: m.to, subject: m.subject, text: m.text }) });
  if (!r.ok) log("error", "email failed", { status: r.status }); // the address and link are never logged
};
export const expoPush = (accessToken?: string, f: typeof fetch = fetch) => async (tokens: string[], n: { title: string; body: string; href?: string }) => {
  const to = tokens.filter((t) => /^Expo(nent)?PushToken\[/.test(t));
  if (!to.length) return;
  const r = await f("https://exp.host/--/api/v2/push/send", { method: "POST", headers: { "content-type": "application/json", ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) }, body: JSON.stringify({ to, title: n.title, body: n.body, data: { href: n.href }, sound: "default" }) });
  if (!r.ok) throw new Error(`push service answered ${r.status}`);
};

/** In development a secret is made once and kept in the data folder. Production refuses to start without one. */
function devSecret(dir: string): string {
  const p = join(dir, "auth-secret");
  if (existsSync(p)) return readFileSync(p, "utf8");
  mkdirSync(dir, { recursive: true });
  const v = randomBytes(32).toString("hex"); writeFileSync(p, v, { mode: 0o600 });
  return v;
}
export function loadSettings(raw: Record<string, string | undefined> = process.env): Settings {
  const p = EnvVars.safeParse(raw);
  if (!p.success) throw new Error(`Configuration problem: ${p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const e = p.data, production = e.NODE_ENV === "production", dataDir = resolve(e.DATA_DIR ?? (existsSync("pnpm-workspace.yaml") ? ".data" : "../../.data"));
  if (production && !e.AUTH_SECRET) throw new Error("Set AUTH_SECRET before starting in production.");
  return {
    databaseUrl: e.DATABASE_URL, dataDir, redisUrl: e.REDIS_URL, cronSecret: e.CRON_SECRET, authSecret: e.AUTH_SECRET ?? devSecret(dataDir),
    appUrl: (e.NEXT_PUBLIC_APP_URL ?? (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, ""), production, demo: e.DEMO_MODE === "on", driver: e.DATABASE_URL ? "postgres" : "pglite",
    ai: e.GROK_API_KEY ? new GrokProvider({ apiKey: e.GROK_API_KEY, model: e.GROK_MODEL, baseUrl: e.GROK_BASE_URL }) : null,
    mail: e.RESEND_API_KEY && e.MAIL_FROM ? resendMail(e.RESEND_API_KEY, e.MAIL_FROM) : null, push: expoPush(e.EXPO_ACCESS_TOKEN),
    storage: e.STORAGE_ENDPOINT && e.STORAGE_ACCESS_KEY && e.STORAGE_SECRET_KEY ? s3Storage({ endpoint: e.STORAGE_ENDPOINT, accessKeyId: e.STORAGE_ACCESS_KEY, secretAccessKey: e.STORAGE_SECRET_KEY, region: e.STORAGE_REGION }) : diskStorage(join(dataDir, "files")),
  };
}

/** Tells other server instances that a lane changed. Without Redis they notice on their next database check, a few seconds later. */
export interface Bus { publish(laneId: string): void; close(): Promise<void> }
export async function redisBus(url: string, onLane: (laneId: string) => void): Promise<Bus> {
  const { Redis } = await import("ioredis");
  const pub = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true }), sub = new Redis(url, { lazyConnect: true });
  for (const c of [pub, sub]) c.on("error", (e: Error) => log("warn", "redis unavailable; live updates fall back to polling", { error: e.message }));
  sub.on("message", (_: string, laneId: string) => onLane(laneId));
  await sub.connect().then(() => sub.subscribe("kiranaq:lanes")).catch(() => undefined);
  await pub.connect().catch(() => undefined);
  return { publish: (id) => { pub.publish("kiranaq:lanes", id).catch(() => undefined); }, close: async () => { pub.disconnect(); sub.disconnect(); } };
}
