import type { Data } from "./types";
export interface Owed { shopId: string; shop: string; /** Positive: this shop owes the neighbour. */ paise: number; waiting: number }
/** What stands between this shop and each neighbour, from the entries on this phone and from what the lane did without internet. */
export function owed(d: Pick<Data, "ledger" | "laneDues">, shopId: string | null): Owed[] {
  const net = new Map<string, Owed>(), add = (id: string, shop: string, paise: number, open: boolean) => { const x = net.get(id) ?? { shopId: id, shop, paise: 0, waiting: 0 }; x.paise += paise; if (open) x.waiting++; net.set(id, x); };
  for (const e of d.ledger) if (e.status === "pending" || e.status === "confirmed") { if (e.fromShopId === shopId) add(e.toShopId, e.toShop, e.amountPaise, e.status === "pending"); else if (e.toShopId === shopId) add(e.fromShopId, e.fromShop, -e.amountPaise, e.status === "pending"); }
  for (const x of d.laneDues) add(x.shopId, x.shop, x.paise, true);
  return [...net.values()].sort((a, b) => Math.abs(b.paise) - Math.abs(a.paise));
}
