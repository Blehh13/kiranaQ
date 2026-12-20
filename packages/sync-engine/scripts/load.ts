/**
 * Offline load test: a lane of phones with no internet, all in this process. Every message is signed and checked for real,
 * and the planner really runs. The radio and the clock are simulated, so "lane seconds" are simulated time.
 * Run: pnpm load:offline
 */
import { arch, cpus, platform } from "node:os";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { proofMessage } from "@kiranaq/shared";
import { LaneSimulation } from "../src/index";
interface Case { name: string; orders: number; riders: number; shops: number; stock: number; loss: number; chaos: boolean }
const CASES: Case[] = [
  { name: "15 orders, 5 riders", orders: 15, riders: 5, shops: 4, stock: 100, loss: 0.02, chaos: false }, { name: "30 orders, 8 riders", orders: 30, riders: 8, shops: 5, stock: 100, loss: 0.02, chaos: false },
  { name: "15 orders, 5 riders, scarce stock", orders: 15, riders: 5, shops: 4, stock: 4, loss: 0.02, chaos: false }, { name: "15 orders, 5 riders, the hub dies, 10% loss", orders: 15, riders: 5, shops: 4, stock: 100, loss: 0.1, chaos: true },
];
const SEEDS = 5, q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]! : null; }, one = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const rows = [];
for (const c of CASES) {
  const waits: number[] = [], solves: number[] = [], takeovers: number[] = [], wall: number[] = []; let delivered = 0, short = 0, broken = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const t0 = performance.now(), s = new LaneSimulation({ shops: c.shops, riders: c.riders, stock: c.stock, seed, loss: c.loss }); await s.bootAll(); await s.run(20_000, () => s.hubs().length === 1);
    const ids = new Map<string, number>(), seen = new Set<string>(), look = () => { const n = [...s.nodes.values()].find((x) => x.voter)!; for (const o of n.state.orders.values()) if (o.status !== "waiting" && !seen.has(o.id) && ids.has(o.id)) { seen.add(o.id); waits.push((s.now - ids.get(o.id)!) / 1000); } for (const x of s.nodes.values()) if (x.hubInfo()?.me && x.lastPlan) solves.push(x.lastPlan.ms); };
    for (let i = 0; i < c.orders; i++) { // every order within two seconds
      const at = i % c.shops, m = s.shop(at), a = Math.floor(s.rand() * 6), o = s.order(m, [[a, 1 + Math.floor(s.rand() * 2)], [(a + 1) % 6, 1]]); ids.set(o.order.id, s.now); await s.node(m).place(o.order, o.door); await s.run(2000 / c.orders);
    }
    if (c.chaos) { const dead = s.hubs()[0]?.me; if (dead) { await s.kill(dead); const t = s.now; await s.run(60_000, () => s.hubs().length === 1); takeovers.push((s.now - t) / 1000); await s.run(5000, () => { look(); return false; }); await s.boot(dead); } }
    const end = s.now + 15 * 60_000; // riders work for up to 15 minutes of lane time
    const ride = async () => { for (let i = 0; i < c.riders; i++) { const m = s.rider(i), n = s.node(m); for (const { trip } of n.riderTrips()) if (trip.status === "assigned") { await n.startTrip(trip.id); for (const st of trip.stops) if (st.kind === "pickup") await n.pickUp(trip.id, st.shopId!); else { const o = n.riderTrips().find((x) => x.trip.id === trip.id)!.orders.find((x) => x.id === st.orderId)!; await n.deliver(trip.id, s.proof(m, o.id, o, proofMessage)); } } } };
    let was = -1, since = s.now; // an order that is short now may be filled later, so only a quiet minute and a half ends the run early
    while (s.now < end) { await s.run(1000); look(); if (s.now % 5000 < 1000) await ride(); const n = [...s.nodes.values()].find((x) => x.voter)!; const done = [...n.state.orders.values()].filter((o) => o.status === "delivered").length; if (done !== was) { was = done; since = s.now; } if (done === ids.size || s.now - since > 90_000) break; }
    await s.run(10_000); s.checkLogs(); const hub = s.hubs()[0] ?? [...s.nodes.values()].find((x) => x.voter)!; for (const id of ids.keys()) { const o = hub.state.orders.get(id); if (o?.status === "delivered") delivered++; else if (hub.short.has(id)) short++; } broken += s.broken.length; if (s.broken.length) console.error(c.name, seed, s.broken.slice(0, 3)); wall.push(performance.now() - t0);
  }
  const row = { case: c.name, runs: SEEDS, orders: c.orders * SEEDS, delivered, shortOfStock: short, unexplained: c.orders * SEEDS - delivered - short, brokenPromises: broken, laneSecondsToPlanP50: one(q(waits, 0.5)), laneSecondsToPlanP95: one(q(waits, 0.95)), solverMsP95: one(q(solves, 0.95)), takeoverSecondsMax: takeovers.length ? one(Math.max(...takeovers)) : null, realSecondsPerRun: one(wall.reduce((a, b) => a + b, 0) / SEEDS / 1000) };
  rows.push(row); console.log(JSON.stringify(row));
}
writeFileSync(fileURLToPath(new URL("../load.json", import.meta.url)), JSON.stringify({ at: new Date().toISOString(), machine: `${cpus()[0]?.model.trim()}, ${platform()} ${arch()}, Node ${process.version}`, note: "Phones, radio and clock are simulated. Signatures and the planner are real.", rows }, null, 2));
