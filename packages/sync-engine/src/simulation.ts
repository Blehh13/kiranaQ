import { rng } from "@kiranaq/dispatch-engine";
import { fromLocal, keyPairFromSeed, newId, sha256Hex, signEs256, type KeyPair } from "@kiranaq/shared";
import { LaneNode, MemoryStore, offlineCode, type NodeOptions, type ShelfItem } from "./lane-node";
import type { Door, LaneOrderIn, Roster, SignedProof } from "@kiranaq/shared/lane";
import { LoopbackNetwork } from "./transport";

/** Many phones in one process on a virtual clock, with real signatures. Used by the tests and the offline load test. */
export class LaneSimulation {
  now = Date.UTC(2026, 11, 20, 12); readonly net: LoopbackNetwork; readonly roster: Roster; readonly nodes = new Map<string, LaneNode>(); readonly products: string[];
  readonly shelves = new Map<string, ShelfItem[]>(); private stores = new Map<string, MemoryStore>(); private keys = new Map<string, KeyPair>(); readonly rand: () => number;
  /** Broken promises: two hubs at once, or logs that disagree. Must stay empty. */
  broken: string[] = [];
  constructor(readonly o: { shops: number; riders: number; customers?: number; products?: number; stock?: number; seed?: number; loss?: number; solver?: NodeOptions["solver"] }) {
    this.rand = rng(o.seed ?? 1); this.net = new LoopbackNetwork({ loss: o.loss, random: this.rand }); this.products = Array.from({ length: o.products ?? 6 }, () => newId());
    const centre = { lat: 13.0031, lng: 77.5703 }, member = (kind: "shop" | "rider" | "customer", i: number) => { const deviceId = newId(), k = keyPairFromSeed(`${o.seed}${kind}${i}`), p = kind === "shop" ? fromLocal(centre, { x: (i % 3) * 110 - 110, y: Math.floor(i / 3) * 90 }) : { lat: null, lng: null }; this.keys.set(deviceId, k); return { deviceId, publicKey: k.publicKey, kind, id: newId(), name: `${kind} ${i + 1}`, ...p }; };
    const members = [...Array.from({ length: o.shops }, (_, i) => member("shop", i)), ...Array.from({ length: o.riders }, (_, i) => member("rider", i)), ...Array.from({ length: o.customers ?? 0 }, (_, i) => member("customer", i))];
    this.roster = { laneId: newId(), version: "v1", hubShopId: members[0]!.id, demo: false, settings: { promiseMin: 10, riderSpeedMPerMin: 250, maxOrdersPerTrip: 3 }, members };
    for (const m of members) if (m.kind === "shop") this.shelves.set(m.id, this.products.filter((_, p) => (p + members.indexOf(m)) % 2 === 0 || o.shops === 1).map((productId, p) => ({ productId, onHandMilli: (o.stock ?? 100) * 1000, pricePaise: 2000 + 100 * p })));
  }
  shop = (i: number) => this.roster.members.filter((m) => m.kind === "shop")[i]!;
  rider = (i: number) => this.roster.members.filter((m) => m.kind === "rider")[i]!;
  customer = (i: number) => this.roster.members.filter((m) => m.kind === "customer")[i]!;
  node = (m: { deviceId: string }) => this.nodes.get(m.deviceId)!;
  sign = (deviceId: string, m: string) => signEs256(m, this.keys.get(deviceId)!.privateKey);
  async boot(m: { deviceId: string; id: string; kind: string }) {
    const store = this.stores.get(m.deviceId) ?? new MemoryStore(); this.stores.set(m.deviceId, store);
    const n = new LaneNode({ roster: this.roster, deviceId: m.deviceId, transport: this.net.transport(m.deviceId), store, sign: (x) => this.sign(m.deviceId, x), now: () => this.now, random: this.rand, solver: this.o.solver, ...(m.kind === "shop" ? { shelf: () => this.shelves.get(m.id)! } : {}), onError: (e) => this.broken.push(String(e)) });
    this.nodes.set(m.deviceId, n); await n.start(); if (m.kind === "rider") n.setHere({ available: true, lat: null, lng: null }); return n;
  }
  async bootAll() { for (const m of this.roster.members) await this.boot(m); }
  async kill(m: { deviceId: string }) { const n = this.nodes.get(m.deviceId)!; this.nodes.delete(m.deviceId); await n.stop(); }
  hubs = () => [...this.nodes.values()].filter((n) => n.hubInfo()?.me);
  async run(ms: number, until?: () => boolean): Promise<boolean> {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 50; this.net.deliver(this.now); for (const n of this.nodes.values()) await n.idle();
      if (this.now % 250 === 0) for (const n of this.nodes.values()) await n.tick();
      if (this.hubs().length > 1) this.broken.push(`two hubs at ${this.now}`);
      if (until?.()) return true;
    }
    return !until;
  }
  order(shop: { id: string }, items: [product: number, qty: number][], at = { x: 400 * this.rand() - 200, y: 400 * this.rand() - 200 }): { order: LaneOrderIn; door: Door } {
    const id = newId(this.now), p = fromLocal({ lat: 13.0031, lng: 77.5703 }, at);
    return { order: { id, code: offlineCode(id), originShopId: shop.id, ...p, items: items.map(([i, q]) => ({ productId: this.products[i]!, name: `Product ${i}`, unit: "unit" as const, qtyMilli: q * 1000, pricePaise: 3000 })), placedAt: this.now, promiseMin: 10, priority: 1 }, door: { orderId: id, name: "Secret Person", address: "14, Hidden Street", ...p, note: null, customerId: null } };
  }
  proof(rider: { deviceId: string; id: string }, orderId: string, at: { lat: number; lng: number }, message: (b: SignedProof["bundle"]) => string): SignedProof {
    const bundle = { v: 1 as const, order_id: orderId, rider_id: rider.id, timestamp: new Date(this.now).toISOString(), gps: { latitude: at.lat, longitude: at.lng, accuracy: 6 }, photo_sha256: sha256Hex("photo"), gyro_trace_sha256: null, app_build: "sim", simulated: false };
    return { orderId, bundle, signature: this.sign(rider.deviceId, message(bundle)), deviceId: rider.deviceId };
  }
  /** Compares the committed logs of every shop's phone, line by line. */
  checkLogs() {
    const logs = [...this.nodes.values()].filter((n) => n.voter).map((n) => n.upload().entries.map((e) => e.entry.body.id)), longest = logs.reduce((a, b) => (b.length > a.length ? b : a), []);
    for (const l of logs) if (l.some((id, i) => id !== longest[i])) this.broken.push("two phones committed different logs");
    for (const n of this.nodes.values()) if (n.voter) for (const s of n.myShelf()) if (s.onHandMilli - s.promisedMilli - s.goneMilli < 0) this.broken.push(`${n.me.name} promised more than it has`);
  }
}
