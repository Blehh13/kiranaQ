import { fromLocal } from "@kiranaq/shared";
import type { QueuedEvent } from "@kiranaq/sync-engine";
import { describe, expect, it } from "vitest";
import { Joiner, split } from "../lib/frames";
import { direction, Guide, legPrompt, roughly } from "../lib/guide";
import { owed } from "../lib/owed";
import { project } from "../lib/project";
import type { Data, Entry, Snapshot, Trip } from "../lib/types";

describe("pieces sent over the nearby radio", () => {
  const long = "ಹಾಲು 🥛 ".repeat(6000);
  it("puts a long message back together, whatever order the pieces arrive in", () => {
    const parts = split(long, "a1"), j = new Joiner(); expect(parts.length).toBeGreaterThan(3); expect(Math.max(...parts.map((p) => new TextEncoder().encode(p).length))).toBeLessThan(32_768);
    const got = [...parts].reverse().map((p) => j.add("L", p)); expect(got.slice(0, -1).every((x) => x === null)).toBe(true); expect(got.at(-1)).toBe(long);
  });
  it("keeps links and messages apart, and ignores broken pieces", () => {
    const j = new Joiner(), a = split("a".repeat(20_000), "x"), b = split("b".repeat(20_000), "x");
    a.slice(0, -1).forEach((p) => j.add("A", p)); b.slice(0, -1).forEach((p) => j.add("B", p)); expect(j.add("B", b.at(-1)!)).toBe("b".repeat(20_000)); j.drop("A"); expect(j.add("A", a.at(-1)!)).toBeNull();
    for (const bad of ["", "1x/9/3/z", "1x/0/9999/z", "nonsense"]) expect(j.add("C", bad)).toBeNull(); expect(j.add("C", split("short", "q")[0]!)).toBe("short");
  });
});

const home = { lat: 13.0035, lng: 77.5709 }, stop = (id: string, kind: "pickup" | "drop", x: number, y: number) => ({ id, seq: 1, kind, shopId: null, orderId: null, title: id, address: "", ...fromLocal(home, { x, y }), etaAt: "2026-12-20T10:00:00Z", doneAt: null as string | null, lines: [] });
const trip = (...stops: ReturnType<typeof stop>[]) => ({ id: "t", status: "started", stops }) as unknown as Trip;
describe("spoken guidance", () => {
  it("says each thing once: where to go, that it is close, and to stop first", () => {
    const g = new Guide("en"), t = trip(stop("Lakshmi Provisions", "pickup", 0, 400), stop("Priya", "drop", 300, 400)), at = (y: number) => ({ ...fromLocal(home, { x: 0, y }), accuracy: 8 });
    expect(g.next(t, at(0))).toBe("Collect at Lakshmi Provisions. It is 400 metres away, to the north."); expect(g.next(t, at(50))).toBeNull(); expect(g.next(t, at(310))).toBe("Lakshmi Provisions is close."); expect(g.next(t, at(390))).toContain("Stop safely before you touch the phone"); expect(g.next(t, at(395))).toBeNull();
    t.stops[0]!.doneAt = "x"; expect(g.next(t, at(395))).toBe("Deliver to Priya. It is 300 metres away, to the east."); t.stops[1]!.doneAt = "x"; (t as { status: string }).status = "completed"; expect(g.next(t, null)).toContain("last stop"); expect(g.next(t, null)).toBeNull();
  });
  it("stays silent before the trip starts, and speaks without a position", () => { const g = new Guide("hi"), t = trip(stop("Ganesh Fruits", "pickup", 0, 100)); (t as { status: string }).status = "assigned"; expect(g.next(t, null)).toBeNull(); (t as { status: string }).status = "started"; expect(g.next(t, null)).toBe("Ganesh Fruits से सामान लेना है।"); expect(legPrompt(t.stops[0]!, null, "kn")).toContain("Ganesh Fruits"); });
  it("names the eight directions", () => expect([[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]].map(([x, y]) => direction(home, fromLocal(home, { x: x! * 200, y: y! * 200 })))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]));
  it("rounds distances so they are easy to hear", () => expect([4, 47, 312, 1260].map(roughly)).toEqual([10, 50, 300, 1300]));
});

describe("unsent changes over the saved copy", () => {
  const base = { inventory: [{ id: "i", onHandMilli: 5000, heldMilli: 1000, lowStockMilli: 2000, low: false }], pickLists: [{ assignmentId: "a", packed: false }], trips: [{ id: "a", status: "assigned", startedAt: null, stops: [{ id: "s1", doneAt: null }, { id: "s2", doneAt: null }] }], ledger: [{ id: "e", needsMySignature: true }] } as unknown as Snapshot;
  const ev = (type: string, payload: object) => ({ eventId: type, occurredAt: "2026-12-20T10:00:00Z", command: { type, payload } }) as unknown as QueuedEvent;
  it("shows the work at once and leaves the stored copy alone", () => {
    const before = JSON.stringify(base), s = project(base, [ev("inventory.adjust", { itemId: "i", deltaMilli: -2500 }), ev("picklist.pack", { assignmentId: "a" }), ev("trip.start", { assignmentId: "a" }), ev("trip.pickup", { stopId: "s1" }), ev("trip.deliver", { stopId: "s2" }), ev("ledger.sign", { entryId: "e", shopId: "mine" })], ["mine"]);
    expect(s.inventory[0]).toMatchObject({ onHandMilli: 2500, low: true }); expect(s.pickLists[0]!.packed).toBe(true); expect(s.trips[0]!.status).toBe("completed"); expect(s.ledger[0]!.needsMySignature).toBe(false); expect(JSON.stringify(base)).toBe(before);
  });
});
it("adds up what is owed, with offline deliveries and without settled entries", () => {
  const e = (from: string, to: string, amountPaise: number, status = "confirmed") => ({ fromShopId: from, fromShop: from, toShopId: to, toShop: to, amountPaise, status }) as Entry;
  const d = { ledger: [e("me", "a", 5000), e("a", "me", 2000, "pending"), e("b", "me", 700), e("me", "b", 9999, "settled"), e("me", "b", 100, "disputed")], laneDues: [{ shopId: "b", shop: "b", paise: 200 }] } as Pick<Data, "ledger" | "laneDues">;
  expect(owed(d, "me")).toEqual([{ shopId: "a", shop: "a", paise: 3000, waiting: 1 }, { shopId: "b", shop: "b", paise: -500, waiting: 1 }]);
});
