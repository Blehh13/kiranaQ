import { DEFAULT_PARAMS, rng, type Lane, type Params, type Trip } from "./types";
import { makeTrips } from "./trips";
import { makeQubo } from "./qubo";
import { solveGreedy } from "./solvers";
import { DEFAULT_CONFIG, dispatch, planDispatch, type Strategy, type StrategyMetrics } from "./engine";

/** Reproducible synthetic lane, following solver/bench.cpp's randomLane. Distances, speeds and stock are simulated. */
export function randomLane(seed: number, nO: number, nR: number, nS: number, opts: { scarce?: boolean } = {}): Lane {
  const g = rng(seed), U = (a: number, b: number) => a + g() * (b - a), SKU = 24;
  const shops = Array.from({ length: nS }, () => ({ x: U(0, 130), y: U(0, 20) }));
  const stock = shops.map(() => new Array<number>(SKU).fill(0));
  for (let k = 0; k < SKU; k++) {
    let have = 0;
    for (let s = 0; s < nS; s++) if (g() < 0.35) { stock[s]![k] = 1 + Math.floor(U(0, opts.scarce ? 2 : 8)); have++; }
    if (!have) stock[Math.floor(U(0, nS - 0.01))]![k] = opts.scarce ? 2 : 6;
  }
  const riders = Array.from({ length: nR }, () => ({ at: { x: U(0, 130), y: U(0, 20) }, ready: g() < 0.5 ? 0 : U(0, 3) }));
  const orders = Array.from({ length: nO }, () => {
    const d = U(150, 500), f = U(0.2, 0.8), k = 1 + Math.floor(U(0, 2.99)), items: [number, number][] = [];
    const at = { x: 65 + (g() < 0.5 ? -1 : 1) * d * f, y: 10 + (g() < 0.5 ? -1 : 1) * d * (1 - f) };
    while (items.length < k) {
      const sku = Math.floor(U(0, SKU - 0.01));
      if (items.some((i) => i[0] === sku)) continue;
      items.push([sku, Math.min(Math.max(...stock.map((s) => s[sku]!)), 1 + Math.floor(U(0, 1.99)))]);
    }
    return { at, items, waited: 0, priority: 1 };
  });
  return { shops, stock, riders, orders };
}

export type RushMode = "kiranaq" | "greedy" | "one_by_one";
export interface RushResult { orders: number; onTime: number; delivered: number; lost: number; trips: number; meanMin: number }

/** Keep dispatching until every order is out. Each wave re-solves with the riders' new ready times. */
export function simulateRush(lane: Lane, mode: RushMode, P: Params = DEFAULT_PARAMS): RushResult {
  const L: Lane = structuredClone(lane), done: number[] = [];
  let trips = 0, lost = 0;
  const run = (t: Trip) => {
    done.push(...t.eta); trips++;
    L.riders[t.rider] = { at: L.shops[0]!, ready: t.end };
    for (const u of t.uses) L.stock[u.shop]![u.sku]! -= u.qty;
  };
  if (mode === "one_by_one") {
    for (const o of lane.orders) {
      const options = makeTrips({ ...L, orders: [o] }, { ...P, maxBundle: 1 });
      if (!options.length) { lost++; continue; }
      run(options.reduce((a, b) => (b.eta[0]! < a.eta[0]! ? b : a)));
    }
  } else while (L.orders.length) {
    const tr = makeTrips(L, P);
    if (!tr.length) { lost += L.orders.length; break; }
    const q = makeQubo(L, P, tr), s = mode === "greedy" ? solveGreedy(L, tr, q) : dispatch(L, tr, q, { ...DEFAULT_CONFIG, params: P });
    if (!s.plans.length) { lost += L.orders.length; break; }
    let gone = 0;
    for (const i of s.plans) { run(tr[i]!); gone |= tr[i]!.orders; }
    L.orders = L.orders.filter((_, o) => !((gone >> o) & 1));
  }
  return { orders: lane.orders.length, onTime: done.filter((e) => e <= P.promise).length, delivered: done.length, lost, trips, meanMin: done.length ? done.reduce((a, b) => a + b, 0) / done.length : 0 };
}

export interface BenchmarkRow { strategy: Strategy; gapMeanPct: number; gapP95Pct: number; msP50: number; msP95: number; provenPct: number; tripsMean: number; lateMean: number; avgDeliveryMin: number; routeCostMean: number }
export interface RushRow { mode: RushMode; onTimePct: number; tripsPer100: number; meanMin: number; unfillablePct: number }
export interface Benchmark { orders: number; riders: number; shops: number; lanes: number; firstSeed: number; scarce: boolean; variablesMedian: number; tripGenMsP50: number; memoryBytesMax: number; rows: BenchmarkRow[]; rush: RushRow[] }

const pct = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))] ?? 0;
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

export function runBenchmark(o: { orders: number; riders: number; shops: number; lanes: number; firstSeed?: number; scarce?: boolean; rush?: boolean }): Benchmark {
  const firstSeed = o.firstSeed ?? 1000, all: Record<Strategy, StrategyMetrics[]> = { greedy: [], exact: [], kiranaq: [] };
  const vars: number[] = [], gen: number[] = [], mem: number[] = [], modes: RushMode[] = ["kiranaq", "greedy", "one_by_one"];
  const rushes: Record<RushMode, RushResult[]> = { kiranaq: [], greedy: [], one_by_one: [] };
  for (let i = 0; i < o.lanes; i++) {
    const lane = randomLane(firstSeed + i, o.orders, o.riders, o.shops, { scarce: o.scarce }), r = planDispatch(lane);
    vars.push(r.qubo.variables); gen.push(r.tripGenMs); mem.push(r.memoryBytes);
    for (const s of r.strategies) all[s.strategy].push(s);
    if (o.rush !== false) for (const m of modes) rushes[m].push(simulateRush(lane, m));
  }
  const num = (s: Strategy, f: (m: StrategyMetrics) => number) => all[s].map(f);
  return {
    orders: o.orders, riders: o.riders, shops: o.shops, lanes: o.lanes, firstSeed, scarce: !!o.scarce, variablesMedian: pct(vars, 0.5), tripGenMsP50: pct(gen, 0.5), memoryBytesMax: Math.max(0, ...mem),
    rows: (["greedy", "exact", "kiranaq"] as const).map((s) => ({
      strategy: s, gapMeanPct: avg(num(s, (m) => m.gapPct ?? 0)), gapP95Pct: pct(num(s, (m) => m.gapPct ?? 0), 0.95), msP50: pct(num(s, (m) => m.runtimeMs), 0.5), msP95: pct(num(s, (m) => m.runtimeMs), 0.95),
      provenPct: 100 * avg(num(s, (m) => +m.proven)), tripsMean: avg(num(s, (m) => m.trips)), lateMean: avg(num(s, (m) => m.late)), avgDeliveryMin: avg(num(s, (m) => m.avgDeliveryMin ?? 0)), routeCostMean: avg(num(s, (m) => m.routeCost)),
    })),
    rush: o.rush === false ? [] : modes.map((mode) => {
      const rs = rushes[mode], sum = (f: (r: RushResult) => number) => rs.reduce((a, r) => a + f(r), 0), n = sum((r) => r.orders), lost = sum((r) => r.lost);
      return { mode, onTimePct: (100 * sum((r) => r.onTime)) / n, tripsPer100: (100 * sum((r) => r.trips)) / Math.max(1, n - lost), meanMin: avg(rs.map((r) => r.meanMin)), unfillablePct: (100 * lost) / n };
    }),
  };
}
