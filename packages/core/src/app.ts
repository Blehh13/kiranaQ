import { join } from "node:path";
import { connect, type Connection, type DB } from "@kiranaq/database";
import { loadSettings, redisBus, type Bus, type Settings } from "./adapters";
import { announce, log, type Env } from "./context";
import { newCtx } from "./http";
import { runJobs, seedBase } from "./system";

export interface App { db: DB; env: Env; now: () => Date; cronSecret?: string; bus: Bus | null; later: (f: () => Promise<unknown>) => void; close: () => Promise<void> }
export interface AppOptions { settings?: Partial<Settings>; connection?: Connection; now?: () => Date; timers?: boolean; migrate?: boolean }


/** Opens the database, brings the schema up to date and adds reference data. */
export async function createApp(o: AppOptions = {}): Promise<App> {
  const set: Settings = { ...loadSettings(), ...o.settings }, conn = o.connection ?? (await connect({ url: set.databaseUrl, dataDir: join(set.dataDir, "pg") }));
  // The embedded database is migrated on start. A shared one is migrated by a deploy step, unless asked.
  if (o.migrate ?? (conn.driver === "pglite" || process.env.AUTO_MIGRATE === "1")) { const ran = await conn.migrate(); if (ran.length) log("info", "migrations applied", { ran }); }
  const running = new Set<Promise<unknown>>();
  const app: App = {
    db: conn.db, env: { ...set, driver: conn.driver }, now: o.now ?? (() => new Date()), cronSecret: set.cronSecret, bus: null,
    later: (f) => { const p = f().catch((e: unknown) => log("warn", "background task failed", { error: String(e) })).finally(() => running.delete(p)); running.add(p); },
    close: async () => { clearInterval(timer); await Promise.all(running); await app.bus?.close(); await conn.close(); },
  };
  if (set.redisUrl) app.bus = await redisBus(set.redisUrl, (id) => { const c = newCtx(app); c.touched.add(id); announce(c); });
  await seedBase(newCtx(app));
  let timer: ReturnType<typeof setInterval> | undefined, sweeping = false;
  if (o.timers) {
    timer = setInterval(() => {
      if (sweeping) return;
      sweeping = true;
      const c = newCtx(app);
      app.later(() => runJobs(c).then(() => { for (const id of c.touched) app.bus?.publish(id); announce(c); }).finally(() => { sweeping = false; }));
    }, 30_000);
    timer.unref?.();
  }
  return app;
}

/** One app per server process. Hot reload in development must not open the embedded database twice. */
const G = globalThis as unknown as { __kiranaq?: Promise<App> };
export const getApp = (): Promise<App> => (G.__kiranaq ??= createApp({ timers: !process.env.VERCEL }).catch((e: unknown) => { G.__kiranaq = undefined; throw e; }));
