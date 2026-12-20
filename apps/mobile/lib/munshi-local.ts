import { askMunshi, BalanceOut, Catalogue, ExplainOut, InventoryOut, parseOrder, StatusOut, type MunshiReply, type ToolExecutor } from "@kiranaq/ai-core";
import type { LaneNode, LaneTrip } from "@kiranaq/sync-engine";
import { AppError, formatQty, OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { localInference } from "./inference";
import { owed } from "./owed";
import type { Data, Item, StoreItem } from "./types";

export const storeCatalogue = (d: { catalogue: StoreItem[] }) => new Catalogue(d.catalogue.map((p) => ({ productId: p.id, sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, aliases: p.aliases })));
export const shelfCatalogue = (items: Item[]) => new Catalogue(items.filter((i) => i.active).map((i) => ({ productId: i.product.id, sku: i.product.sku, name: i.product.name, brand: i.product.brand, size: i.product.size, unit: i.product.unit, aliases: i.aliases })));

/** The same tools as the server's, answered from what is on this phone. Nothing here can change anything. */
export function localTools(d: Data, node: LaneNode | null, shopId: string | null): ToolExecutor {
  const left = (at: string) => (new Date(at).getTime() - Date.now()) / 60_000, shop = d.me.shops.find((s) => s.id === shopId)?.name ?? null;
  const live = d.ledger.filter((e) => e.status === "pending" || e.status === "confirmed");
  return async (tool, raw) => {
    const i = raw as Record<string, string | undefined>, code = i.orderCode?.toUpperCase();
    switch (tool) {
      case "parse_order": return parseOrder(i.text!, storeCatalogue(d));
      case "get_order_status": return StatusOut.parse({ orders: d.orders.filter((o) => (code ? o.code === code : OPEN_ORDER_STATUSES.includes(o.status))).map((o) => ({ code: o.code, customer: o.customerName ?? "you", status: o.status, etaMin: o.etaAt ? left(o.etaAt) : null, promiseLeftMin: left(o.placedAt) + o.promiseMin, atRisk: o.atRisk, rider: o.riderName })) });
      case "get_inventory_summary": return InventoryOut.parse({ shop, products: d.inventory.length, low: d.inventory.filter((x) => x.active && x.low).map((x) => ({ name: x.product.name, left: formatQty(Math.max(0, x.onHandMilli - x.heldMilli), x.product.unit) })) });
      case "ledger_entry": return { entries: live.filter((e) => e.orderCode === code).map((e) => ({ from: e.fromShop, to: e.toShop, item: e.item, paise: e.amountPaise, status: e.status })) };
      case "get_shop_balance": {
        const all = owed(d, shopId).map(({ shop: s, paise }) => ({ shop: s, paise })); return BalanceOut.parse({ shop, owes: all.filter((x) => x.paise > 0), owed: all.filter((x) => x.paise < 0).map((x) => ({ ...x, paise: -x.paise })), netPaise: -all.reduce((t, x) => t + x.paise, 0) });
      }
      case "explain": return ExplainOut.parse(node ? explain(node, code, i.riderName) : { found: false, trips: [], tripsSaved: 0, proven: false, strategy: null });
      default: throw new AppError("bad_request", "That needs the internet.");
    }
  };
}
/** Why a rider was sent, from the plan the shops' phones made and recorded. */
function explain(n: LaneNode, code?: string, rider?: string): ExplainOut {
  const order = (id: string) => n.state.orders.get(id)!, all = [...n.state.trips.values()].filter((t) => t.status !== "void"), shopsOf = (t: LaneTrip) => t.stops.flatMap((s) => (s.shopId ? [n.shopName(s.shopId)] : []));
  const ts = all.filter((t) => (!code || t.orderIds.some((id) => order(id).code === code)) && (!rider || n.riderName(t.riderId)?.toLowerCase().includes(rider.toLowerCase()))).slice(-3).reverse();
  return {
    found: ts.length > 0, tripsSaved: ts.reduce((k, t) => k + t.orderIds.length - 1, 0), proven: false, strategy: null,
    trips: ts.map((t) => ({
      rider: n.riderName(t.riderId) ?? "The rider", status: t.status, costMin: t.costMin, bestAlternative: null, orders: t.orderIds.map((id) => ({ code: order(id).code, customer: n.door(id)?.name ?? "a customer", etaMin: t.stops.find((s) => s.orderId === id)!.etaMin })),
      stops: t.stops.filter((s) => s.kind === "pickup").map((s) => ({ shop: n.shopName(s.shopId!), items: t.uses.filter((u) => u.shopId === s.shopId).map((u) => order(u.orderId).items.find((x) => x.productId === u.productId)!.name) })),
      otherRiders: all.filter((x) => x.planId === t.planId && x.id !== t.id).map((x) => ({ rider: n.riderName(x.riderId) ?? "Another rider", busyWith: x.orderIds.map((id) => order(id).code), shops: shopsOf(x) })),
    })),
  };
}
export const askLocally = async (question: string, d: Data, node: LaneNode | null, shopId: string | null): Promise<MunshiReply> => askMunshi({ question, history: [], exec: localTools(d, node, shopId), provider: await localInference() });
