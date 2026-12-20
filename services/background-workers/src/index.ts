import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createApp, handle } from "@kiranaq/core";

/*
 * Runs the regular sweep: expired holds, waiting orders, nightly netting, plan renewals, old demo lanes, push messages.
 * With DATABASE_URL it works on the database directly. Without it the embedded database belongs to the web server, which
 * only one process may open, so the worker asks that server to do the sweep.
 */
for (const f of [".env.local", ".env", "../../apps/web/.env.local", "../../.env.local", "../../.env"]) if (existsSync(resolve(f))) process.loadEnvFile(resolve(f));
const EVERY_MS = 30_000, once = process.argv.includes("--once"), say = (level: string, message: string, more: object = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), level, service: "worker", message, ...more }));
const secret = process.env.CRON_SECRET, base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
if (!secret) { say("error", "CRON_SECRET is not set. The worker and the server need the same one."); process.exit(1); }
const app = process.env.DATABASE_URL ? await createApp({ timers: false, migrate: false }) : null;
const sweep = async () => {
  const req = new Request(`${base}/api/jobs`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }), r = await (app ? handle(app, req) : fetch(req));
  if (!r.ok) throw new Error(`The sweep answered ${r.status}${r.status === 404 ? ". Is CRON_SECRET the same on both sides?" : ""}`); return (await r.json()) as Record<string, number>;
};
let stop = false, wake = () => undefined as void; for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { stop = true; wake(); });
say("info", "worker started", { mode: app ? "database" : "server", everyMs: once ? null : EVERY_MS });
do {
  const t = performance.now(); try { const done = await sweep(); if (once || Object.values(done).some((n) => n)) say("info", "sweep", { ...done, ms: Math.round(performance.now() - t) }); } catch (e) { say("error", "sweep failed", { error: (e as Error).message }); if (once) process.exitCode = 1; }
  if (!once && !stop) await new Promise<void>((r) => { const id = setTimeout(r, EVERY_MS); wake = () => { clearTimeout(id); r(); }; });
} while (!once && !stop);
await app?.close(); say("info", "worker stopped");
