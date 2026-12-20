import { now, rng, type Lane, type Solution, type Trip } from "./types";
import { Feasibility, type Qubo } from "./qubo";

export const gainOf = (q: Qubo, v: number[]) => v.reduce((g, i) => g + q.gain[i]!, 0) * q.scale;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Walk the trips in a given order and keep whatever still fits. */
function fill(L: Lane, trips: Trip[], order: ArrayLike<number>): number[] {
  const f = new Feasibility(L, trips), out: number[] = [];
  for (let k = 0; k < order.length; k++) if (f.ok(order[k]!)) { f.add(order[k]!); out.push(order[k]!); }
  return out;
}

/** Baseline: best trip first. */
export function solveGreedy(L: Lane, trips: Trip[], q: Qubo): Solution {
  const t = now();
  const plans = fill(L, trips, range(q.n).sort((a, b) => q.gain[b]! - q.gain[a]!)).filter((i) => q.gain[i]! > 0);
  return { plans, gain: gainOf(q, plans), ms: now() - t, proven: false };
}

export interface SbParams { steps: number; dt: number; Alo: number; Ahi: number; clo: number; chi: number; seed: number; replicas: number }
export const DEFAULT_SB: SbParams = { steps: 300, dt: 0.24, Alo: 0.57, Ahi: 0.67, clo: 0.3, chi: 0.49, seed: 7, replicas: 64 };

/**
 * Step 3: ballistic Simulated Bifurcation (Goto et al., Science Advances 7, eabe7953, 2021). A classical algorithm
 * derived from the equations of a quantum bifurcation machine. No qubits are involved.
 * Each trip is a particle (x, y) in `replicas` independent copies. As the pump ramps from 0 to 1, every particle is
 * driven to a wall: +1 takes the trip, -1 leaves it. Each copy has its own penalty and coupling strength.
 */
export function solveSB(L: Lane, trips: Trip[], q: Qubo, S: SbParams = DEFAULT_SB): Solution {
  const t = now(), n = q.n, R = S.replicas, rand = rng(S.seed);
  if (!n) return { plans: [], gain: 0, ms: 0, proven: false, rawFeasible: 1 };
  const X = new Float32Array(n * R), Y = new Float32Array(n * R), F = new Float32Array(n * R), C = new Float32Array(q.nc * R);
  for (let i = 0; i < n * R; i++) X[i] = rand() * 0.2 - 0.1;
  for (let i = 0; i < n * R; i++) Y[i] = rand() * 0.2 - 0.1;
  const A = new Float32Array(R), c0 = new Float32Array(R);
  for (let r = 0; r < R; r++) { A[r] = S.Alo + rand() * (S.Ahi - S.Alo); c0[r] = S.clo + rand() * (S.chi - S.clo); }
  const { cl, stockPairs, gain } = q, dt = S.dt;
  for (let k = 0; k < S.steps; k++) {
    const decay = 1 - (k + 1) / S.steps;
    C.fill(0); // sum each clique once per step instead of multiplying by a dense n x n matrix
    for (let i = 0; i < n; i++) {
      const xi = i * R;
      for (const c of cl[i]!) { const cb = c * R; for (let r = 0; r < R; r++) C[cb + r]! += 0.5 * (1 + X[xi + r]!); }
    }
    for (let i = 0; i < n; i++) {
      const b = i * R, g = gain[i]!, cs = cl[i]!, m = cs.length * 0.5;
      for (let r = 0; r < R; r++) F[b + r] = -m * (1 + X[b + r]!);
      for (const c of cs) { const cb = c * R; for (let r = 0; r < R; r++) F[b + r]! += C[cb + r]!; }
      for (let r = 0; r < R; r++) F[b + r] = 0.5 * (g - A[r]! * F[b + r]!);
    }
    for (const [p, s] of stockPairs) {
      const a = p * R, b = s * R;
      for (let r = 0; r < R; r++) { F[a + r]! -= 0.25 * A[r]! * (1 + X[b + r]!); F[b + r]! -= 0.25 * A[r]! * (1 + X[a + r]!); }
    }
    for (let i = 0; i < n; i++) {
      const b = i * R;
      for (let r = 0; r < R; r++) {
        const j = b + r, y = Y[j]! + dt * (-decay * X[j]! + c0[r]! * F[j]!), x = X[j]! + dt * y;
        if (x > 1) { X[j] = 1; Y[j] = 0; } else if (x < -1) { X[j] = -1; Y[j] = 0; } else { X[j] = x; Y[j] = y; }
      }
    }
  }
  let best: number[] = [], bestGain = -Infinity, feasible = 0;
  for (let r = 0; r < R; r++) { // read out each copy, pass it through the gate and keep the best
    const f = new Feasibility(L, trips);
    let ok = true;
    for (let i = 0; i < n && ok; i++) if (X[i * R + r]! > 0) { if (f.ok(i)) f.add(i); else ok = false; }
    if (ok) feasible++;
    const idx = range(n).sort((a, b) => X[b * R + r]! - X[a * R + r]! || gain[b]! - gain[a]!);
    const v = fill(L, trips, idx).filter((i) => gain[i]! > 0), g = gainOf(q, v);
    if (g > bestGain) { bestGain = g; best = v; }
  }
  return { plans: best, gain: bestGain, ms: now() - t, proven: false, rawFeasible: feasible / R };
}

/** Simulated annealing over valid dispatches: insert a trip and evict whatever it clashes with. */
export function solveSA(L: Lane, trips: Trip[], q: Qubo, budgetMs: number, opts: { seed?: number; start?: number[]; t0?: number } = {}): Solution {
  const t = now(), rand = rng(opts.seed ?? 7), t0 = opts.t0 ?? 0.3, f = new Feasibility(L, trips);
  let cur = [...(opts.start ?? [])], g = 0, temp = t0;
  if (!q.n) return { plans: [], gain: 0, ms: 0, proven: false };
  for (const i of cur) { f.add(i); g += q.gain[i]!; }
  let best = [...cur], bestG = g;
  for (let it = 0; ; it++) {
    if ((it & 255) === 0) { const u = (now() - t) / budgetMs; if (u >= 1) break; temp = t0 * Math.pow(0.003 / t0, u); }
    const i = (rand() * q.n) | 0;
    if (cur.includes(i)) continue;
    const p = trips[i]!, out: number[] = [];
    let lose = 0;
    for (const j of cur) {
      const o = trips[j]!;
      let clash = (p.orders & o.orders) !== 0 || p.rider === o.rider;
      if (!clash) for (const a of p.uses) for (const c of o.uses) if (a.shop === c.shop && a.sku === c.sku && a.qty > f.left[a.shop]![a.sku]!) clash = true;
      if (clash) { out.push(j); lose += q.gain[j]!; }
    }
    const d = q.gain[i]! - lose;
    if (d < 0 && rand() > Math.exp(d / temp)) continue;
    for (const j of out) f.del(j);
    if (!f.ok(i)) { for (const j of out) f.add(j); continue; }
    if (out.length) cur = cur.filter((j) => !out.includes(j));
    f.add(i); cur.push(i); g += d;
    if (g > bestG + 1e-7) { bestG = g; best = [...cur]; }
  }
  return { plans: best, gain: gainOf(q, best), ms: now() - t, proven: false };
}

/** Exact branch and bound, rider by rider. Up to 16 orders the bound is a table over order subsets. */
export function solveExact(L: Lane, trips: Trip[], q: Qubo, limitMs = 2000, start?: Solution): Solution {
  const t = now(), nR = L.riders.length, nO = L.orders.length, size = nO <= 16 ? 1 << nO : 0;
  const by: number[][] = Array.from({ length: nR }, () => []);
  for (let i = 0; i < q.n; i++) if (q.gain[i]! > 0) by[trips[i]!.rider]!.push(i);
  for (const v of by) v.sort((a, b) => q.gain[b]! - q.gain[a]!);
  const D: Float32Array[] = [];
  if (size) {
    D[nR] = new Float32Array(size);
    for (let r = nR - 1; r >= 0; r--) {
      const next = D[r + 1]!, row = new Float32Array(size), ms = Int32Array.from(by[r]!, (i) => trips[i]!.orders), gs = Float32Array.from(by[r]!, (i) => q.gain[i]!);
      for (let m = 0; m < size; m++) {
        let b = next[m]!;
        for (let k = 0; k < ms.length; k++) if (!(ms[k]! & m)) { const v = gs[k]! + next[m | ms[k]!]!; if (v > b) b = v; }
        row[m] = b;
      }
      D[r] = row;
    }
  }
  const init = start ?? solveGreedy(L, trips, q);
  let best = init.plans, bg = best.reduce((s, i) => s + q.gain[i]!, 0), nodes = 0, out = false;
  const f = new Feasibility(L, trips), cur: number[] = [];
  const bound = (r: number) => {
    if (size) return D[r]![f.ord]!;
    let b = 0;
    for (let k = r; k < nR; k++) for (const i of by[k]!) if (f.ok(i)) { b += q.gain[i]!; break; }
    return b;
  };
  const rec = (r: number, g: number): void => {
    if (out) return;
    if ((++nodes & 1023) === 0 && now() - t > limitMs) { out = true; return; }
    if (g > bg + 1e-6) { bg = g; best = [...cur]; }
    if (r === nR || g + bound(r) <= bg + 1e-6) return;
    for (const i of by[r]!) if (f.ok(i)) { f.add(i); cur.push(i); rec(r + 1, g + q.gain[i]!); cur.pop(); f.del(i); }
    rec(r + 1, g);
  };
  rec(0, 0);
  return { plans: best, gain: gainOf(q, best), ms: now() - t, proven: !out };
}
