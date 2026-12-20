import { dist, popc, MAX_ORDERS, MAX_RIDERS, type Lane, type Params, type Trip, type Use } from "./types";

const PERMS: number[][][] = [[[]]];
for (let n = 1; n <= 4; n++) PERMS[n] = PERMS[n - 1]!.flatMap((p) => Array.from({ length: n }, (_, i) => [...p.slice(0, i), n - 1, ...p.slice(i)]));

/** Cheapest visiting order for one rider. Every pickup comes before the first drop. */
function bestRoute(L: Lane, P: Params, r: number, ord: number[], shops: number[], uses: Use[], mask: number): Trip {
  const rider = L.riders[r]!;
  let best: Trip | null = null;
  for (const sp of PERMS[shops.length]!) {
    let t0 = rider.ready, p = rider.at;
    const shopEta: number[] = [];
    for (const i of sp) { const s = L.shops[shops[i]!]!; t0 += dist(p, s) / P.speed; shopEta.push(t0); t0 += P.pickup; p = s; }
    for (const dp of PERMS[ord.length]!) {
      let t = t0, c = 0, q = p;
      const eta: number[] = [];
      for (const i of dp) {
        const o = L.orders[ord[i]!]!;
        t += dist(q, o.at) / P.speed; q = o.at; eta.push(t);
        const over = o.waited + t - P.promise;
        if (over > 1e-9) c += o.priority * (P.broken + P.late * over);
        t += P.drop;
      }
      c += P.tripCost + (t - rider.ready);
      if (!best || c < best.cost - 1e-9)
        best = { rider: r, orders: mask, cost: c, end: t + dist(q, L.shops[0]!) / P.speed, shopSeq: sp.map((i) => shops[i]!), dropSeq: dp.map((i) => ord[i]!), eta, shopEta, uses };
    }
  }
  return best!;
}

/** Smallest sets of shops that can supply a basket. Within a set, the best-stocked shop supplies each line. */
function covers(L: Lane, bundle: number[], masksBySize: number[]): { shops: number[]; uses: Use[] }[] {
  const need = new Map<number, number>();
  for (const o of bundle) for (const [sku, q] of L.orders[o]!.items) need.set(sku, (need.get(sku) ?? 0) + q);
  const out: { shops: number[]; uses: Use[] }[] = [];
  let minStops = 99;
  for (const m of masksBySize) {
    const k = popc(m);
    if (k > minStops) break;
    const uses: Use[] = [];
    let used = 0, ok = true;
    for (const [sku, qty] of need) {
      let pick = -1;
      for (let s = 0; s < L.shops.length; s++)
        if ((m >> s) & 1 && L.stock[s]![sku]! >= qty && (pick < 0 || L.stock[s]![sku]! > L.stock[pick]![sku]!)) pick = s;
      if (pick < 0) { ok = false; break; }
      uses.push({ shop: pick, sku, qty }); used |= 1 << pick;
    }
    if (!ok || used !== m) continue;
    minStops = k;
    out.push({ shops: L.shops.map((_, s) => s).filter((s) => (m >> s) & 1), uses });
  }
  return out;
}

/** Step 1: every worthwhile trip, for each rider and each group of up to `maxBundle` orders, pruned to the best per rider. */
export function makeTrips(L: Lane, P: Params): Trip[] {
  const nO = L.orders.length, nS = L.shops.length;
  if (nO > MAX_ORDERS || L.riders.length > MAX_RIDERS) throw new RangeError(`dispatch batch too large: ${nO} orders, ${L.riders.length} riders`);
  if (nS > 16) throw new RangeError("dispatch supports at most 16 shops per lane");
  const masks = Array.from({ length: (1 << nS) - 1 }, (_, i) => i + 1).filter((m) => popc(m) <= 4).sort((a, b) => popc(a) - popc(b) || a - b);

  // Which shops can supply a bundle does not depend on the rider, so work it out once.
  const bundles: { ord: number[]; mask: number; cov: ReturnType<typeof covers> }[] = [];
  const add = (ord: number[]) => {
    const cov = covers(L, ord, masks);
    if (cov.length) bundles.push({ ord, mask: ord.reduce((m, o) => m | (1 << o), 0), cov });
  };
  for (let a = 0; a < nO; a++) {
    add([a]);
    for (let b = a + 1; b < nO && P.maxBundle >= 2; b++) {
      add([a, b]);
      for (let c = b + 1; c < nO && P.maxBundle >= 3; c++) add([a, b, c]);
    }
  }
  const all: Trip[] = [];
  for (let r = 0; r < L.riders.length; r++) {
    const mine: Trip[] = [];
    for (const b of bundles) {
      let best: Trip | null = null;
      for (const c of b.cov) { const t = bestRoute(L, P, r, b.ord, c.shops, c.uses, b.mask); if (!best || t.cost < best.cost) best = t; }
      mine.push(best!);
    }
    const value = (t: Trip) => P.defer * popc(t.orders) - t.cost;
    mine.sort((a, b) => value(b) - value(a));
    let kept = 0; // single-order trips always stay, as a fallback
    for (const t of mine) if (kept < P.perRider || popc(t.orders) === 1) { all.push(t); kept++; }
  }
  return all;
}
