import type { LogItem, NodeStore, OutboxStore, QueuedEvent, Saved, SavedKind, SignedEntry } from "@kiranaq/sync-engine";

/** The phone's own database, as the app sees it: named records, kept in the order they were first written. */
export interface Write { kind: string; id: string; body: unknown | null }
export interface Records {
  get<T>(kind: string, id: string): Promise<T | null>;
  all<T>(kind: string): Promise<{ id: string; body: T }[]>;
  /** All of these, or none. A null body removes the record. */
  write(ops: Write[]): Promise<void>;
  wipe(prefix?: string): Promise<void>;
}
export class MemoryRecords implements Records {
  private rows = new Map<string, string>();
  get = async <T,>(kind: string, id: string) => { const v = this.rows.get(`${kind}\n${id}`); return v === undefined ? null : (JSON.parse(v) as T); };
  all = async <T,>(kind: string) => [...this.rows].filter(([k]) => k.startsWith(`${kind}\n`)).map(([k, v]) => ({ id: k.slice(kind.length + 1), body: JSON.parse(v) as T }));
  write = async (ops: Write[]) => { for (const o of ops) if (o.body === null) this.rows.delete(`${o.kind}\n${o.id}`); else this.rows.set(`${o.kind}\n${o.id}`, JSON.stringify(o.body)); };
  wipe = async (p = "") => { for (const k of [...this.rows.keys()]) if (k.startsWith(p)) this.rows.delete(k); };
}

/** One person's corner of the database, so two people can share a phone without seeing or sending each other's work. */
export const scoped = (db: Records, p: string): Records => ({ get: (k, id) => db.get(p + k, id), all: (k) => db.all(p + k), write: (ops) => db.write(ops.map((o) => ({ ...o, kind: p + o.kind }))), wipe: () => db.wipe(p) });

export class RecordOutbox implements OutboxStore {
  constructor(private db: Records) {}
  all = async () => (await this.db.all<QueuedEvent>("outbox")).map((r) => r.body);
  add = (e: QueuedEvent) => this.db.write([{ kind: "outbox", id: e.eventId, body: e }]);
  remove = (ids: string[]) => this.db.write(ids.map((id) => ({ kind: "outbox", id, body: null })));
}

/** The lane's shared log on disk. Each log has its own id, so a new list of members starts a new one. */
export class RecordNodeStore implements NodeStore {
  private length = 0;
  constructor(private db: Records, private logId: string) {}
  private kind = (k: string) => `lane/${this.logId}/${k}`;
  async load(): Promise<Saved> {
    const list = async <T,>(k: SavedKind) => (await this.db.all<T>(this.kind(k))).map((r) => r.body), vote = await this.db.get<{ term: number; votedFor: string | null }>(this.kind("vote"), "now");
    const log = (await this.db.all<LogItem<SignedEntry>>(this.kind("log"))).sort((a, b) => Number(a.id) - Number(b.id)).map((r) => r.body); this.length = log.length;
    return { term: vote?.term ?? 0, votedFor: vote?.votedFor ?? null, log, doors: await list("door"), proofs: await list("proof"), pending: await list("pending"), imported: await list("imported"), watch: await list("watch"), mine: await list("mine"), requests: await list("request") };
  }
  vote = (term: number, votedFor: string | null) => this.db.write([{ kind: this.kind("vote"), id: "now", body: { term, votedFor } }]);
  async append(from: number, items: LogItem<SignedEntry>[]) {
    const end = from - 1 + items.length, ops: Write[] = items.map((body, i) => ({ kind: this.kind("log"), id: String(from + i), body }));
    for (let i = end + 1; i <= this.length; i++) ops.push({ kind: this.kind("log"), id: String(i), body: null });
    await this.db.write(ops); this.length = end;
  }
  put = (kind: SavedKind, id: string, body: unknown) => this.db.write([{ kind: this.kind(kind), id, body }]);
}
