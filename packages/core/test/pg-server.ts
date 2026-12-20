import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Starts a throwaway Postgres, unless TEST_DATABASE_URL already points at one. */
export default async function setup() {
  if (process.env.TEST_DATABASE_URL) return;
  const { default: EmbeddedPostgres } = await import("embedded-postgres"), port = 54_329;
  const pg = new EmbeddedPostgres({ databaseDir: mkdtempSync(join(tmpdir(), "kq-pg-")), user: "postgres", password: "postgres", port, persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
  await pg.initialise(); await pg.start();
  process.env.TEST_DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  return () => pg.stop();
}
