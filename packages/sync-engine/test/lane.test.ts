import { describe, expect, it } from "vitest";
import { proofMessage, newId, generateKeyPair, signEs256 } from "@kiranaq/shared";
import { LaneSimulation, Outbox, MemoryOutbox, messageOf, LaneState, authentic, type Entry } from "../src/index";
import type { Client } from "@kiranaq/api-client";
import { AppError } from "@kiranaq/shared";

const ride = async (s: LaneSimulation, i: number) => {
  const m = s.rider(i), n = s.node(m);
  for (const { trip } of n.riderTrips()) {
    await n.startTrip(trip.id); for (const st of trip.stops) { if (st.kind === "pickup") await n.pickUp(trip.id, st.shopId!); else { const o = n.riderTrips().find((t) => t.trip.id === trip.id)!.orders.find((x) => x.id === st.orderId)!; await n.deliver(trip.id, s.proof(m, o.id, o, proofMessage)); } }
  }
};
const orderOf = (s: LaneSimulation, shop: number, id: string) => s.node(s.shop(shop)).state.orders.get(id);

describe("a lane with no internet", () => {
  it("takes a mixed order, plans it, delivers it and records who owes whom", async () => {
    const s = new LaneSimulation({ shops: 4, riders: 2 }); await s.bootAll();
    expect(await s.run(15_000, () => s.hubs().length === 1)).toBe(true); expect(s.hubs()[0]!.me.id).toBe(s.roster.hubShopId); // the lane's own hub is preferred
    const { order, door } = s.order(s.shop(1), [[0, 2], [1, 1]]); await s.node(s.shop(1)).place(order, door); // product 0 and 1 are never sold by the same shop
    expect(await s.run(15_000, () => orderOf(s, 1, order.id)?.status === "planned")).toBe(true);
    const t = s.node(s.shop(1)).state.trips.get(orderOf(s, 1, order.id)!.tripId!)!, r = [0, 1].find((i) => s.rider(i).id === t.riderId)!;
    expect(new Set(t.uses.map((u) => u.shopId)).size).toBe(2);
    expect(await s.run(8000, () => !!s.node(s.rider(r)).door(order.id))).toBe(true); expect(s.node(s.rider(r)).door(order.id)!.address).toBe("14, Hidden Street");
    await ride(s, r); expect(await s.run(15_000, () => orderOf(s, 0, order.id)?.status === "delivered")).toBe(true); await s.run(3000);
    const ious = s.node(s.shop(0)).state.ious(); expect(ious.every((x) => x.from === s.shop(1).id && x.to !== x.from)).toBe(true); expect(ious.length).toBeGreaterThan(0);
    s.checkLogs(); expect(s.broken).toEqual([]);
  });
  it("never shares the customer's name, address or exact position with other shops or riders", async () => {
    const s = new LaneSimulation({ shops: 3, riders: 2 }); await s.bootAll(); await s.run(8000);
    const { order, door } = s.order(s.shop(1), [[1, 1]], { x: 123.4, y: 77.7 }); await s.node(s.shop(1)).place(order, door); await s.run(15_000, () => orderOf(s, 0, order.id)?.status === "planned"); await s.run(5000);
    const t = [...s.node(s.shop(0)).state.trips.values()][0]!;
    for (const m of s.roster.members) { const n = s.node(m), all = JSON.stringify(n.upload()), allowed = m.id === s.shop(1).id || m.id === t.riderId; expect([m.name, /Hidden|Secret/.test(all) || !!n.door(order.id)]).toEqual([m.name, allowed]); if (!allowed) expect(all).not.toContain(String(order.lat)); }
  });
  it("chooses a new hub when the old one dies, keeps every order, and never has two", async () => {
    const s = new LaneSimulation({ shops: 4, riders: 2, loss: 0.05, seed: 7 }); await s.bootAll(); await s.run(15_000, () => s.hubs().length === 1);
    const a = s.order(s.shop(1), [[1, 1]]); await s.node(s.shop(1)).place(a.order, a.door); await s.run(20_000, () => orderOf(s, 1, a.order.id)?.status === "planned");
    const dead = s.hubs()[0]!.me; await s.kill(dead); const t0 = s.now;
    const b = s.order(s.shop(2), [[0, 1]]); await s.node(s.shop(2)).place(b.order, b.door); // placed while there is no hub
    expect(await s.run(30_000, () => s.hubs().length === 1)).toBe(true); expect(s.now - t0).toBeLessThan(15_000);
    expect(await s.run(30_000, () => orderOf(s, 2, b.order.id)?.status === "planned")).toBe(true); expect(orderOf(s, 2, a.order.id)!.status).toBe("planned");
    await s.boot(dead); expect(await s.run(20_000, () => orderOf(s, 0, b.order.id)?.status === "planned")).toBe(true); // it catches up as a follower
    s.checkLogs(); expect(s.broken).toEqual([]);
  });
  it("stops planning in the smaller half when the street splits, then heals", async () => {
    const s = new LaneSimulation({ shops: 5, riders: 2, seed: 3 }); await s.bootAll(); await s.run(15_000, () => s.hubs().length === 1);
    const far = [s.shop(0), s.shop(1), s.rider(0)].map((m) => m.deviceId), near = [s.shop(2), s.shop(3), s.shop(4), s.rider(1)].map((m) => m.deviceId);
    for (const x of far) for (const y of near) s.net.setLink(x, y, false);
    await s.run(20_000); expect(s.hubs()).toHaveLength(1); expect(near).toContain(s.hubs()[0]!.me.deviceId); // the old hub gave up by itself
    const lost = s.order(s.shop(0), [[0, 1]]), kept = s.order(s.shop(2), [[0, 1]]); await s.node(s.shop(0)).place(lost.order, lost.door); await s.node(s.shop(2)).place(kept.order, kept.door);
    await s.run(10_000); expect(orderOf(s, 0, lost.order.id)).toBeUndefined(); expect(s.node(s.shop(0)).waitingToSend()).toBe(1); expect(orderOf(s, 2, kept.order.id)!.status).toBe("planned");
    for (const x of far) for (const y of near) s.net.setLink(x, y, true);
    expect(await s.run(40_000, () => orderOf(s, 4, lost.order.id)?.status === "planned")).toBe(true); s.checkLogs(); expect(s.broken).toEqual([]);
  });
  it("lets a rider finish out of range and catches up on return", async () => {
    const s = new LaneSimulation({ shops: 3, riders: 1 }); await s.bootAll(); await s.run(8000);
    const o = s.order(s.shop(0), [[0, 1], [1, 1]]); await s.node(s.shop(0)).place(o.order, o.door); await s.run(15_000, () => !!s.node(s.rider(0)).door(o.order.id));
    s.net.isolate(s.rider(0).deviceId, true); await ride(s, 0); await s.run(5000);
    expect(s.node(s.rider(0)).riderTrips()[0]!.trip.status).toBe("completed"); expect(orderOf(s, 0, o.order.id)!.status).toBe("planned");
    await s.kill(s.rider(0)); await s.boot(s.rider(0)); expect(s.node(s.rider(0)).waitingToSend()).toBeGreaterThan(0); // the phone restarted and kept its queue
    s.net.isolate(s.rider(0).deviceId, false); expect(await s.run(20_000, () => orderOf(s, 2, o.order.id)?.status === "delivered")).toBe(true); await s.run(5000); expect(s.node(s.rider(0)).waitingToSend()).toBe(0); expect(s.broken).toEqual([]);
  });
  it("takes a nearby customer's request and tells them how it goes", async () => {
    const s = new LaneSimulation({ shops: 3, riders: 1, customers: 1 }); await s.bootAll(); await s.run(8000);
    const c = s.node(s.customer(0)), o = s.order(s.shop(2), [[0, 1]]); c.request(o.order, o.door);
    expect(await s.run(20_000, () => c.statuses.get(o.order.id)?.status === "planned")).toBe(true); expect(c.statuses.get(o.order.id)!.rider).toBe("rider 1"); expect(c.upload().entries).toEqual([]);
  });
  it("never promises the last item twice under a rush, and says what is short", async () => {
    const s = new LaneSimulation({ shops: 4, riders: 3, stock: 2, products: 4, seed: 11, loss: 0.03 }); await s.bootAll(); await s.run(15_000, () => s.hubs().length === 1);
    for (let i = 0; i < 12; i++) { const o = s.order(s.shop(i % 4), [[i % 4, 1]]); await s.node(s.shop(i % 4)).place(o.order, o.door); await s.run(400); }
    for (let i = 0; i < 12; i++) { await s.run(8000); for (const r of [0, 1, 2]) await ride(s, r); } await s.run(30_000);
    const st = s.node(s.shop(0)).state, done = [...st.orders.values()].filter((o) => o.status === "delivered").length; s.checkLogs(); expect(s.broken).toEqual([]);
    expect(done).toBe(12); for (const m of [0, 1, 2, 3]) for (const x of s.node(s.shop(m)).myShelf()) expect(x.freeMilli).toBeGreaterThanOrEqual(0);
    const more = [0, 1, 2, 3, 0, 1].map((p) => s.order(s.shop(0), [[p, 2]])); for (const o of more) await s.node(s.shop(0)).place(o.order, o.door); await s.run(25_000);
    expect(s.node(s.shop(0)).short.size).toBeGreaterThan(0); s.checkLogs(); expect(s.broken).toEqual([]);
  }, 120_000);
});

describe("what a phone will believe", () => {
  it("ignores strangers, forged entries and goods no shop offered", async () => {
    const s = new LaneSimulation({ shops: 3, riders: 1 }), o = s.order(s.shop(0), [[0, 1]]).order, st = new LaneState(s.roster.members), id = newId(), at = s.now;
    const seal = (by: string, body: Entry, key?: string) => ({ by, body, sig: key ? signEs256(messageOf(s.roster.laneId, by, body), key) : s.sign(by, messageOf(s.roster.laneId, by, body)) });
    const good = seal(s.shop(0).deviceId, { type: "order.placed", id, at, order: o }); expect(authentic(s.roster, good)).toBe(true);
    expect(authentic(s.roster, { ...good, body: { ...good.body, at: at + 1 } })).toBe(false); expect(authentic(s.roster, seal(s.shop(0).deviceId, good.body, generateKeyPair().privateKey))).toBe(false); expect(authentic(s.roster, seal(newId(), good.body, generateKeyPair().privateKey))).toBe(false);
    expect(st.apply(seal(s.shop(1).deviceId, { type: "order.placed", id: newId(), at, order: o }))).toMatch("Only the shop"); expect(st.apply(good)).toBeNull(); expect(st.apply(good)).toBe("repeat");
    const trip = { id: newId(), riderId: s.rider(0).id, orderIds: [o.id], costMin: 5, endMin: 5, stops: [{ id: newId(), kind: "pickup" as const, shopId: s.shop(0).id, orderId: null, etaMin: 1 }, { id: newId(), kind: "drop" as const, shopId: null, orderId: o.id, etaMin: 3 }], uses: [{ orderId: o.id, shopId: s.shop(0).id, productId: o.items[0]!.productId, qtyMilli: 1000, pricePaise: 100 }] };
    const plan = (offers: never[]) => seal(s.shop(1).deviceId, { type: "plan", id: newId(), at, qid: newId(), replaces: [], trips: [trip], offers, solver: { variables: 1, ms: 1, proven: true } }); expect(st.apply(plan([]))).toBe("A shop did not offer that much."); expect(st.orders.get(o.id)!.status).toBe("waiting");
  });
});

describe("the queue for the server", () => {
  it("keeps order, survives lost replies and sets conflicts aside", async () => {
    const seen: string[] = [], store = new MemoryOutbox(), box = new Outbox(store, "d"); let mode: "offline" | "lose" | "ok" = "offline";
    const call = (async (_: string, a: { body: { events: { eventId: string }[] } }) => { if (mode === "offline") throw Object.assign(new Error(), { name: "OfflineError" }); for (const e of a.body.events) if (!seen.includes(e.eventId)) seen.push(e.eventId); if (mode === "lose") throw Object.assign(new Error(), { name: "OfflineError" }); return { results: a.body.events.map((e, i) => ({ eventId: e.eventId, result: i === 1 ? "conflict" : "applied", message: i === 1 ? "Someone changed it" : null, data: null })), serverTime: "" }; }) as unknown as Client;
    const ids = []; for (const x of [true, false, true]) ids.push((await box.add({ type: "rider.availability", payload: { laneId: newId(), available: x } } as never)).eventId);
    expect(await box.flush(call)).toMatchObject({ offline: true, left: 3 }); mode = "lose"; expect((await box.flush(call)).left).toBe(3); mode = "ok";
    const r = await box.flush(call); expect(r).toMatchObject({ applied: 2, left: 0 }); expect(r.refused[0]).toMatchObject({ message: "Someone changed it" }); expect(seen).toEqual(ids); expect(store.rows).toEqual([]);
    await box.add({ type: "rider.availability", payload: { laneId: newId(), available: true } } as never); await expect(box.flush((async () => { throw new AppError("internal", "x"); }) as never)).rejects.toThrow(); expect(store.rows).toHaveLength(1);
  });
});
