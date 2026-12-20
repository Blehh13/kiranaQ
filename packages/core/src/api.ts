import type { Contract, HandlerArgs, HandlerResult, Name } from "@kiranaq/api-client";
import { sql } from "@kiranaq/database";
import * as analytics from "./analytics";
import * as auth from "./auth";
import type { AuthedCtx, Ctx } from "./context";
import * as delivery from "./delivery";
import * as demo from "./demo";
import * as inventory from "./inventory";
import * as lanes from "./lanes";
import * as money from "./money";
import * as munshi from "./munshi";
import * as orders from "./orders";
import * as plan from "./plan";
import * as stock from "./stock";
import * as sync from "./sync";
import * as offline from "./offline-lane";
import * as system from "./system";

export interface Meta { userAgent: string | null }
type CtxFor<N extends Name> = Contract[N]["auth"] extends false ? Ctx : AuthedCtx;
type Handlers = { [N in Name]: (ctx: CtxFor<N>, args: HandlerArgs<Contract[N]>, meta: Meta) => Promise<HandlerResult<Contract[N]>> };

/** One handler per endpoint in the contract. The compiler rejects a missing one, or one that returns the wrong shape. */
export const handlers: Handlers = {
  health: async (ctx) => { const t0 = performance.now(); await ctx.db.execute(sql`select 1`); return { ok: true, database: ctx.env.driver, ai: ctx.env.ai ? `${ctx.env.ai.name}:${ctx.env.ai.model}` : "rules", demo: ctx.env.demo, time: ctx.now(), dbMs: performance.now() - t0 }; },
  "auth.register": (c, a, m) => auth.register(c, a, m.userAgent), "auth.login": (c, a, m) => auth.login(c, a, m.userAgent), "auth.logout": auth.logout, "auth.me": (c) => auth.meView(c, c.user.id),
  "auth.forgot": auth.forgot, "auth.reset": auth.reset, "auth.verifyEmail": auth.verifyEmail, "auth.resendVerification": auth.resendVerification, "auth.sessions": auth.sessions, "auth.revokeSession": auth.revokeSession,
  "users.update": auth.updateProfile, "users.addRole": auth.addRole, "users.list": auth.listUsers, "devices.register": auth.registerDevice, "devices.list": auth.listDevices, "devices.push": auth.savePushToken, "devices.revoke": auth.revokeDevice,
  "lanes.create": lanes.createLane, "lanes.nearby": lanes.nearbyLanes, "lanes.previewInvite": lanes.previewInvite, "lanes.get": (c, a) => lanes.laneView(c, a.params.id), "lanes.update": lanes.updateLane, "lanes.invite": lanes.invite, "lanes.join": lanes.join, "lanes.joinAsCustomer": lanes.joinAsCustomer, "lanes.removeMember": lanes.removeMember, "lanes.addShopByQr": lanes.addShopByQr,
  "shops.create": lanes.createShop, "shops.mine": lanes.myShops, "shops.verificationQueue": lanes.verificationQueue, "shops.decideVerification": lanes.decideVerification, "shops.update": lanes.updateShop, "shops.qr": lanes.shopQr, "shops.requestVerification": lanes.requestVerification,
  "shops.home": analytics.shopHome, "shops.pickLists": delivery.listPickLists, "shops.pack": delivery.pack, "shops.cannotSupply": delivery.cannotSupply, "shops.offers": stock.shopOffers,
  "products.search": inventory.searchProducts, "products.store": inventory.store, "products.barcode": inventory.byBarcode, "inventory.list": inventory.listInventory, "inventory.add": inventory.addItem, "inventory.update": inventory.updateItem, "inventory.remove": inventory.removeItem, "inventory.adjust": inventory.adjust, "inventory.movements": inventory.movements, "billing.parse": inventory.parseBill, "billing.commit": inventory.commitBill,
  "orders.parse": orders.parse, "orders.create": orders.create, "orders.list": orders.list, "orders.get": orders.get, "orders.cancel": orders.cancel, "orders.resolve": orders.resolve, "orders.priority": orders.prioritise, "orders.pay": orders.pay, "orders.reportPaid": orders.reportPaid, "orders.confirmPaid": orders.confirmPaid, "orders.dispute": delivery.dispute,
  "dispatch.benchmark": plan.benchmark, "dispatch.benchmarks": plan.benchmarks, "dispatch.plan": plan.getPlan, "dispatch.run": plan.runDispatch, "dispatch.plans": plan.listPlans, "dispatch.current": plan.currentTrips,
  "riders.register": lanes.registerRider, "riders.availability": delivery.setAvailability, "riders.location": delivery.setLocation, "riders.trips": delivery.riderTrips, "riders.stats": delivery.riderStats, "delivery.start": delivery.startTrip, "delivery.pickup": delivery.pickup, "delivery.complete": delivery.complete,
  "proofs.list": delivery.listProofs, "proofs.get": delivery.getProof, "proofs.verify": delivery.publicVerify, "proofs.addPhoto": delivery.addPhoto, "proofs.photo": delivery.photo, "proofs.resolveDispute": delivery.resolveDispute,
  "ledger.entries": (c, a) => money.entries(c, a.query.laneId, a.query), "ledger.balances": money.balances, "ledger.verify": money.verifyLedger, "ledger.sign": money.sign, "ledger.dispute": money.disputeEntry,
  "settlements.run": money.runNetting, "settlements.list": money.listSettlements, "settlements.intent": money.settlementIntent, "settlements.markPaid": money.markPaid, "settlements.confirm": money.confirmSettlement,
  "ai.chat": munshi.chat, "ai.confirm": munshi.confirm, "ai.conversations": munshi.conversations, "ai.conversation": munshi.conversation,
  "analytics.overview": analytics.overview, "analytics.series": analytics.series, "analytics.breakdown": analytics.breakdown, "analytics.lanes": analytics.compareLanes, "analytics.api": analytics.apiLatency,
  "sync.push": sync.push, "sync.pull": sync.pull, "sync.roster": offline.roster, "sync.lane": offline.importLane, "sync.conflicts": sync.conflicts, "sync.resolve": sync.resolveConflict,
  "notifications.list": system.listNotifications, "notifications.read": system.readNotifications, "plans.list": system.listPlans, "plans.subscription": system.subscription, "plans.change": system.changePlan, "plans.update": system.updatePlan,
  "demo.start": demo.startDemo, "demo.state": demo.demoState, "demo.step": demo.demoStep, "demo.persona": (c, a, m) => demo.demoPersona(c, a, m.userAgent),
};
