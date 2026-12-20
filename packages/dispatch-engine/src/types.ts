export interface Pt { x: number; y: number }
/** `ready` is minutes from now until the rider can leave `at`. */
export interface Rider { at: Pt; ready: number }
/** `items` pairs are [sku index, integer quantity]. `waited` is minutes already elapsed. `priority` (1 to 3) scales lateness cost only. */
export interface Order { at: Pt; items: [number, number][]; waited: number; priority: number }
/** stock[shop][sku]: what each shop has offered to this batch. It is never a shop's full count. */
export interface Lane { shops: Pt[]; stock: number[][]; riders: Rider[]; orders: Order[] }

export interface Params {
  speed: number; pickup: number; drop: number; promise: number;
  tripCost: number; late: number; broken: number; defer: number;
  maxBundle: number; perRider: number;
}
/** Metres per minute, then minutes. Costs are in minutes. Same defaults as solver/kiranaq_solver.hpp. */
export const DEFAULT_PARAMS: Params = {
  speed: 250, pickup: 1, drop: 1, promise: 10, tripCost: 2, late: 4, broken: 10, defer: 40, maxBundle: 3, perRider: 120,
};

export interface Use { shop: number; sku: number; qty: number }
export interface Trip {
  rider: number; orders: number; cost: number; end: number;
  shopSeq: number[]; dropSeq: number[];
  /** ETA at each drop, aligned with dropSeq, and at each shop, aligned with shopSeq. Minutes from now. */
  eta: number[]; shopEta: number[]; uses: Use[];
}
export interface Solution { plans: number[]; gain: number; ms: number; proven: boolean; rawFeasible?: number }

/** Orders and riders are bitmasks, so a batch is capped. Callers send the most urgent orders first. */
export const MAX_ORDERS = 30;
export const MAX_RIDERS = 30;

export const now = () => performance.now();
export const dist = (a: Pt, b: Pt) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export function popc(v: number): number {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
/** Seeded generator, so every run can be reproduced. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
