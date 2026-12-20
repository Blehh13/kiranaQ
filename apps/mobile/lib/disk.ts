import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import { getRandomValues } from "expo-crypto";
import type { Records } from "./records";

/** Small secrets: the sign-in token, the database key and the software signing key. Encrypted with a key held by the phone's Keystore. */
export const readNow = (k: string) => { try { return SecureStore.getItem(k); } catch { return null; } };
export const secrets = { get: (k: string) => SecureStore.getItemAsync(k), set: (k: string, v: string | null) => (v === null ? SecureStore.deleteItemAsync(k) : SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY })) };

/** SQLite, encrypted on disk, because it holds customers' addresses. Writes reach the disk before they return. */
export async function openRecords(): Promise<Records> {
  let key = await secrets.get("kq.db");
  if (!key) { key = Array.from(getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join(""); await secrets.set("kq.db", key); }
  const db: SQLiteDatabase = await openDatabaseAsync("kiranaq.db");
  await db.execAsync(`pragma key = "x'${key}'";`);
  await db.execAsync("pragma journal_mode = wal; pragma synchronous = full; create table if not exists records (seq integer primary key autoincrement, kind text not null, id text not null, body text not null, updated_at text not null, unique (kind, id));");
  return {
    get: async (kind, id) => { const r = await db.getFirstAsync<{ body: string }>("select body from records where kind = ? and id = ?", kind, id); return r ? (JSON.parse(r.body) as never) : null; },
    all: async (kind) => (await db.getAllAsync<{ id: string; body: string }>("select id, body from records where kind = ? order by seq", kind)).map((r) => ({ id: r.id, body: JSON.parse(r.body) as never })),
    write: (ops) => db.withExclusiveTransactionAsync(async (t) => {
      for (const o of ops) if (o.body === null) await t.runAsync("delete from records where kind = ? and id = ?", o.kind, o.id);
        else await t.runAsync("insert into records (kind, id, body, updated_at) values (?, ?, ?, ?) on conflict (kind, id) do update set body = excluded.body, updated_at = excluded.updated_at", o.kind, o.id, JSON.stringify(o.body), new Date().toISOString());
    }),
    wipe: async (p = "") => { await db.runAsync("delete from records where substr(kind, 1, length(?)) = ?", p, p); },
  };
}
