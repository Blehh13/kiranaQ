import { DEFAULT_PARAMS, now, type Lane, type Params, type Solution, type Trip } from "./types";
import { makeTrips } from "./trips";
import { makeQubo, violations, type Qubo } from "./qubo";
import { DEFAULT_SB, solveExact, solveGreedy, solveSA, solveSB, type SbParams } from "./solvers";

export interface SolverConfig { params: Params; sb: SbParams; exactMaxOrders: number; exactLimitMs: number; polishMs: number }
export const DEFAULT_CONFIG: SolverConfig = { params: DEFAULT_PARAMS, sb: DEFAULT_SB, exactMaxOrders: 16, exactLimitMs: 1000, polishMs: 70 };

/** Where the bifurcation step runs. Only the CPU backend exists; a GPU one can implement the same signature. */
export interface SbBackend { name: string; solve(L: Lane, trips: Trip[], q: Qubo, p: SbParams): Solution }
export const cpuBackend: SbBackend = { name: "cpu", solve: solveSB };

/** SB proposes. Small batches are then certified by exact search; larger ones are refined by annealing. */
export function dispatch(L: Lane, trips: Trip[], q: Qubo, cfg: SolverConfig = DEFAULT_CONFIG, backend: SbBackend = cpuBackend): Solution & { proposalMs: number; proposalGain: number } {
  const t = now(), small = L.orders.length <= cfg.exactMaxOrders;
  const a = backend.solve(L, trips, q, small ? cfg.sb : { ...cfg.sb, steps: Math.min(cfg.sb.steps, 100) });
  const b = small ? solveExact(L, trips, q, cfg.exactLimitMs, a) : solveSA(L, trips, q, cfg.polishMs, { start: a.plans, t0: 0.15 });
  return { ...b, ms: now() - t, rawFeasible: a.rawFeasible, proposalMs: a.ms, proposalGain: a.gain };
}

export type Strategy = "greedy" | "exact" | "kiranaq";
export interface StrategyMetrics {
  strategy: Strategy;
  trips: number; delivered: number; late: number; deferred: number;
  avgDeliveryMin: number | null; routeCost: number; objective: number; runtimeMs: number; gapPct: number | null; proven: boolean;
}

function metrics(strategy: Strategy, L: Lane, P: Params, trips: Trip[], s: Solution, best: number): StrategyMetrics {
  const chosen = s.plans.map((i) => trips[i]!);
  const etas = chosen.flatMap((t) => t.dropSeq.map((o, k) => L.orders[o]!.waited + t.eta[k]!));
  return {
    strategy, trips: chosen.length, delivered: etas.length, late: etas.filter((e) => e > P.promise + 1e-9).length, deferred: L.orders.length - etas.length,
    avgDeliveryMin: etas.length ? etas.reduce((a, b) => a + b, 0) / etas.length : null,
    routeCost: chosen.reduce((c, t) => c + t.cost, 0), objective: s.gain, runtimeMs: s.ms,
    gapPct: best > 0 ? Math.max(0, (100 * (best - s.gain)) / best) : null, proven: s.proven,
  };
}

export interface DispatchResult {
  trips: Trip[]; chosen: number[]; qubo: { variables: number; stockConflicts: number; cliques: number };
  strategies: StrategyMetrics[]; tripGenMs: number; solveMs: number; proven: boolean; backend: string;
  /** Size of the solver's main working arrays, computed from their lengths. */
  memoryBytes: number;
}

/** The whole of PLAN: list trips, build the QUBO, solve, compare with the baselines and check feasibility. */
export function planDispatch(L: Lane, cfg: SolverConfig = DEFAULT_CONFIG, opts: { compare?: boolean; backend?: SbBackend } = {}): DispatchResult {
  const t = now(), trips = makeTrips(L, cfg.params), qubo = makeQubo(L, cfg.params, trips), tripGenMs = now() - t;
  const backend = opts.backend ?? cpuBackend;
  const kq = dispatch(L, trips, qubo, cfg, backend);
  const bad = violations(L, trips, kq.plans);
  if (bad.length) throw new Error(`dispatch failed its feasibility check: ${bad.join("; ")}`);
  const strategies: StrategyMetrics[] = [];
  if (opts.compare !== false) {
    const greedy = solveGreedy(L, trips, qubo), exact = solveExact(L, trips, qubo, 1000);
    const best = Math.max(kq.gain, greedy.gain, exact.gain);
    strategies.push(metrics("greedy", L, cfg.params, trips, greedy, best), metrics("exact", L, cfg.params, trips, exact, best), metrics("kiranaq", L, cfg.params, trips, kq, best));
  }
  const R = cfg.sb.replicas, small = L.orders.length <= cfg.exactMaxOrders;
  return {
    trips, chosen: kq.plans, qubo: { variables: qubo.n, stockConflicts: qubo.stockPairs.length, cliques: qubo.nc },
    strategies, tripGenMs, solveMs: kq.ms, proven: kq.proven, backend: backend.name,
    memoryBytes: 4 * R * (3 * qubo.n + qubo.nc) + (small ? 4 * (1 << L.orders.length) * (L.riders.length + 1) : 0),
  };
}
