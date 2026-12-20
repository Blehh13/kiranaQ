import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handle } from "@kiranaq/core";
import { generateKeyPair, signEs256, type KeyPair } from "@kiranaq/shared";
import { LoopbackNetwork } from "@kiranaq/sync-engine";
import { APP_URL, boot, drop, laneOfFour, type Four, type Who } from "../../../packages/core/test/harness";
import { Core, type NewOrder } from "../lib/core";
import { MemoryRecords } from "../lib/records";
import { askLocally } from "../lib/munshi-local";

/* The app itself, minus its screens, against the real server code. "Airplane mode" makes every request fail. */
let t: Awaited<ReturnType<typeof boot>>, L: Four, now = Date.now(); const net = new LoopbackNetwork(), phones: Record<string, Phone> = {};
interface Phone { core: Core; air: boolean; db: MemoryRecords; secrets: Map<string, string>; keys: Map<string, KeyPair>; requests: number; make(): Core }
function phone(name: string): Phone {
  const p: Phone = { air: false, db: new MemoryRecords(), secrets: new Map(), keys: new Map(), requests: 0, core: null as unknown as Core, make: () => new Core({
    db: p.db, secrets: { get: async (k) => p.secrets.get(k) ?? null, set: async (k, v) => void (v === null ? p.secrets.delete(k) : p.secrets.set(k, v)) }, baseUrl: APP_URL, appBuild: "test", now: () => now, transport: () => net.transport(name),
    fetch: (async (u: string, i?: RequestInit) => { p.requests++; if (p.air) throw new TypeError("no network"); return handle(t.app, new Request(u, i)); }) as typeof fetch,
    keys: { platform: "android", deviceName: name, open: async (a) => { const k = p.keys.get(a) ?? generateKeyPair(); p.keys.set(a, k); return { publicKey: k.publicKey, backing: "software" }; }, sign: async (a, m) => signEs256(m, p.keys.get(a)!.privateKey) },
  }) };
  p.core = p.make(); return phones[name] = p;
}
const signIn = async (name: string, w: Who) => { const p = phone(name); await p.core.boot(); expect(p.core.state.phase).toBe("out"); await p.core.signIn(w.email, "correct horse battery"); return p; };
const run = async (ms: number, until: () => boolean = () => false) => { for (const end = now + ms; now < end && !until();) { now += 50; net.deliver(now); for (const p of Object.values(phones)) { await p.core.node?.idle(); if (now % 250 < 50) await p.core.tick(); } } await new Promise((r) => setTimeout(r, 170)); return until(); };
const air = async (v: boolean, names = Object.keys(phones)) => { for (const n of names) { phones[n]!.air = v; if (v) phones[n]!.core.network(false); } if (!v) for (const n of names) await phones[n]!.core.sync(); await new Promise((r) => setTimeout(r, 50)); };
const basket = (c: Core, q: Record<string, number>): NewOrder["items"] => Object.entries(q).map(([sku, n]) => ({ p: c.state.data!.catalogue.find((x) => x.sku === sku)!, q: n }));
const stock = (c: Core, sku: string) => c.state.data!.inventory.find((i) => i.product.sku === sku)!;

beforeAll(async () => {
  t = await boot(); L = await laneOfFour(t.app);
  for (const k of ["sharma", "lakshmi", "ganesh", "anand", "imran", "priya"] as const) await signIn(k, L[k]);
  for (const p of Object.values(phones)) await p.core.sync(); // everyone has registered by now, so this fetches the full list
}, 120_000);
afterAll(() => t.app.close());

describe("the mobile app", () => {
  it("opens in the right mode with its own data and nobody else's", () => {
    expect(phones.sharma!.core.state).toMatchObject({ phase: "in", mode: "shop", online: true, shopId: L.shops.sharma.id, queued: [] }); expect(phones.imran!.core.state.mode).toBe("rider"); expect(phones.priya!.core.state.mode).toBe("customer");
    expect(phones.sharma!.core.state.data!.inventory.map((i) => i.product.sku).sort()).toEqual(["maggi_4pk", "parle_g"]); expect(phones.priya!.core.state.data!.inventory).toEqual([]);
  });
  it("shows a change at once, keeps it through a restart without signal, and sends it later, once", async () => {
    const p = phones.sharma!, id = stock(p.core, "parle_g").id; await air(true, ["sharma"]);
    expect(await p.core.act({ type: "inventory.adjust", payload: { itemId: id, deltaMilli: -2000, reason: "sale" } })).toEqual({ status: "saved" }); expect(stock(p.core, "parle_g").onHandMilli).toBe(28_000);
    await p.core.choose({ radio: "off" }); p.core = p.make(); await p.core.boot(); expect(p.core.state.phase).toBe("in"); expect(stock(p.core, "parle_g").onHandMilli).toBe(28_000); expect(p.core.state.queued).toHaveLength(1);
    await air(false, ["sharma"]); expect(p.core.state.queued).toEqual([]); expect(stock(p.core, "parle_g").onHandMilli).toBe(28_000); await p.core.sync(); await p.core.choose({ radio: "auto" });
    expect((await L.sharma.call("inventory.list", { shopId: L.shops.sharma.id })).find((i) => i.id === id)!.onHandMilli).toBe(28_000);
  });
  it("keeps a refused change visible instead of dropping or forcing it", async () => {
    const p = phones.anand!, id = stock(p.core, "bread_400g").id; await air(true, ["anand"]); await p.core.act({ type: "inventory.adjust", payload: { itemId: id, deltaMilli: -7000, reason: "sale" } });
    await L.anand.call("inventory.adjust", { id, body: { deltaMilli: -5000, reason: "sale" } }); await air(false, ["anand"]); // sold on another device meanwhile
    expect(p.core.state.refused).toHaveLength(1); expect(p.core.state.refused[0]).toMatchObject({ what: "Stock change", conflict: true }); expect(stock(p.core, "bread_400g").onHandMilli).toBe(3000);
    await p.core.dismiss(p.core.state.refused[0]!.id); expect(await L.anand.call("sync.conflicts")).toEqual([]); await L.anand.call("inventory.adjust", { id, body: { deltaMilli: 5000, reason: "restock" } }); await p.core.sync();
  });
  it("delivers an online order through the rider's phone, signing it there", async () => {
    const r = await phones.priya!.core.placeOrder({ items: basket(phones.priya!.core, { maggi_4pk: 1000, eggs_loose: 6000 }), drop: drop(), channel: "app", originShopId: L.shops.sharma.id }); expect(r.via).toBe("server"); const c = phones.imran!.core;
    const other = phones.sharma!.core; await L.suresh.call("riders.availability", { body: { laneId: L.lane.id, available: false } }); await c.sync(); if (!c.state.data!.trips.length) { await L.sharma.call("dispatch.run", { laneId: L.lane.id }); await c.sync(); }
    const trip = () => c.state.data!.trips[0]!; expect(trip().source).toBe("cloud"); await other.sync(); expect(await other.pack(other.state.data!.pickLists[0]!)).toMatchObject({ status: "sent" }); await c.startTrip(trip());
    for (const s of trip().stops.filter((x) => x.kind === "pickup")) expect(await c.pickUp(trip(), s)).toMatchObject({ status: "sent" });
    const s = trip().stops.find((x) => x.kind === "drop")!, done = await c.deliver(trip(), s, { gps: { latitude: s.lat, longitude: s.lng, accuracy: 6 }, photoSha: null, motionSha: null }); expect(done).toMatchObject({ status: "sent", data: { status: "verified" } });
    await other.sync(); const e = other.state.data!.ledger.find((x) => x.needsMySignature)!; expect(await other.signEntry(e)).toMatchObject({ status: "sent" }); expect(other.state.data!.ledger.find((x) => x.id === e.id)!.needsMySignature).toBe(false);
  });
  it("runs a whole order in airplane mode between six phones, then puts it on the server when the signal returns", async () => {
    const P = phones, before = P.sharma!.requests; await P.imran!.core.setAvailable(true); await air(true); for (const p of Object.values(P)) expect(p.core.state.online).toBe(false);
    expect(await run(20_000, () => Object.values(P).every((p) => !!p.core.state.lane?.hub))).toBe(true); expect(P.sharma!.core.state.lane).toMatchObject({ shops: 4, shopsNear: 4, shopsNeeded: 3 });
    const r = await P.priya!.core.placeOrder({ items: basket(P.priya!.core, { amul_taaza_500ml: 2000, maggi_4pk: 1000, tomato_loose: 500 }), drop: drop(), channel: "app", originShopId: L.shops.sharma.id }); if (r.via !== "lane") throw new Error(r.via); expect(r.code).toMatch(/^KQ-[A-Z]\d{3}$/);
    const c = P.imran!.core, trip = () => c.state.data!.trips.find((x) => x.source === "lane" && x.orderCodes.includes(r.code))!; expect(await run(20_000, () => !!trip() && trip().stops.some((s) => s.address === "14, 11th Cross"))).toBe(true);
    const sharma = P.sharma!.core.state.data!; expect(sharma.orders.find((o) => o.id === r.id)).toMatchObject({ source: "lane", status: "planned", customerName: "Priya Nair", riderName: "Imran Khan" }); expect(P.lakshmi!.core.state.data!.orders.some((o) => o.id === r.id)).toBe(false); expect(JSON.stringify(P.lakshmi!.core.state.data)).not.toContain("11th Cross");
    for (const k of ["sharma", "lakshmi", "ganesh"]) { const l = P[k]!.core.state.data!.pickLists.find((x) => x.source === "lane")!; expect(l.lines).toHaveLength(1); await P[k]!.core.pack(l); }
    expect((await askLocally(`Why ${r.code}?`, P.sharma!.core.state.data!, P.sharma!.core.node, L.shops.sharma.id)).text).toContain("Imran Khan is going to");
    await run(5000); await c.startTrip(trip()); for (const s of trip().stops.filter((x) => x.kind === "pickup")) { await c.pickUp(trip(), s); await run(1000); }
    const s = trip().stops.find((x) => x.kind === "drop")!; expect(trip().stops.filter((x) => x.kind === "pickup").every((x) => x.doneAt)).toBe(true);
    const p = P.imran!; await c.node!.stop(); p.core = p.make(); await p.core.boot(); await run(6000); // the rider's phone restarts halfway
    const c2 = p.core, t2 = c2.state.data!.trips.find((x) => x.orderCodes.includes(r.code))!; expect(t2.stops.filter((x) => x.kind === "pickup").every((x) => x.doneAt)).toBe(true);
    await c2.deliver(t2, s, { gps: { latitude: s.lat, longitude: s.lng, accuracy: 6 }, photoSha: null, motionSha: null }); expect(await run(15_000, () => P.priya!.core.state.data!.orders.find((o) => o.id === r.id)?.status === "delivered")).toBe(true);
    expect(stock(P.sharma!.core, "maggi_4pk").onHandMilli).toBe(8000); expect(P.sharma!.core.state.data!.laneDues.map((d) => d.paise).sort((a, b) => a - b)).toEqual([2000, 5600]); expect(P.sharma!.requests).toBe(before); // not one request left the phone
    await air(false); for (const x of Object.values(P)) await x.core.sync(); for (const x of Object.values(P)) await x.core.sync();
    const o = await L.priya.call("orders.get", { id: r.id }); expect(o).toMatchObject({ status: "delivered", code: r.code }); expect((await L.priya.call("proofs.get", { id: o.proofId! })).status).toBe("verified");
    await vi.waitFor(() => { for (const x of Object.values(P)) expect(x.core.state.lane).toBeNull(); }); // its work is done and saved, so the radio is off
    expect(stock(P.sharma!.core, "maggi_4pk").onHandMilli).toBe(8000); expect(P.sharma!.core.state.data!.laneDues).toEqual([]); expect((await L.sharma.call("ledger.entries", { query: { laneId: L.lane.id } })).items.filter((e) => e.orderCode === r.code)).toHaveLength(2);
  }, 120_000);
  it("sends an order by internet when no lane took it", async () => {
    await air(true, ["sharma"]); const c = phones.sharma!.core; await run(3000); // alone, so there is no hub
    expect(await c.placeOrder({ items: basket(c, { parle_g: 1000 }), drop: drop(), customerName: "Walk in", channel: "counter", originShopId: L.shops.sharma.id })).toEqual({ via: "queue" }); await air(false, ["sharma"]);
    expect(c.state.data!.orders.some((o) => o.customerName === "Walk in" && o.source === "cloud")).toBe(true); expect(c.state.queued).toEqual([]);
  });
  it("signs out without leaving anything of that person behind", async () => { const p = phones.priya!; await p.core.signOut(); expect(p.core.state).toMatchObject({ phase: "out", data: null }); expect(await p.db.all(`u/${L.priya.me.user.id}/snapshot`)).toEqual([]); });
});
