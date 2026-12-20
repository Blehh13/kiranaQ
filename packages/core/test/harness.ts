import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client, type View } from "@kiranaq/api-client";
import { connect } from "@kiranaq/database";
import { generateKeyPair, proofMessage, sha256Hex, signEs256, type ProofBundle } from "@kiranaq/shared";
import { signingMessage } from "@kiranaq/ledger";
import { createApp, diskStorage, handle, type App } from "../src/index";

export const APP_URL = "http://localhost:3000";
export interface Who { call: Client; token: string; me: View<"MeView">; email: string }
let dbs = 0;
/** With TEST_DATABASE_URL set, each test file gets its own database on that server. Otherwise it runs on the embedded one. */
async function freshDatabase(): Promise<string | undefined> {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) return undefined;
  const { default: pg } = await import("pg"), name = `kq_test_${process.pid}_${Date.now()}_${++dbs}`, c = new pg.Client(admin);
  await c.connect(); await c.query(`create database ${name}`); await c.end();
  const u = new URL(admin); u.pathname = `/${name}`; return u.toString();
}
export async function boot() {
  const clock = { offsetMs: 0 };
  const app = await createApp({
    connection: await connect({ url: await freshDatabase() }), migrate: true, now: () => new Date(Date.now() + clock.offsetMs),
    settings: { authSecret: "test-secret-test-secret-test-secret", appUrl: APP_URL, production: false, demo: true, ai: null, mail: null, push: null, cronSecret: "cron-secret-cron-secret", storage: diskStorage(mkdtempSync(join(tmpdir(), "kq-"))) },
  });
  return { app, clock, pass: (min: number) => { clock.offsetMs += min * 60_000; } };
}
export const caller = (app: App, token?: string): Client => createClient({ baseUrl: APP_URL, token: () => token, fetch: ((u: string, i?: RequestInit) => handle(app, new Request(u, i))) as typeof fetch });

let n = 0;
export async function person(app: App, name: string, role: "shopkeeper" | "rider" | "customer"): Promise<Who> {
  const email = `${name.toLowerCase().replace(/\W/g, "")}${++n}@example.com`, r = await caller(app)("auth.register", { body: { email, password: "correct horse battery", name, role, client: "mobile" } });
  return { call: caller(app, r.token!), token: r.token!, me: r.me, email };
}
export async function device(w: Who) {
  const pair = generateKeyPair(), d = await w.call("devices.register", { body: { name: "Test phone", platform: "android", publicKey: pair.publicKey, keyBacking: "software" } });
  return { id: d.id, sign: (m: string) => signEs256(m, pair.privateKey) };
}
export type Device = Awaited<ReturnType<typeof device>>;
export const BASE = { lat: 13.0031, lng: 77.5703 };
export async function shopFor(w: Who, name: string, dLat: number, dLng: number) {
  return w.call("shops.create", { body: { name, ownerName: w.me.user.name, address: "8th Cross", lat: BASE.lat + dLat, lng: BASE.lng + dLng, upiId: `${name.toLowerCase().replace(/\W/g, "")}@okbank` } });
}
export async function openAllDay(w: Who, shopId: string) { await w.call("shops.update", { id: shopId, body: { hours: Array.from({ length: 7 }, (_, day) => ({ day, opens: "00:00", closes: "24:00", closed: false })) } }); }
export async function stockUp(w: Who, shopId: string, items: Record<string, [qty: number, rupees: number]>) {
  const out: Record<string, string> = {};
  for (const [sku, [qty, rupees]] of Object.entries(items)) {
    const p = (await w.call("products.search", { query: { q: "" } })).find((x) => x.sku === sku)!;
    out[sku] = (await w.call("inventory.add", { shopId, body: { productId: p.id, pricePaise: rupees * 100, openingMilli: qty * 1000, lowStockMilli: 1000 } })).id;
  }
  return out;
}
/** A lane of four real shops, two riders and two customers, made entirely through the public API. */
export async function laneOfFour(app: App) {
  const [sharma, lakshmi, ganesh, anand, imran, suresh, priya, rahul] = await Promise.all([person(app, "Ramesh Sharma", "shopkeeper"), person(app, "Lakshmi Rao", "shopkeeper"), person(app, "Ganesh Gowda", "shopkeeper"), person(app, "Anand Shetty", "shopkeeper"), person(app, "Imran Khan", "rider"), person(app, "Suresh Kumar", "rider"), person(app, "Priya Nair", "customer"), person(app, "Rahul Mehta", "customer")]) as [Who, Who, Who, Who, Who, Who, Who, Who];
  const shops = { sharma: await shopFor(sharma, "Sharma General", 0, 0), lakshmi: await shopFor(lakshmi, "Lakshmi Provisions", 0.0008, 0.0004), ganesh: await shopFor(ganesh, "Ganesh Fruits", -0.0005, 0.0008), anand: await shopFor(anand, "Anand Bakery", 0.0011, -0.0005) };
  for (const [w, x] of [[sharma, shops.sharma], [lakshmi, shops.lakshmi], [ganesh, shops.ganesh], [anand, shops.anand]] as const) await openAllDay(w, x.id);
  const items = { sharma: await stockUp(sharma, shops.sharma.id, { maggi_4pk: [10, 56], parle_g: [30, 10] }), lakshmi: await stockUp(lakshmi, shops.lakshmi.id, { amul_taaza_500ml: [20, 28], eggs_loose: [60, 7] }), ganesh: await stockUp(ganesh, shops.ganesh.id, { tomato_loose: [5, 40], onion_loose: [10, 35] }), anand: await stockUp(anand, shops.anand.id, { bread_400g: [8, 45], eggs_loose: [12, 8] }) };
  const lane = await sharma.call("lanes.create", { body: { name: "Test lane", area: "Malleshwaram", city: "Bengaluru", shopId: shops.sharma.id } });
  const inv = await sharma.call("lanes.invite", { id: lane.id, body: { role: "shopkeeper", maxUses: 3 } });
  for (const [w, x] of [[lakshmi, shops.lakshmi], [ganesh, shops.ganesh], [anand, shops.anand]] as const) await w.call("lanes.join", { body: { code: inv.code, shopId: x.id } });
  const rinv = await sharma.call("lanes.invite", { id: lane.id, body: { role: "rider", maxUses: 2 } });
  for (const w of [imran, suresh]) { await w.call("lanes.join", { body: { code: rinv.url } }); await w.call("riders.availability", { body: { laneId: lane.id, available: true } }); }
  for (const w of [priya, rahul]) await w.call("lanes.joinAsCustomer", { id: lane.id });
  return { lane, shops, items, sharma, lakshmi, ganesh, anand, imran, suresh, priya, rahul };
}
export type Four = Awaited<ReturnType<typeof laneOfFour>>;
export const drop = (dLat = 0.0014, dLng = 0.0012) => ({ lat: BASE.lat + dLat, lng: BASE.lng + dLng, address: "14, 11th Cross" });

export function bundleFor(stop: { orderId: string | null; lat: number; lng: number }, riderId: string, o: Partial<ProofBundle> = {}): ProofBundle {
  return { v: 1, order_id: stop.orderId!, rider_id: riderId, timestamp: new Date().toISOString(), gps: { latitude: stop.lat, longitude: stop.lng, accuracy: 6 }, photo_sha256: sha256Hex("photo"), gyro_trace_sha256: null, app_build: "test", simulated: false, ...o };
}
/** Rides every open trip of a rider to the end, with real signatures. */
export async function rideAll(w: Who, d: Device, o: Partial<ProofBundle> = {}) {
  const proofs = [];
  for (const t of await w.call("riders.trips")) {
    await w.call("delivery.start", { assignmentId: t.id });
    for (const st of t.stops.filter((x) => x.kind === "pickup")) await w.call("delivery.pickup", { stopId: st.id });
    for (const st of t.stops.filter((x) => x.kind === "drop")) { const b = bundleFor(st, t.riderId, o); proofs.push((await w.call("delivery.complete", { stopId: st.id, body: { bundle: b, signature: d.sign(proofMessage(b)), deviceId: d.id } })).proof); }
  }
  return proofs;
}
export async function signAll(w: Who, d: Device, laneId: string, shopId: string) {
  for (const e of (await w.call("ledger.entries", { query: { laneId, limit: 100 } })).items) if (e.needsMySignature) await w.call("ledger.sign", { id: e.id, body: { shopId, signature: d.sign(signingMessage(e.hash)), deviceId: d.id } });
}
export const product = async (w: Who, laneId: string, sku: string) => (await w.call("products.store", { query: { laneId } })).products.find((p) => p.sku === sku)!;
