import type { Client, View } from "@kiranaq/api-client";
import { newId } from "@kiranaq/shared";

export type QueuedCommand = View<"SyncEvent">["command"];
export interface QueuedEvent { eventId: string; version: number; occurredAt: string; command: QueuedCommand }
export interface OutboxStore { all(): Promise<QueuedEvent[]>; add(e: QueuedEvent): Promise<void>; remove(ids: string[]): Promise<void> }
export class MemoryOutbox implements OutboxStore { rows: QueuedEvent[] = []; all = async () => [...this.rows]; add = async (e: QueuedEvent) => void this.rows.push(e); remove = async (ids: string[]) => { this.rows = this.rows.filter((r) => !ids.includes(r.eventId)); }; }
export interface FlushResult { applied: number; done: { event: QueuedEvent; data: unknown }[]; refused: { event: QueuedEvent; result: "conflict" | "rejected"; message: string }[]; left: number; offline: boolean }

/**
 * Changes made without internet, sent to the server in the order they happened. The server remembers every event id, so
 * sending one again after a lost reply is safe. A conflict leaves the queue and is shown to the person; nothing is overwritten.
 */
export class Outbox {
  private busy: Promise<FlushResult> | null = null;
  constructor(private store: OutboxStore, private deviceId: string) {}
  async add(command: QueuedCommand, at = new Date()) { const e = { eventId: newId(at.getTime()), version: 1, occurredAt: at.toISOString(), command }; await this.store.add(e); return e; }
  pending = () => this.store.all();
  flush(call: Client): Promise<FlushResult> { return (this.busy ??= this.run(call).finally(() => { this.busy = null; })); }
  private async run(call: Client): Promise<FlushResult> {
    const out: FlushResult = { applied: 0, done: [], refused: [], left: 0, offline: false };
    for (;;) {
      const batch = (await this.store.all()).slice(0, 50); if (!batch.length) return out;
      let r; try { r = await call("sync.push", { body: { deviceId: this.deviceId, events: batch } }); } catch (e) { if ((e as Error).name !== "OfflineError") throw e; out.left = (await this.store.all()).length; out.offline = true; return out; }
      for (const x of r.results) { const event = batch.find((b) => b.eventId === x.eventId)!; if (x.result === "applied") { out.applied++; out.done.push({ event, data: x.data }); } else out.refused.push({ event, result: x.result, message: x.message ?? "The server did not accept this change." }); }
      await this.store.remove(r.results.map((x) => x.eventId)); if (!r.results.length) return out;
    }
  }
}
