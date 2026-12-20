import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export * as schema from "./schema";
export * from "drizzle-orm";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export interface Connection { db: DB; driver: "postgres" | "pglite"; migrate(): Promise<string[]>; close(): Promise<void> }

/**
 * `DATABASE_URL` set: any Postgres over TCP, including Neon's pooled endpoint.
 * Unset: PGlite, a real Postgres compiled to WebAssembly, stored under `.data/`. It is for local development and
 * tests only: one process, one connection.
 */
export async function connect(opts: { url?: string; dataDir?: string; migrationsDir?: string; max?: number } = {}): Promise<Connection> {
  const dir = opts.migrationsDir ?? defaultMigrationsDir();
  if (opts.url) {
    const [{ drizzle }, pg] = await Promise.all([import("drizzle-orm/node-postgres"), import("pg")]);
    const pool = new pg.default.Pool({ connectionString: opts.url, max: opts.max ?? 10, idleTimeoutMillis: 20_000 });
    pool.on("error", (e) => console.error(JSON.stringify({ level: "error", msg: "idle database client failed", error: e.message })));
    return { db: drizzle(pool, { schema }) as unknown as DB, driver: "postgres", close: () => pool.end(), migrate: () => migrate(dir, async (text) => (await pool.query(text)).rows as Record<string, string>[]) };
  }
  const [{ drizzle }, { PGlite }] = await Promise.all([import("drizzle-orm/pglite"), import("@electric-sql/pglite")]);
  if (opts.dataDir) mkdirSync(opts.dataDir, { recursive: true });
  const client = await PGlite.create(opts.dataDir);
  return { db: drizzle(client, { schema }) as unknown as DB, driver: "pglite", close: () => client.close(), migrate: () => migrate(dir, async (text) => (await client.exec(text)).at(-1)?.rows as Record<string, string>[] ?? []) };
}

function defaultMigrationsDir(): string {
  for (const p of [process.env.MIGRATIONS_DIR, "packages/database/migrations", "../../packages/database/migrations", "../database/migrations", "migrations"]) {
    if (!p) continue;
    try { if (readdirSync(/* turbopackIgnore: true */ resolve(/* turbopackIgnore: true */ p)).some((f) => f.endsWith(".sql"))) return resolve(/* turbopackIgnore: true */ p); } catch { /* try the next one */ }
  }
  throw new Error("Migrations folder not found. Set MIGRATIONS_DIR.");
}

/** Applies each SQL file once, each inside its own transaction, and refuses to run if an applied file was edited. */
async function migrate(dir: string, run: (sql: string) => Promise<Record<string, string>[]>): Promise<string[]> {
  await run("create table if not exists _migrations (name text primary key, sha text not null, applied_at timestamptz not null default now())");
  const done = new Map((await run("select name, sha from _migrations")).map((r) => [r.name, r.sha]));
  const applied: string[] = [];
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const body = readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n"), sha = createHash("sha256").update(body).digest("hex");
    if (done.has(name)) { if (done.get(name) !== sha) throw new Error(`Migration ${name} was edited after it was applied. Add a new migration instead.`); continue; }
    await run(`begin;\n${body.replace(/--> statement-breakpoint/g, "")}\n;insert into _migrations(name, sha) values ('${name.replace(/'/g, "''")}', '${sha}');commit;`);
    applied.push(name);
  }
  return applied;
}
