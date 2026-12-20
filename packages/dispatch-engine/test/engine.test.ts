import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG, DEFAULT_PARAMS, dispatch, exportQubo, Feasibility, gainOf, makeQubo, makeTrips, planDispatch, popc, quboEnergy, randomLane, solveExact, solveGreedy, solveSA, solveSB, violations, type Lane,
} from "../src";

/** The 7:42 PM scene from solver/bench.cpp. */
function demoLane(): Lane {
  const [MILK, BUTTER, EGGS, BREAD, MAGGI, SURF, PARLE, COKE, TOMATO] = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
  const stock = Array.from({ length: 4 }, () => new Array<number>(9).fill(0));
  Object.assign(stock[0]!, { [MAGGI]: 12, [SURF]: 4, [PARLE]: 30, [COKE]: 6 });
  Object.assign(stock[1]!, { [MILK]: 8, [BUTTER]: 3, [EGGS]: 24, [BREAD]: 4 });
  stock[2]![TOMATO] = 20; stock[3]![BREAD] = 6; stock[3]![EGGS] = 24;
  return {
    shops: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 60, y: 0 }, { x: 150, y: 0 }], stock,
    riders: [{ at: { x: 0, y: 0 }, ready: 0 }, { at: { x: 120, y: 0 }, ready: 2 }],
    orders: [
      { at: { x: 200, y: 250 }, items: [[MILK, 2], [MAGGI, 1], [TOMATO, 1]], waited: 0, priority: 1 },
      { at: { x: 120, y: -280 }, items: [[BREAD, 1], [EGGS, 12], [BUTTER, 1]], waited: 0, priority: 1 },
      { at: { x: 350, y: 100 }, items: [[SURF, 1], [PARLE, 2], [COKE, 1]], waited: 0, priority: 1 },
    ],
  };
}

describe("parity with the C++ reference engine", () => {
  const ref = JSON.parse(readFileSync(new URL("../../../solver/demo_qubo.json", import.meta.url), "utf8")) as { n: number; plans: { rider: string; orders: string; minutes_cost: number; chosen: boolean }[]; linear: number[]; quadratic: [number, number, number][] };
  const L = demoLane(), trips = makeTrips(L, DEFAULT_PARAMS), q = makeQubo(L, DEFAULT_PARAMS, trips);
  const name = (m: number) => ["A", "B", "C"].filter((_, o) => (m >> o) & 1).join("");
  const map = ref.plans.map((p) => trips.findIndex((t) => ["Imran", "Suresh"][t.rider] === p.rider && name(t.orders) === p.orders));
  it("lists the same 14 trips at the same cost", () => {
    expect(trips).toHaveLength(ref.n);
    expect(new Set(map).size).toBe(ref.n);
    ref.plans.forEach((p, i) => expect(trips[map[i]!]!.cost).toBeCloseTo(p.minutes_cost, 2));
  });
  it("builds the same QUBO", () => {
    const x = exportQubo(q), got = new Map(x.quadratic.map(([i, j, w]) => [`${Math.min(i, j)},${Math.max(i, j)}`, w]));
    ref.linear.forEach((w, i) => expect(x.linear[map[i]!]).toBeCloseTo(w, 3));
    expect(x.quadratic).toHaveLength(ref.quadratic.length);
    for (const [i, j, w] of ref.quadratic) { const a = map[i]!, b = map[j]!; expect(got.get(`${Math.min(a, b)},${Math.max(a, b)}`)).toBeCloseTo(w, 2); }
  });
  it("picks the same dispatch with the same ETAs", () => {
    const r = planDispatch(L), chosen = r.chosen.map((i) => r.trips[i]!).sort((a, b) => a.rider - b.rider);
    expect(chosen.map((t) => [t.rider, name(t.orders)])).toEqual([[0, "AC"], [1, "B"]]);
    expect(chosen[0]!.eta.map((e) => +e.toFixed(1))).toEqual([4.8, 7]);
    expect(chosen[0]!.shopSeq).toEqual([0, 2, 1]);
    expect(chosen[1]!.eta[0]).toBeCloseTo(4.1, 1);
    expect(r.proven).toBe(true);
  });
});

it("counts bits across all 30 positions", () => { for (const m of [0, 1, 0x3fffffff, 0x20000001, 0x15555555]) expect(popc(m)).toBe(m.toString(2).replace(/0/g, "").length); });

describe("QUBO and exact search against brute force", () => {
  it("agree on small lanes, with and without scarce stock", () => {
    let n = 0;
    for (let s = 0; s < 60; s++) {
      const L = randomLane(90_000 + s, 3, 2, 4, { scarce: s % 2 === 0 }), P = { ...DEFAULT_PARAMS, maxBundle: 2 }, trips = makeTrips(L, P);
      if (!trips.length || trips.length > 14) continue;
      const q = makeQubo(L, P, trips), e = solveExact(L, trips, q);
      let best = 0, lowest = 0;
      for (let m = 0; m < 1 << q.n; m++) {
        const v: number[] = [], f = new Feasibility(L, trips); let ok = true;
        for (let i = 0; i < q.n; i++) if ((m >> i) & 1) { v.push(i); if (ok && f.ok(i)) f.add(i); else ok = false; }
        if (ok) best = Math.max(best, gainOf(q, v));
        lowest = Math.min(lowest, quboEnergy(q, 1.05, v));
      }
      n++;
      expect(e.proven).toBe(true);
      expect(e.gain).toBeCloseTo(best, 1);
      expect(-lowest * q.scale).toBeCloseTo(best, 1);
    }
    expect(n).toBeGreaterThan(40);
  });
});

describe("solvers", () => {
  it.each([[15, 5, 6, false], [30, 8, 6, false], [15, 5, 6, true], [30, 8, 4, true]])("%i orders, %i riders, %i shops, scarce=%s: every plan is valid and the engine is never worse than greedy", (o, r, s, scarce) => {
    for (let seed = 1; seed <= 4; seed++) {
      const L = randomLane(seed * 77, o, r, s, { scarce }), trips = makeTrips(L, DEFAULT_PARAMS), q = makeQubo(L, DEFAULT_PARAMS, trips);
      const all = [solveGreedy(L, trips, q), solveSB(L, trips, q), solveSA(L, trips, q, 40), solveExact(L, trips, q, 200), dispatch(L, trips, q)];
      for (const x of all) expect(violations(L, trips, x.plans)).toEqual([]);
      expect(all[4]!.gain).toBeGreaterThanOrEqual(all[0]!.gain - 0.01);
      if (all[3]!.proven) for (const x of all) expect(x.gain).toBeLessThanOrEqual(all[3]!.gain + 0.01);
    }
  });
  it("Simulated Bifurcation is deterministic for a seed", () => {
    const L = randomLane(5, 12, 4, 5), t = makeTrips(L, DEFAULT_PARAMS), q = makeQubo(L, DEFAULT_PARAMS, t);
    expect(solveSB(L, t, q).plans).toEqual(solveSB(L, t, q).plans);
  });
  it("never sells the last unit twice", () => {
    const L: Lane = { shops: [{ x: 0, y: 0 }], stock: [[1]], riders: [{ at: { x: 0, y: 0 }, ready: 0 }, { at: { x: 0, y: 0 }, ready: 0 }], orders: [100, 200].map((x) => ({ at: { x, y: 0 }, items: [[0, 1]] as [number, number][], waited: 0, priority: 1 })) };
    const r = planDispatch(L);
    expect(r.chosen).toHaveLength(1);
    expect(r.qubo.stockConflicts).toBeGreaterThan(0);
  });
  it("priority makes lateness dearer without bending hard rules", () => {
    const mk = (p: number): Lane => ({ shops: [{ x: 0, y: 0 }], stock: [[9]], riders: [{ at: { x: 0, y: 0 }, ready: 0 }], orders: [{ at: { x: 1400, y: 0 }, items: [[0, 1]], waited: 0, priority: 1 }, { at: { x: -1400, y: 0 }, items: [[0, 1]], waited: 0, priority: p }] });
    const r = planDispatch(mk(3), { ...DEFAULT_CONFIG, params: { ...DEFAULT_PARAMS, defer: 200 } });
    expect(r.trips[r.chosen[0]!]!.dropSeq[0]).toBe(1);
  });
  it("handles empty input", () => { expect(planDispatch({ shops: [{ x: 0, y: 0 }], stock: [[]], riders: [], orders: [] }).chosen).toEqual([]); });
});
