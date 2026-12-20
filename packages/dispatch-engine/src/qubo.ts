import { popc, type Lane, type Params, type Trip } from "./types";

/**
 * Step 2. Minimise
 *   E(z) = - Σ gain(p) z(p)  +  A Σ z(p)z(q) over pairs sharing an order
 *                            +  A Σ z(p)z(q) over pairs sharing a rider
 *                            +  A Σ z(p)z(q) over pairs that want the same scarce stock
 * gain(p) = (cost of leaving its orders waiting) - (cost of the trip), scaled so the largest is 1.
 * Orders and riders form cliques, stored once each rather than as a dense matrix.
 */
export interface Qubo { n: number; scale: number; gain: Float32Array; nc: number; cl: number[][]; stockPairs: [number, number][] }

export function makeQubo(L: Lane, P: Params, trips: Trip[]): Qubo {
  const n = trips.length, nO = L.orders.length;
  const raw = trips.map((t) => P.defer * popc(t.orders) - t.cost);
  const scale = Math.max(1, ...raw);
  const cl = trips.map((t) => { const c: number[] = []; for (let o = 0; o < nO; o++) if ((t.orders >> o) & 1) c.push(o); c.push(nO + t.rider); return c; });
  const byUse = new Map<string, { i: number; qty: number }[]>();
  trips.forEach((t, i) => t.uses.forEach((u) => { const k = `${u.shop}:${u.sku}`; const l = byUse.get(k); if (l) l.push({ i, qty: u.qty }); else byUse.set(k, [{ i, qty: u.qty }]); }));
  const seen = new Set<number>(), stockPairs: [number, number][] = [];
  for (const [k, list] of byUse) {
    const [s, sku] = k.split(":").map(Number) as [number, number];
    const have = L.stock[s]![sku]!;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const x = list[a]!, y = list[b]!;
      if (x.qty + y.qty <= have) continue;
      const p = trips[x.i]!, q = trips[y.i]!;
      if (p.orders & q.orders || p.rider === q.rider) continue;
      const key = x.i * n + y.i;
      if (!seen.has(key)) { seen.add(key); stockPairs.push([x.i, y.i]); }
    }
  }
  return { n, scale, gain: Float32Array.from(raw, (g) => g / scale), nc: nO + L.riders.length, cl, stockPairs };
}

export function quboEnergy(q: Qubo, A: number, chosen: number[]): number {
  const cnt = new Array<number>(q.nc).fill(0), on = new Set(chosen);
  let e = 0;
  for (const p of chosen) { e -= q.gain[p]!; for (const c of q.cl[p]!) e += A * cnt[c]!++; }
  for (const [a, b] of q.stockPairs) if (on.has(a) && on.has(b)) e += A;
  return e;
}

/** Standard sparse form, accepted by any QUBO solver. */
export function exportQubo(q: Qubo, A = 1.05) {
  const quadratic: [number, number, number][] = [];
  for (let i = 0; i < q.n; i++) for (let j = i + 1; j < q.n; j++) {
    const w = quboEnergy(q, A, [i, j]) + q.gain[i]! + q.gain[j]!;
    if (w > 1e-6) quadratic.push([i, j, w]);
  }
  return { n: q.n, linear: Array.from(q.gain, (g) => -g), quadratic };
}

/** The final gate. It only knows hard rules: one rider per trip, one delivery per order, no stock used twice. */
export class Feasibility {
  ord = 0; rid = 0; left: number[][];
  private trips: Trip[];
  constructor(lane: Lane, trips: Trip[]) { this.trips = trips; this.left = lane.stock.map((r) => r.slice()); }
  ok(i: number): boolean {
    const t = this.trips[i]!;
    if (t.orders & this.ord || (this.rid >> t.rider) & 1) return false;
    for (const u of t.uses) if (this.left[u.shop]![u.sku]! < u.qty) return false;
    return true;
  }
  add(i: number) { const t = this.trips[i]!; this.ord |= t.orders; this.rid |= 1 << t.rider; for (const u of t.uses) this.left[u.shop]![u.sku]! -= u.qty; }
  del(i: number) { const t = this.trips[i]!; this.ord &= ~t.orders; this.rid &= ~(1 << t.rider); for (const u of t.uses) this.left[u.shop]![u.sku]! += u.qty; }
}

/** Independent re-check of a finished plan, written without reusing the solver's own bookkeeping. */
export function violations(L: Lane, trips: Trip[], chosen: number[]): string[] {
  const out: string[] = [], riders = new Set<number>(), left = L.stock.map((r) => r.slice());
  let orders = 0;
  for (const i of chosen) {
    const t = trips[i];
    if (!t) { out.push(`unknown trip ${i}`); continue; }
    if (riders.has(t.rider)) out.push(`rider ${t.rider} is booked twice`);
    riders.add(t.rider);
    if (t.orders & orders) out.push("an order is delivered twice");
    orders |= t.orders;
    const need = new Map<number, number>();
    t.dropSeq.forEach((o) => L.orders[o]!.items.forEach(([k, q]) => need.set(k, (need.get(k) ?? 0) + q)));
    for (const u of t.uses) {
      left[u.shop]![u.sku]! -= u.qty;
      need.set(u.sku, (need.get(u.sku) ?? 0) - u.qty);
      if (left[u.shop]![u.sku]! < 0) out.push(`shop ${u.shop} is over-promised on sku ${u.sku}`);
      if (!t.shopSeq.includes(u.shop)) out.push(`the trip skips shop ${u.shop}`);
    }
    for (const [k, v] of need) if (v !== 0) out.push(`sku ${k} is not fully supplied`);
    if (t.dropSeq.reduce((m, o) => m | (1 << o), 0) !== t.orders) out.push("the drops do not match the orders");
  }
  return out;
}
