import type { QueuedEvent } from "@kiranaq/sync-engine";
import type { Snapshot } from "./types";

/** The last copy from the server with this phone's unsent changes laid over it. The stored copy itself is never edited. */
export function project(base: Snapshot, queued: QueuedEvent[], myShopIds: string[]): Snapshot {
  if (!queued.length) return base;
  const s = JSON.parse(JSON.stringify(base)) as Snapshot;
  for (const { command: c, occurredAt } of queued) {
    if (c.type === "inventory.adjust") { const i = s.inventory.find((x) => x.id === c.payload.itemId); if (i) { i.onHandMilli += c.payload.deltaMilli; i.low = i.onHandMilli - i.heldMilli <= i.lowStockMilli; } }
    else if (c.type === "picklist.pack") { const p = s.pickLists.find((x) => x.assignmentId === c.payload.assignmentId); if (p) p.packed = true; }
    else if (c.type === "trip.start") { const t = s.trips.find((x) => x.id === c.payload.assignmentId); if (t) { t.status = "started"; t.startedAt = occurredAt; } }
    else if (c.type === "trip.pickup" || c.type === "trip.deliver") { for (const t of s.trips) { const st = t.stops.find((x) => x.id === c.payload.stopId); if (st) { st.doneAt = occurredAt; if (t.stops.every((x) => x.doneAt)) t.status = "completed"; } } }
    else if (c.type === "ledger.sign") { const e = s.ledger.find((x) => x.id === c.payload.entryId); if (e && myShopIds.includes(c.payload.shopId)) e.needsMySignature = false; }
  }
  return s;
}
