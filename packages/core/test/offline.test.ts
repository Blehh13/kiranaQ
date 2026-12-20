import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, schema as s } from "@kiranaq/database";
import { generateKeyPair, newId, proofMessage, signEs256 } from "@kiranaq/shared";
import { handOver, LaneNode, LoopbackNetwork, MemoryStore, offlineCode, type Roster } from "@kiranaq/sync-engine";
import { boot, bundleFor, drop, laneOfFour, product, type Four, type Who } from "./harness";

let t: Awaited<ReturnType<typeof boot>>, L: Four, roster: Roster; const net = new LoopbackNetwork(), nodes: Record<string, LaneNode> = {}, keys: Record<string, { id: string; sign: (m: string) => string }> = {};
const phone = async (w: Who) => { const k = generateKeyPair(), d = await w.call("devices.register", { body: { name: "Phone", platform: "android", publicKey: k.publicKey, keyBacking: "software" } }); return { id: d.id, sign: (m: string) => signEs256(m, k.privateKey) }; };
let now = Date.now(); const run = async (ms: number, until: () => boolean = () => false) => { for (const end = now + ms; now < end && !until();) { now += 50; net.deliver(now); for (const n of Object.values(nodes)) { await n.idle(); if (now % 250 < 50) await n.tick(); } } return until(); };
beforeAll(async () => {
  t = await boot(); L = await laneOfFour(t.app);
  for (const k of ["sharma", "lakshmi", "ganesh", "imran", "priya"] as const) keys[k] = await phone(L[k]); // Anand has no phone, so his shelf is out of reach offline
  roster = await L.sharma.call("sync.roster", { query: { laneId: L.lane.id } });
  for (const k of ["sharma", "lakshmi", "ganesh"] as const) { const inv = (await L[k].call("sync.pull", { query: { laneId: L.lane.id } })).inventory; nodes[k] = new LaneNode({ roster, deviceId: keys[k]!.id, transport: net.transport(keys[k]!.id), store: new MemoryStore(), sign: keys[k]!.sign, now: () => now, shelf: () => inv.map((i) => ({ productId: i.product.id, onHandMilli: i.onHandMilli, pricePaise: i.pricePaise })) }); }
  nodes.imran = new LaneNode({ roster, deviceId: keys.imran!.id, transport: net.transport(keys.imran!.id), store: new MemoryStore(), sign: keys.imran!.sign, now: () => now });
  for (const n of Object.values(nodes)) await n.start(); nodes.imran!.setHere({ available: true, lat: null, lng: null });
}, 120_000);
afterAll(() => t.app.close());

describe("a lane that lost its internet, then got it back", () => {
  it("gives every phone the same list, without customers' names", async () => {
    expect((await L.imran.call("sync.roster", { query: { laneId: L.lane.id } })).version).toBe(roster.version);
    expect(roster.members.map((m) => m.kind).sort()).toEqual(["customer", "rider", "shop", "shop", "shop"]); expect(JSON.stringify(roster)).not.toMatch(/Priya|Anand/);
  });
  it("fills, delivers and later records an order with the same stock, proof and ledger as an online one", async () => {
    const id = newId(), d = drop(), p = async (sku: string) => { const x = await product(L.priya, L.lane.id, sku); return { productId: x.id, name: x.name, unit: x.unit, qtyMilli: sku === "tomato_loose" ? 500 : sku === "amul_taaza_500ml" ? 2000 : 1000, pricePaise: x.pricePaise }; }, items = [await p("amul_taaza_500ml"), await p("maggi_4pk"), await p("tomato_loose")];
    expect(await run(12_000, () => Object.values(nodes).some((n) => n.hubInfo()?.me))).toBe(true);
    await nodes.sharma!.place({ id, code: offlineCode(id), originShopId: L.shops.sharma.id, lat: d.lat, lng: d.lng, items, placedAt: now, promiseMin: 10, priority: 1 }, { orderId: id, name: "Priya Nair", address: d.address, lat: d.lat, lng: d.lng, note: null, customerId: L.priya.me.user.id });
    expect(await run(15_000, () => !!nodes.imran!.door(id))).toBe(true); const trip = nodes.imran!.riderTrips()[0]!.trip;
    const save = (k: "sharma" | "lakshmi" | "ganesh" | "imran") => handOver(nodes[k]!, L.lane.id, L[k].call);
    expect(await save("ganesh")).toMatchObject({ imported: [], waiting: [] }); // nothing has left a shop yet, so the phones still own it
    await nodes.imran!.startTrip(trip.id); for (const x of trip.stops) if (x.kind === "pickup") await nodes.imran!.pickUp(trip.id, x.shopId!);
    const b = bundleFor({ orderId: id, lat: d.lat, lng: d.lng }, trip.riderId, { timestamp: new Date(now).toISOString() }); await nodes.imran!.deliver(trip.id, { orderId: id, bundle: b, signature: keys.imran!.sign(proofMessage(b)), deviceId: keys.imran!.id });
    expect(await run(15_000, () => nodes.lakshmi!.state.orders.get(id)?.status === "delivered")).toBe(true);

    expect((await save("lakshmi")).waiting[0]!.reason).toContain("Sharma General's phone"); // only the shop that took the order has the address
    expect((await save("sharma")).waiting[0]!.reason).toContain("rider's phone");
    expect((await L.priya.call("orders.get", { id })).status).toBe("on_the_way");
    await save("imran"); const done = await save("ganesh"); expect(done).toMatchObject({ waiting: [], imported: [{ done: true, orderIds: [id] }] }); expect(await save("sharma")).toEqual(done); // sending it again changes nothing
    const o = await L.priya.call("orders.get", { id }); expect(o).toMatchObject({ status: "delivered", code: offlineCode(id), totalPaise: 2 * 2800 + 5600 + 2000, dropAddress: d.address });
    expect((await L.priya.call("proofs.get", { id: o.proofId! })).status).toBe("verified");
    const led = (await L.sharma.call("ledger.entries", { query: { laneId: L.lane.id } })).items; expect(led.map((e) => [e.toShop, e.amountPaise]).sort()).toEqual([["Ganesh Fruits", 2000], ["Lakshmi Provisions", 5600]]);
    expect((await L.lakshmi.call("inventory.list", { shopId: L.shops.lakshmi.id })).find((i) => i.product.sku === "amul_taaza_500ml")).toMatchObject({ onHandMilli: 18_000, heldMilli: 0 });
    expect(await t.app.db.select().from(s.offlineParts).where(eq(s.offlineParts.orderId, id))).toEqual([]); // the private parts are gone
    await nodes.sharma!.markImported(done.imported); expect(nodes.sharma!.door(id)).toBeNull(); expect(nodes.sharma!.openWork()).toBe(0);
    const next = await L.priya.call("orders.create", { body: { laneId: L.lane.id, items: [{ productId: items[0]!.productId, qtyMilli: 1000 }], drop: d } }); expect(next.code).toMatch(/^KQ-\d+$/); // offline codes do not upset online ones
  }, 60_000);
  it("corrects a count that was too low in the open instead of failing or hiding it", async () => {
    const x = await product(L.priya, L.lane.id, "tomato_loose"), id = newId(), d = drop();
    await nodes.sharma!.place({ id, code: offlineCode(id), originShopId: L.shops.sharma.id, lat: d.lat, lng: d.lng, items: [{ productId: x.id, name: x.name, unit: x.unit, qtyMilli: 3000, pricePaise: x.pricePaise }], placedAt: now, promiseMin: 10, priority: 1 }, { orderId: id, name: "Walk-in", address: "Corner", lat: d.lat, lng: d.lng, note: null, customerId: null });
    await run(15_000, () => nodes.imran!.riderTrips().some((r) => r.trip.orderIds.includes(id))); const trip = nodes.imran!.riderTrips().find((r) => r.trip.orderIds.includes(id))!.trip; await nodes.imran!.startTrip(trip.id); await nodes.imran!.pickUp(trip.id, L.shops.ganesh.id); await run(8000, () => nodes.ganesh!.state.orders.get(id)?.status === "on_the_way");
    const item = (await L.ganesh.call("inventory.list", { shopId: L.shops.ganesh.id })).find((i) => i.product.sku === "tomato_loose")!; await L.ganesh.call("inventory.adjust", { id: item.id, body: { deltaMilli: 1000 - item.onHandMilli, reason: "adjustment" } }); // the server thinks only 1 kg is left
    expect((await handOver(nodes.sharma!, L.lane.id, L.sharma.call)).imported.some((i) => i.orderIds.includes(id))).toBe(true);
    const mv = await L.ganesh.call("inventory.movements", { shopId: L.shops.ganesh.id, query: { itemId: item.id } }); expect(mv.items.slice(0, 2).map((m) => [m.reason, m.deltaMilli])).toEqual([["lane_order", -3000], ["sync", 2000]]);
    expect((await L.ganesh.call("notifications.list")).items.some((n) => n.title === "Please count Tomato")).toBe(true);
  }, 60_000);
  it("refuses a log with a forged line or a rewritten past, and lanes it does not belong to", async () => {
    const up = nodes.sharma!.upload(), bad = structuredClone(up); bad.logId = "other"; bad.entries[1]!.entry.body.at += 1;
    await expect(L.sharma.call("sync.lane", { body: { laneId: L.lane.id, ...bad } })).rejects.toThrow("not signed by a phone we know");
    const swapped = { ...up, entries: [{ ...up.entries[1]!, index: 1 }] }; await expect(L.sharma.call("sync.lane", { body: { laneId: L.lane.id, ...swapped } })).rejects.toThrow("disagree");
    await expect(L.sharma.call("sync.lane", { body: { laneId: newId(), ...up } })).rejects.toThrow("not found");
    expect(await t.app.db.select().from(s.offlineEntries).where(and(eq(s.offlineEntries.laneId, L.lane.id), eq(s.offlineEntries.logId, "other")))).toEqual([]);
  });
});
