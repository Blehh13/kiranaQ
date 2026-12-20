/**
 * Server load test: a whole rush through the public API, with real concurrency, on a throwaway Postgres.
 * Requests are handled in this process, so network time is not included. Riders finish their trips at once.
 * Run: pnpm load:server   (set TEST_DATABASE_URL to use another Postgres server)
 */
import { writeFileSync } from "node:fs";
import { arch, cpus, platform } from "node:os";
import { fileURLToPath } from "node:url";
import { rng } from "@kiranaq/dispatch-engine";
import { BASE, boot, device, openAllDay, person, rideAll, shopFor, stockUp, type Device, type Who } from "../test/harness";
import postgres from "../test/pg-server";
const SKUS: [string, number][] = [["maggi_4pk", 56], ["parle_g", 10], ["amul_taaza_500ml", 28], ["eggs_loose", 7], ["tomato_loose", 40], ["onion_loose", 35], ["bread_400g", 45]];
const CASES = [{ name: "15 orders, 5 riders", orders: 15, riders: 5, stock: 60 }, { name: "30 orders, 8 riders", orders: 30, riders: 8, stock: 60 }, { name: "15 orders, 5 riders, scarce stock", orders: 15, riders: 5, stock: 4 }], RUNS = 3;
const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]!) : null; }, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
console.info = () => undefined; const stop = await postgres(), rows = [];
for (const c of CASES) {
  const place: number[] = [], settle: number[] = [], solve: number[] = [], total: number[] = []; let delivered = 0, needsAction = 0, other = 0, oversold = 0, verified = 0, refused = 0;
  for (let run = 1; run <= RUNS; run++) {
    const { app, pass } = await boot(), g = rng(run * 97), people = async (n: number, name: string, role: "shopkeeper" | "rider" | "customer") => { const out: Who[] = []; for (let i = 0; i < n; i++) { if (i % 6 === 0) pass(2); out.push(await person(app, `${name} ${String.fromCharCode(65 + (i % 26))}x`, role)); } return out; };
    const keepers = await people(4, "Keeper", "shopkeeper"), riders = await people(c.riders, "Rider", "rider"), customers = await people(c.orders, "Customer", "customer"), shops = [];
    for (const [i, w] of keepers.entries()) { const s = await shopFor(w, `Shop ${i + 1}`, 0.0007 * (i % 2), 0.0006 * Math.floor(i / 2)); await openAllDay(w, s.id); shops.push(s); }
    const items = []; for (const [i, w] of keepers.entries()) items.push(await stockUp(w, shops[i]!.id, Object.fromEntries(SKUS.filter((_, k) => (k + i) % 2 === 0).map(([sku, rs]) => [sku, [c.stock, rs]]))));
    const lane = await keepers[0]!.call("lanes.create", { body: { name: "Load lane", area: "Test", city: "Bengaluru", shopId: shops[0]!.id } }), inv = await keepers[0]!.call("lanes.invite", { id: lane.id, body: { role: "shopkeeper", maxUses: 3 } }), rinv = await keepers[0]!.call("lanes.invite", { id: lane.id, body: { role: "rider", maxUses: c.riders } });
    for (const [i, w] of keepers.entries()) if (i) await w.call("lanes.join", { body: { code: inv.code, shopId: shops[i]!.id } });
    const keys: Device[] = []; for (const w of riders) { await w.call("lanes.join", { body: { code: rinv.url } }); await w.call("riders.availability", { body: { laneId: lane.id, available: true } }); keys.push(await device(w)); } for (const w of customers) await w.call("lanes.joinAsCustomer", { id: lane.id });
    const store = (await customers[0]!.call("products.store", { query: { laneId: lane.id } })).products, t0 = performance.now();
    const ids = await Promise.all(customers.map(async (w) => { // all at the same moment
      const a = Math.floor(g() * store.length), b = (a + 1 + Math.floor(g() * (store.length - 1))) % store.length, t = performance.now();
      try { const o = await w.call("orders.create", { body: { laneId: lane.id, items: [a, b].map((k) => ({ productId: store[k]!.id, qtyMilli: 1000 })), drop: { lat: BASE.lat + (g() - 0.5) * 0.005, lng: BASE.lng + (g() - 0.5) * 0.005, address: "Somewhere near" } } }); place.push(performance.now() - t); return o.id; } catch { refused++; return null; }
    }));
    const list = async () => (await keepers[0]!.call("orders.list", { query: { laneId: lane.id, limit: 100 } })).items, open = async () => (await list()).filter((o) => !["delivered", "cancelled", "needs_action"].includes(o.status)).length;
    for (let i = 0; i < 200; i++) { if (!(await list()).some((o) => o.status === "held")) break; const plans = await keepers[0]!.call("dispatch.plans", { laneId: lane.id, query: { limit: 1 } }); if (i > 10 && plans.items.length) break; await wait(50); } settle.push(performance.now() - t0);
    for (let i = 0; i < 40 && (await open()); i++) { pass(1); const done = await Promise.all(riders.map((w, k) => rideAll(w, keys[k]!))); verified += done.flat().filter((p) => p.status === "verified").length; await wait(150); if (!done.flat().length) await keepers[0]!.call("dispatch.run", { laneId: lane.id }).catch(() => undefined); }
    total.push(performance.now() - t0); for (const o of await list()) if (o.status === "delivered") delivered++; else if (o.status === "needs_action") needsAction++; else other++; void ids;
    for (const p of (await keepers[0]!.call("dispatch.plans", { laneId: lane.id, query: { limit: 100 } })).items) if (p.runtimeMs !== null) solve.push(p.runtimeMs);
    for (const [i, w] of keepers.entries()) for (const x of await w.call("inventory.list", { shopId: shops[i]!.id, query: {} })) if (x.onHandMilli < 0 || x.heldMilli < 0 || x.onHandMilli < x.heldMilli) oversold++; void items; await app.close();
  }
  const row = { case: c.name, runs: RUNS, orders: c.orders * RUNS, delivered, needsDecision: needsAction, stillOpen: other, refused, proofsVerified: verified, shelvesOversold: oversold, orderMsP50: q(place, 0.5), orderMsP95: q(place, 0.95), plannerMsP50: q(solve, 0.5), plannerMsP95: q(solve, 0.95), allPlannedMsMax: q(settle, 1), rushMsMax: q(total, 1) }; rows.push(row); console.log(JSON.stringify(row));
}
await stop?.(); writeFileSync(fileURLToPath(new URL("../load.json", import.meta.url)), JSON.stringify({ at: new Date().toISOString(), machine: `${cpus()[0]?.model.trim()}, ${platform()} ${arch()}, Node ${process.version}`, note: "Public API on a local Postgres 17, all orders placed at the same moment, no network time.", rows }, null, 2)); process.exit(0);
