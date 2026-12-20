import { z } from "zod";
import { KeyBacking, OrderStatus, ProofBundle, SELF_SERVE_ROLES, Unit } from "@kiranaq/shared";
import { LaneUpload, Roster } from "@kiranaq/shared/lane";
import { ep, type Endpoint } from "./endpoint";
import * as V from "./views";

const Email = z.email().max(200).transform((s) => s.toLowerCase());
const Password = z.string().min(10, "Use at least 10 characters").max(200);
const Client = z.enum(["web", "mobile"]).default("web");
const SHOP = ["shopkeeper"] as const, RIDER = ["rider"] as const, ADMIN = ["platform_admin"] as const;
const Range = z.object({ days: z.coerce.number().int().min(1).max(365).default(7) });
const LaneRange = Range.extend({ laneId: V.Id });
const Signed = z.object({ signature: z.string().max(200), deviceId: V.Id });

/** Every request the platform accepts. The server, the web app and the mobile app all read this one table. */
export const contract = {
  health: ep({ method: "GET", path: "/health", auth: false, summary: "Service and database check", res: z.object({ ok: z.boolean(), database: z.string(), ai: z.string(), demo: z.boolean(), time: V.When, dbMs: z.number() }) }),

  "auth.register": ep({ method: "POST", path: "/auth/register", auth: false, rate: 10, summary: "Create an account", body: z.object({ email: Email, password: Password, name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).optional(), role: z.enum(SELF_SERVE_ROLES), language: z.enum(["en", "hi", "kn"]).default("en"), client: Client }), res: V.SessionView }),
  "auth.login": ep({ method: "POST", path: "/auth/login", auth: false, rate: 10, summary: "Sign in", body: z.object({ email: Email, password: z.string().min(1).max(200), client: Client }), res: V.SessionView }),
  "auth.logout": ep({ method: "POST", path: "/auth/logout", auth: true, summary: "Sign out of this device", res: V.Ok }),
  "auth.me": ep({ method: "GET", path: "/auth/me", auth: true, summary: "Who is signed in, with lanes and shops", res: V.MeView }),
  "auth.forgot": ep({ method: "POST", path: "/auth/forgot", auth: false, rate: 5, summary: "Email a password-reset link", body: z.object({ email: Email }), res: z.object({ ok: z.literal(true), devLink: z.string().nullable() }) }),
  "auth.reset": ep({ method: "POST", path: "/auth/reset", auth: false, rate: 10, summary: "Set a new password and sign out everywhere", body: z.object({ token: z.string().max(200), password: Password }), res: V.Ok }),
  "auth.verifyEmail": ep({ method: "POST", path: "/auth/verify-email", auth: false, rate: 10, summary: "Confirm an email address", body: z.object({ token: z.string().max(200) }), res: V.Ok }),
  "auth.resendVerification": ep({ method: "POST", path: "/auth/resend-verification", auth: true, rate: 3, summary: "Send the confirmation email again", res: z.object({ ok: z.literal(true), devLink: z.string().nullable() }) }),
  "auth.sessions": ep({ method: "GET", path: "/auth/sessions", auth: true, summary: "Signed-in devices", res: z.array(z.object({ id: V.Id, client: z.string(), userAgent: z.string().nullable(), lastSeenAt: V.When, current: z.boolean() })) }),
  "auth.revokeSession": ep({ method: "DELETE", path: "/auth/sessions/:id", auth: true, summary: "Sign out another device", res: V.Ok }),

  "users.update": ep({ method: "PATCH", path: "/users/me", auth: true, summary: "Update profile", body: z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).nullable(), language: z.enum(["en", "hi", "kn"]), address: z.string().trim().max(300).nullable(), lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable() }).partial(), res: V.UserView }),
  "users.addRole": ep({ method: "POST", path: "/users/me/roles", auth: true, summary: "Add a role to your own account", body: z.object({ role: z.enum(SELF_SERVE_ROLES) }), res: V.MeView }),
  "users.list": ep({ method: "GET", path: "/users", auth: ADMIN, summary: "All accounts", query: V.Page.extend({ q: z.string().max(80).optional() }), res: V.paged(V.UserView.extend({ createdAt: V.When })) }),
  "devices.register": ep({ method: "POST", path: "/users/me/devices", auth: true, summary: "Register a signing key", body: z.object({ name: z.string().min(1).max(80), platform: z.string().max(40), publicKey: z.string().max(200), keyBacking: KeyBacking.exclude(["simulated", "hardware_attested"]), attestationChain: z.array(z.string()).max(8).optional() }), res: V.DeviceView }),
  "devices.list": ep({ method: "GET", path: "/users/me/devices", auth: true, summary: "Your signing keys", res: z.array(V.DeviceView) }),
  "devices.push": ep({ method: "POST", path: "/users/me/devices/:id/push", auth: true, summary: "Save a push token", body: z.object({ token: z.string().max(300) }), res: V.Ok }),
  "devices.revoke": ep({ method: "DELETE", path: "/users/me/devices/:id", auth: true, summary: "Revoke a signing key", res: V.Ok }),

  "lanes.create": ep({ method: "POST", path: "/lanes", auth: SHOP, summary: "Start a lane with your shop as its hub", body: z.object({ name: z.string().trim().min(3).max(80), area: z.string().trim().min(2).max(80), city: z.string().trim().min(2).max(80), shopId: V.Id }), res: V.LaneView }),
  "lanes.nearby": ep({ method: "GET", path: "/lanes/nearby", auth: true, summary: "Lanes near a point", query: z.object({ lat: z.coerce.number().optional(), lng: z.coerce.number().optional() }), res: z.array(V.LaneSummary) }),
  "lanes.previewInvite": ep({ method: "GET", path: "/lanes/invites/preview", auth: true, summary: "Check an invitation before joining", query: z.object({ code: z.string().max(600) }), res: z.object({ laneId: V.Id, laneName: z.string(), area: z.string(), role: z.string(), expiresAt: V.When }) }),
  "lanes.get": ep({ method: "GET", path: "/lanes/:id", auth: true, summary: "Lane, members, distances and status", res: V.LaneView }),
  "lanes.update": ep({ method: "PATCH", path: "/lanes/:id", auth: true, summary: "Change lane settings (lane admin)", body: V.LaneSettings.partial(), res: V.LaneView }),
  "lanes.invite": ep({ method: "POST", path: "/lanes/:id/invites", auth: true, summary: "Create a signed QR invitation", body: z.object({ role: z.enum(["shopkeeper", "rider", "customer"]), maxUses: z.number().int().min(1).max(50).default(1), hours: z.number().int().min(1).max(168).default(48) }), res: V.InviteView }),
  "lanes.join": ep({ method: "POST", path: "/lanes/join", auth: true, summary: "Join with an invitation", body: z.object({ code: z.string().max(600), shopId: V.Id.optional() }), res: V.MeView }),
  "lanes.joinAsCustomer": ep({ method: "POST", path: "/lanes/:id/customers", auth: true, summary: "Order from a nearby lane", res: V.MeView }),
  "lanes.removeMember": ep({ method: "POST", path: "/lanes/:id/remove", auth: true, summary: "Remove a shop or rider (lane admin)", body: z.object({ shopId: V.Id.optional(), riderId: V.Id.optional() }), res: V.Ok }),
  "lanes.addShopByQr": ep({ method: "POST", path: "/lanes/:id/shops", auth: true, summary: "Lane admin scans a shop's QR to add it", body: z.object({ code: z.string().max(600) }), res: V.Ok }),

  "shops.create": ep({ method: "POST", path: "/shops", auth: SHOP, idempotent: true, summary: "Register a shop", body: V.ShopInput, res: V.ShopView }),
  "shops.mine": ep({ method: "GET", path: "/shops", auth: SHOP, summary: "Your shops", res: z.array(V.ShopView) }),
  "shops.verificationQueue": ep({ method: "GET", path: "/shops/verifications", auth: ADMIN, summary: "Shops waiting for verification", res: z.array(z.object({ id: V.Id, shopId: V.Id, shopName: z.string(), document: z.string(), reference: z.string(), createdAt: V.When })) }),
  "shops.decideVerification": ep({ method: "POST", path: "/shops/verifications/:id", auth: ADMIN, summary: "Approve or reject", body: z.object({ approve: z.boolean(), note: z.string().max(300).optional() }), res: V.Ok }),
  "shops.update": ep({ method: "PATCH", path: "/shops/:id", auth: SHOP, summary: "Update a shop", body: V.ShopInput.partial().extend({ hours: z.array(V.Hours).max(7).optional() }), res: V.ShopView }),
  "shops.qr": ep({ method: "GET", path: "/shops/:id/qr", auth: SHOP, summary: "The shop's signed QR code", res: z.object({ code: z.string(), expiresAt: V.When }) }),
  "shops.requestVerification": ep({ method: "POST", path: "/shops/:id/verification", auth: SHOP, summary: "Ask for verification", body: z.object({ document: z.enum(["gstin", "fssai", "trade_licence"]), reference: z.string().trim().min(5).max(40) }), res: V.ShopView }),
  "shops.home": ep({ method: "GET", path: "/shops/:id/home", auth: SHOP, summary: "Today at your shop", res: V.ShopHome }),
  "shops.pickLists": ep({ method: "GET", path: "/shops/:id/picklists", auth: SHOP, summary: "What to pack, for which rider", query: z.object({ done: z.stringbool().default(false) }), res: z.array(V.PickList) }),
  "shops.pack": ep({ method: "POST", path: "/shops/:id/picklists/:assignmentId/pack", auth: SHOP, summary: "Mark a pick list packed", res: V.Ok }),
  "shops.cannotSupply": ep({ method: "POST", path: "/shops/:id/items/:orderItemId/cannot-supply", auth: SHOP, summary: "Say an item is not there after all; the lane re-plans", res: V.Ok }),
  "shops.offers": ep({ method: "GET", path: "/shops/:id/offers", auth: SHOP, summary: "What the lane asked your shop, and what it offered", res: z.array(V.ShopOffer) }),

  "products.search": ep({ method: "GET", path: "/products", auth: true, summary: "Search the catalogue", query: z.object({ q: z.string().max(80).default(""), laneId: V.Id.optional(), category: z.string().max(40).optional() }), res: z.array(V.ProductView) }),
  "products.store": ep({ method: "GET", path: "/products/store", auth: true, summary: "What a lane can supply now. Shows price, never stock", query: z.object({ laneId: V.Id, q: z.string().max(80).default("") }), res: z.object({ categories: z.array(z.object({ slug: z.string(), name: z.string() })), products: z.array(V.StoreProduct) }) }),
  "products.barcode": ep({ method: "GET", path: "/products/barcode/:code", auth: true, summary: "Look up a barcode", res: z.object({ product: V.ProductView.nullable() }) }),
  "inventory.list": ep({ method: "GET", path: "/inventory/:shopId", auth: SHOP, summary: "Your own stock", query: z.object({ q: z.string().max(80).default(""), filter: z.enum(["all", "low", "out"]).default("all") }), res: z.array(V.InventoryItem) }),
  "inventory.add": ep({ method: "POST", path: "/inventory/:shopId", auth: SHOP, idempotent: true, summary: "Stock a product", body: V.InventoryInput.extend({ productId: V.Id.optional(), newProduct: z.object({ name: z.string().trim().min(2).max(80), brand: z.string().trim().max(40).optional(), size: z.string().trim().max(20).optional(), unit: Unit, category: z.string().max(40).optional(), aliases: z.array(z.string().trim().min(2).max(60)).max(20).default([]) }).optional(), barcode: z.string().regex(/^\d{8,14}$/).optional(), openingMilli: z.number().int().min(0).max(100_000_000).default(0) }), res: V.InventoryItem }),
  "inventory.update": ep({ method: "PATCH", path: "/inventory/items/:id", auth: SHOP, summary: "Edit price, alert level or aliases", body: V.InventoryInput.partial().extend({ active: z.boolean().optional(), aliases: z.array(z.string().trim().min(2).max(60)).max(40).optional() }), res: V.InventoryItem }),
  "inventory.remove": ep({ method: "DELETE", path: "/inventory/items/:id", auth: SHOP, summary: "Stop selling a product", res: V.Ok }),
  "inventory.adjust": ep({ method: "POST", path: "/inventory/items/:id/adjust", auth: SHOP, idempotent: true, summary: "Add or remove stock", body: z.object({ deltaMilli: z.number().int().min(-100_000_000).max(100_000_000).refine((n) => n !== 0), reason: z.enum(["adjustment", "sale", "restock"]), note: z.string().max(200).optional() }), res: V.InventoryItem }),
  "inventory.movements": ep({ method: "GET", path: "/inventory/:shopId/movements", auth: SHOP, summary: "Stock history", query: V.Page.extend({ itemId: V.Id.optional() }), res: V.paged(V.MovementView) }),
  "billing.parse": ep({ method: "POST", path: "/inventory/:shopId/bill/parse", auth: SHOP, rate: 60, summary: "Read a spoken or typed counter sale. Changes nothing", body: z.object({ text: z.string().min(1).max(1500), channel: z.enum(["voice", "counter"]).default("counter") }), res: z.object({ parsed: V.ParsedOrderView, lines: z.array(z.object({ itemId: V.Id, name: z.string(), unit: Unit, qtyMilli: z.number(), pricePaise: z.number(), totalPaise: z.number(), enough: z.boolean() })), totalPaise: z.number() }) }),
  "billing.commit": ep({ method: "POST", path: "/inventory/:shopId/bill", auth: SHOP, idempotent: true, summary: "Apply a confirmed counter sale", body: z.object({ lines: z.array(z.object({ itemId: V.Id, qtyMilli: z.number().int().positive() })).min(1).max(60), voice: z.boolean().default(false) }), res: z.object({ totalPaise: z.number(), lines: z.number() }) }),

  "orders.parse": ep({ method: "POST", path: "/orders/parse", auth: true, rate: 40, summary: "Read a message into a draft basket", body: z.object({ laneId: V.Id, text: z.string().min(1).max(1500), channel: z.enum(["text", "voice", "share", "ondc"]).default("text"), useAi: z.boolean().default(true) }), res: V.ParsedOrderView }),
  "orders.create": ep({ method: "POST", path: "/orders", auth: true, rate: 30, idempotent: true, summary: "Place an order", body: V.OrderInput, res: V.OrderView }),
  "orders.list": ep({ method: "GET", path: "/orders", auth: true, summary: "Orders you are allowed to see", query: V.Page.extend({ laneId: V.Id.optional(), status: OrderStatus.optional(), open: z.stringbool().optional(), mine: z.stringbool().optional(), q: z.string().max(40).optional() }), res: V.paged(V.OrderSummary) }),
  "orders.get": ep({ method: "GET", path: "/orders/:id", auth: true, summary: "One order", res: V.OrderView }),
  "orders.cancel": ep({ method: "POST", path: "/orders/:id/cancel", auth: true, summary: "Cancel before pickup", res: V.OrderView }),
  "orders.resolve": ep({ method: "POST", path: "/orders/:id/resolve", auth: true, summary: "Drop or reduce lines the lane cannot supply", body: z.object({ items: z.array(z.object({ orderItemId: V.Id, qtyMilli: z.number().int().min(0) })).min(1) }), res: V.OrderView }),
  "orders.priority": ep({ method: "POST", path: "/orders/:id/priority", auth: SHOP, summary: "Raise lateness cost, 1 to 3", body: z.object({ priority: z.number().int().min(1).max(3) }), res: V.OrderView }),
  "orders.pay": ep({ method: "POST", path: "/orders/:id/pay", auth: true, summary: "Make a UPI link to the shop", res: V.PaymentIntentView }),
  "orders.reportPaid": ep({ method: "POST", path: "/orders/:id/paid", auth: true, summary: "Customer says they paid", body: z.object({ reference: z.string().trim().max(40).optional() }), res: V.OrderView }),
  "orders.confirmPaid": ep({ method: "POST", path: "/orders/:id/payment-received", auth: SHOP, summary: "Shop confirms the money arrived", res: V.OrderView }),
  "orders.dispute": ep({ method: "POST", path: "/orders/:id/dispute", auth: true, summary: "Dispute a delivery", body: z.object({ reason: z.string().trim().min(5).max(500) }), res: V.Ok }),

  "dispatch.benchmark": ep({ method: "POST", path: "/dispatch/benchmark", auth: ["lane_admin", "platform_admin"], rate: 6, summary: "Run the solvers on synthetic lanes, on this server", body: z.object({ orders: z.number().int().min(2).max(30), riders: z.number().int().min(1).max(10), shops: z.number().int().min(2).max(8), lanes: z.number().int().min(1).max(10).default(5), scarce: z.boolean().default(false), firstSeed: z.number().int().min(1).max(1_000_000).default(1000) }), res: V.BenchmarkView }),
  "dispatch.benchmarks": ep({ method: "GET", path: "/dispatch/benchmarks", auth: true, summary: "Past benchmark runs", res: z.array(V.BenchmarkView) }),
  "dispatch.plan": ep({ method: "GET", path: "/dispatch/plans/:id", auth: true, summary: "One plan, with the solver comparison", res: V.PlanView }),
  "dispatch.run": ep({ method: "POST", path: "/dispatch/:laneId/run", auth: true, rate: 20, summary: "Optimise all waiting orders (lane admin)", res: z.object({ planId: V.Id.nullable(), message: z.string() }) }),
  "dispatch.plans": ep({ method: "GET", path: "/dispatch/:laneId/plans", auth: true, summary: "Plan history", query: V.Page, res: V.paged(V.PlanSummary) }),
  "dispatch.current": ep({ method: "GET", path: "/dispatch/:laneId/current", auth: true, summary: "Trips under way or waiting", res: z.array(V.AssignmentView) }),

  "riders.register": ep({ method: "POST", path: "/riders", auth: RIDER, summary: "Create or update your rider profile", body: z.object({ vehicle: z.enum(["bike", "scooter", "bicycle", "foot"]), phone: z.string().trim().max(20).optional() }), res: V.MeView }),
  "riders.availability": ep({ method: "POST", path: "/riders/me/availability", auth: RIDER, summary: "Go on or off duty", body: z.object({ laneId: V.Id, available: z.boolean() }), res: V.Ok }),
  "riders.location": ep({ method: "POST", path: "/riders/me/location", auth: RIDER, rate: 60, summary: "Share location during a trip", body: V.LatLng, res: V.Ok }),
  "riders.trips": ep({ method: "GET", path: "/riders/me/trips", auth: RIDER, summary: "Your trips", query: z.object({ history: z.stringbool().default(false) }), res: z.array(V.AssignmentView) }),
  "riders.stats": ep({ method: "GET", path: "/riders/me/stats", auth: RIDER, summary: "Your delivery record", query: Range, res: z.object({ trips: z.number(), deliveries: z.number(), onTimePct: z.number().nullable(), avgMin: z.number().nullable(), proofsVerified: z.number() }) }),
  "delivery.start": ep({ method: "POST", path: "/delivery/:assignmentId/start", auth: RIDER, summary: "Start a trip", res: V.AssignmentView }),
  "delivery.pickup": ep({ method: "POST", path: "/delivery/stops/:stopId/pickup", auth: RIDER, idempotent: true, summary: "Confirm a pickup", res: V.AssignmentView }),
  "delivery.complete": ep({ method: "POST", path: "/delivery/stops/:stopId/complete", auth: RIDER, idempotent: true, summary: "Deliver, with a signed ASLI proof", body: Signed.extend({ bundle: ProofBundle }), res: z.object({ proof: V.ProofSummary, trip: V.AssignmentView }) }),

  "proofs.list": ep({ method: "GET", path: "/proofs", auth: true, summary: "Proofs you may see", query: V.Page.extend({ laneId: V.Id.optional(), status: z.enum(["verified", "flagged", "invalid"]).optional() }), res: V.paged(V.ProofSummary) }),
  "proofs.get": ep({ method: "GET", path: "/proofs/:id", auth: true, summary: "One proof, re-verified now", res: V.ProofView }),
  "proofs.verify": ep({ method: "GET", path: "/proofs/:id/verify", auth: false, rate: 60, summary: "Public verification, behind the QR code", res: V.PublicProof }),
  "proofs.addPhoto": ep({ method: "POST", path: "/proofs/:id/photo", auth: RIDER, rate: 20, summary: "Share the original photo. Accepted only if it matches the signed fingerprint", body: z.object({ base64: z.string().min(10).max(2_800_000) }), res: V.Ok }),
  "proofs.photo": ep({ method: "GET", path: "/proofs/:id/photo", auth: true, summary: "The shared photo, for people on this order", res: z.object({ base64: z.string() }) }),
  "proofs.resolveDispute": ep({ method: "POST", path: "/proofs/disputes/:id/resolve", auth: SHOP, summary: "Close a dispute", body: z.object({ accept: z.boolean(), resolution: z.string().trim().min(3).max(500) }), res: V.Ok }),

  "ledger.entries": ep({ method: "GET", path: "/ledger", auth: SHOP, summary: "Entries that involve your shops", query: V.Page.extend({ laneId: V.Id, status: z.string().max(20).optional() }), res: V.paged(V.LedgerEntryView) }),
  "ledger.balances": ep({ method: "GET", path: "/ledger/balances", auth: SHOP, summary: "Your balance with each neighbour", query: z.object({ laneId: V.Id }), res: z.array(V.BalanceView) }),
  "ledger.verify": ep({ method: "GET", path: "/ledger/verify", auth: SHOP, summary: "Re-check the lane's whole hash chain", query: z.object({ laneId: V.Id }), res: z.object({ ok: z.boolean(), checked: z.number(), problems: z.array(z.object({ sequence: z.number(), problem: z.string() })), headHash: z.string().nullable() }) }),
  "ledger.sign": ep({ method: "POST", path: "/ledger/:id/sign", auth: SHOP, summary: "Sign an entry with your device key", body: Signed.extend({ shopId: V.Id }), res: V.LedgerEntryView }),
  "ledger.dispute": ep({ method: "POST", path: "/ledger/:id/dispute", auth: SHOP, summary: "Dispute an entry. The record is kept", res: V.LedgerEntryView }),
  "settlements.run": ep({ method: "POST", path: "/settlements/run", auth: true, summary: "Net confirmed entries now (lane admin)", body: z.object({ laneId: V.Id }), res: z.object({ created: z.number(), entries: z.number(), grossPaise: z.number(), netPaise: z.number() }) }),
  "settlements.list": ep({ method: "GET", path: "/settlements", auth: SHOP, summary: "Settlements that involve your shops", query: V.Page.extend({ laneId: V.Id }), res: V.paged(V.SettlementView) }),
  "settlements.intent": ep({ method: "POST", path: "/settlements/:id/intent", auth: SHOP, summary: "Make a UPI link to the other shop", res: V.PaymentIntentView }),
  "settlements.markPaid": ep({ method: "POST", path: "/settlements/:id/paid", auth: SHOP, summary: "Payer records the UPI reference", body: z.object({ reference: z.string().trim().min(4).max(40) }), res: V.SettlementView }),
  "settlements.confirm": ep({ method: "POST", path: "/settlements/:id/confirm", auth: SHOP, summary: "Payee confirms the money arrived, or says it did not", body: z.object({ received: z.boolean() }), res: V.SettlementView }),

  "ai.chat": ep({ method: "POST", path: "/ai/chat", auth: true, rate: 20, summary: "Ask Munshi", body: z.object({ laneId: V.Id, conversationId: V.Id.optional(), message: z.string().trim().min(1).max(1000) }), res: z.object({ conversationId: V.Id, message: V.MessageView }) }),
  "ai.confirm": ep({ method: "POST", path: "/ai/tools/:id/confirm", auth: true, summary: "Run a change Munshi suggested", res: z.object({ message: V.MessageView }) }),
  "ai.conversations": ep({ method: "GET", path: "/ai/conversations", auth: true, summary: "Your conversations", res: z.array(z.object({ id: V.Id, title: z.string(), updatedAt: V.When })) }),
  "ai.conversation": ep({ method: "GET", path: "/ai/conversations/:id", auth: true, summary: "One conversation, with its tool trace", res: z.object({ id: V.Id, title: z.string(), messages: z.array(V.MessageView) }) }),

  "analytics.overview": ep({ method: "GET", path: "/analytics/overview", auth: true, summary: "Headline numbers for a lane", query: LaneRange, res: V.Overview }),
  "analytics.series": ep({ method: "GET", path: "/analytics/series", auth: true, summary: "Orders over time", query: LaneRange.extend({ bucket: z.enum(["day", "week", "month"]).default("day") }), res: z.array(V.SeriesPoint) }),
  "analytics.breakdown": ep({ method: "GET", path: "/analytics/breakdown", auth: true, summary: "Shops, riders, demand, solver, AI and offline activity", query: LaneRange, res: V.Breakdown }),
  "analytics.lanes": ep({ method: "GET", path: "/analytics/lanes", auth: true, summary: "Compare your lanes", query: Range, res: z.array(z.object({ laneId: V.Id, name: z.string(), orders: z.number(), delivered: z.number(), onTimePct: z.number().nullable(), avgMin: z.number().nullable() })) }),
  "analytics.api": ep({ method: "GET", path: "/analytics/api", auth: ADMIN, summary: "Measured API latency", query: Range, res: z.array(z.object({ action: z.string(), calls: z.number(), p50: z.number(), p95: z.number(), failures: z.number() })) }),

  "sync.push": ep({ method: "POST", path: "/sync/push", auth: true, summary: "Apply commands queued offline, in order", body: z.object({ deviceId: z.string().min(1).max(80), events: z.array(V.SyncEvent).min(1).max(100) }), res: z.object({ results: z.array(V.SyncResult), serverTime: V.When }) }),
  "sync.pull": ep({ method: "GET", path: "/sync/pull", auth: true, summary: "Everything your role needs to work offline", query: z.object({ laneId: V.Id.optional() }), res: z.object({ serverTime: V.When, me: V.MeView, lane: V.LaneView.nullable(), catalogue: z.array(V.ProductView.extend({ aliases: z.array(z.string()), pricePaise: z.number() })), inventory: z.array(V.InventoryItem), pickLists: z.array(V.PickList), trips: z.array(V.AssignmentView), orders: z.array(V.OrderSummary), ledger: z.array(V.LedgerEntryView) }) }),
  "sync.roster": ep({ method: "GET", path: "/sync/roster", auth: true, summary: "The phones and public keys that may take part in this lane offline", query: z.object({ laneId: V.Id }), res: Roster }),
  "sync.lane": ep({ method: "POST", path: "/sync/lane", auth: true, summary: "Hand over what a lane did without internet", body: LaneUpload.extend({ laneId: V.Id }), res: z.object({ have: z.number(), imported: z.array(z.object({ tripId: V.Id, orderIds: z.array(V.Id), codes: z.array(z.string()), done: z.boolean() })), waiting: z.array(z.object({ tripId: V.Id, codes: z.array(z.string()), reason: z.string() })), serverTime: V.When }) }),
  "sync.conflicts": ep({ method: "GET", path: "/sync/conflicts", auth: true, summary: "Offline changes that need a decision", res: z.array(z.object({ eventId: V.Id, type: z.string(), payload: z.unknown(), detail: z.unknown(), occurredAt: V.When })) }),
  "sync.resolve": ep({ method: "POST", path: "/sync/conflicts/:id/resolve", auth: true, summary: "Dismiss a conflict after dealing with it", res: V.Ok }),

  "notifications.list": ep({ method: "GET", path: "/notifications", auth: true, summary: "Your notifications", res: z.object({ unread: z.number(), items: z.array(V.NotificationView) }) }),
  "notifications.read": ep({ method: "POST", path: "/notifications/read", auth: true, summary: "Mark all as read", res: V.Ok }),
  "plans.list": ep({ method: "GET", path: "/plans", auth: false, summary: "Subscription plans", res: z.array(V.PlanOption) }),
  "plans.subscription": ep({ method: "GET", path: "/plans/shops/:shopId", auth: SHOP, summary: "Your shop's plan", res: V.SubscriptionView }),
  "plans.change": ep({ method: "POST", path: "/plans/shops/:shopId", auth: SHOP, summary: "Change plan", body: z.object({ plan: z.string().max(20) }), res: V.SubscriptionView }),
  "plans.update": ep({ method: "PATCH", path: "/plans/:code", auth: ADMIN, summary: "Change a plan's price", body: z.object({ pricePaise: z.number().int().min(0).max(10_000_000) }), res: V.PlanOption }),

  "demo.start": ep({ method: "POST", path: "/demo", auth: false, rate: 10, summary: "Create a private demo lane", res: V.DemoState }),
  "demo.state": ep({ method: "GET", path: "/demo/:id", auth: false, summary: "Where the walkthrough is", res: V.DemoState }),
  "demo.step": ep({ method: "POST", path: "/demo/:id/step", auth: false, rate: 60, summary: "Run the next step with simulated people", res: V.DemoState }),
  "demo.persona": ep({ method: "POST", path: "/demo/:id/persona", auth: false, rate: 20, summary: "Sign in as someone in the demo lane", body: z.object({ key: z.string().max(20), client: Client }), res: V.SessionView }),
} as const satisfies Record<string, Endpoint>;

export type Contract = typeof contract;
export type Name = keyof Contract;
