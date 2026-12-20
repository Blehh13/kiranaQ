import { z } from "zod";
import { AssignmentStatus, Channel, KeyBacking, Lang, LedgerStatus, OrderStatus, ProofBundle, Role, SettlementStatus, Unit } from "@kiranaq/shared";

export const Id = z.uuid();
/** Dates leave the server as ISO 8601 UTC strings. */
export const When = z.union([z.string(), z.date().transform((d) => d.toISOString())]).pipe(z.string());
export const Ok = z.object({ ok: z.literal(true) });
export const LatLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const Page = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(60).optional() });
export const paged = <T extends z.ZodType>(t: T) => z.object({ items: z.array(t), nextCursor: z.string().nullable() });
const Price = z.number().int().min(0).max(10_000_000);
const QtyMilli = z.number().int().positive().max(1_000_000);

export const UserView = z.object({ id: Id, email: z.string(), name: z.string(), phone: z.string().nullable(), language: z.string(), roles: z.array(Role), emailVerified: z.boolean(), isDemo: z.boolean(), address: z.string().nullable(), lat: z.number().nullable(), lng: z.number().nullable() });
export const MeView = z.object({ user: UserView, lanes: z.array(z.object({ id: Id, name: z.string(), area: z.string(), roles: z.array(Role), isDemo: z.boolean(), hubShopId: Id.nullable() })), shops: z.array(z.object({ id: Id, name: z.string(), laneId: Id.nullable(), verification: z.string() })), riderId: Id.nullable() });
export const SessionView = z.object({ me: MeView, token: z.string().nullable(), devLink: z.string().nullable() });
export const DeviceView = z.object({ id: Id, name: z.string(), platform: z.string(), keyBacking: KeyBacking, fingerprint: z.string(), createdAt: When });

export const LaneSettings = z.object({ promiseMin: z.number().int().min(5).max(60), autoDispatch: z.boolean(), maxOrdersPerTrip: z.number().int().min(1).max(3), riderSpeedMPerMin: z.number().int().min(50).max(600), proofMaxDistanceM: z.number().int().min(20).max(500) });
export const LaneSummary = z.object({ id: Id, name: z.string(), area: z.string(), city: z.string(), lat: z.number(), lng: z.number(), shops: z.number(), distanceM: z.number().nullable() });
export const RiderView = z.object({ id: Id, name: z.string(), vehicle: z.string(), available: z.boolean(), lat: z.number().nullable(), lng: z.number().nullable(), locationAt: When.nullable(), busy: z.boolean(), freeInMin: z.number().nullable(), completedTrips: z.number() });
export const LaneView = z.object({
  id: Id, name: z.string(), area: z.string(), city: z.string(), lat: z.number(), lng: z.number(), hubShopId: Id.nullable(), isDemo: z.boolean(), version: z.number(), settings: LaneSettings, isAdmin: z.boolean(),
  /** `open` is all that neighbours learn about a shop's availability. */
  shops: z.array(z.object({ id: Id, name: z.string(), kind: z.string(), lat: z.number(), lng: z.number(), address: z.string(), verification: z.string(), open: z.boolean(), isHub: z.boolean(), online: z.boolean(), pendingSync: z.number() })),
  riders: z.array(RiderView), distances: z.array(z.object({ from: Id, to: Id, metres: z.number() })), activeOrders: z.number(), openConflicts: z.number(),
});
export const InviteView = z.object({ id: Id, code: z.string(), url: z.string(), role: z.enum(["shopkeeper", "rider", "customer"]), expiresAt: When, uses: z.number(), maxUses: z.number() });

export const Hours = z.object({ day: z.number().int().min(0).max(6), opens: z.string().regex(/^\d\d:\d\d$/), closes: z.string().regex(/^\d\d:\d\d$/), closed: z.boolean() });
export const ShopInput = z.object({ name: z.string().trim().min(2).max(80), kind: z.string().max(40).default("general"), ownerName: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).optional(), upiId: z.string().trim().max(100).optional(), address: z.string().trim().min(3).max(300), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const ShopView = ShopInput.extend({ id: Id, phone: z.string().nullable(), upiId: z.string().nullable(), verification: z.string(), laneId: Id.nullable(), laneName: z.string().nullable(), hours: z.array(Hours), plan: z.string().nullable() });

export const ProductView = z.object({ id: Id, sku: z.string(), name: z.string(), brand: z.string().nullable(), size: z.string().nullable(), unit: Unit, category: z.string().nullable(), categoryName: z.string().nullable() });
export const StoreProduct = ProductView.extend({ pricePaise: z.number() });
export const InventoryItem = z.object({ id: Id, product: ProductView, pricePaise: z.number(), costPaise: z.number().nullable(), onHandMilli: z.number(), heldMilli: z.number(), lowStockMilli: z.number(), low: z.boolean(), active: z.boolean(), barcode: z.string().nullable(), aliases: z.array(z.string()), updatedAt: When });
export const MovementView = z.object({ id: Id, productName: z.string(), unit: Unit, deltaMilli: z.number(), afterMilli: z.number(), reason: z.string(), note: z.string().nullable(), createdAt: When });
export const InventoryInput = z.object({ pricePaise: Price, costPaise: Price.optional(), lowStockMilli: z.number().int().min(0).max(1_000_000).default(2000) });

export const MatchView = z.object({ productId: z.string(), sku: z.string(), name: z.string(), score: z.number() });
export const ParsedLineView = z.object({ text: z.string(), quantity: z.number(), unit: Unit.nullable(), qtyMilli: z.number().nullable(), match: MatchView.nullable(), alternatives: z.array(MatchView), confidence: z.number(), review: z.string().nullable() });
export const ParsedOrderView = z.object({ envelopeId: Id.nullable(), lang: Lang, lines: z.array(ParsedLineView), confidence: z.number(), needsReview: z.boolean(), parser: z.enum(["rules", "llm"]), ms: z.number() });

export const OrderItemInput = z.object({ productId: Id, qtyMilli: QtyMilli });
export const OrderInput = z.object({ laneId: Id, originShopId: Id.optional(), items: z.array(OrderItemInput).min(1).max(40), drop: LatLng.extend({ address: z.string().trim().min(3).max(300) }), channel: Channel.default("app"), note: z.string().max(300).optional(), envelopeId: Id.optional(), customerName: z.string().trim().min(2).max(80).optional() });
export const OrderItemView = z.object({ id: Id, productId: Id, name: z.string(), size: z.string().nullable(), unit: Unit, qtyMilli: z.number(), pricePaise: z.number(), totalPaise: z.number(), shopName: z.string().nullable(), status: z.string(), availableMilli: z.number().nullable() });
export const OrderSummary = z.object({ id: Id, code: z.string(), laneId: Id, status: OrderStatus, channel: Channel, customerName: z.string().nullable(), originShopId: Id, originShop: z.string(), itemCount: z.number(), totalPaise: z.number(), priority: z.number(), promiseMin: z.number(), placedAt: When, etaAt: When.nullable(), deliveredAt: When.nullable(), riderName: z.string().nullable(), needsPooling: z.boolean(), atRisk: z.boolean() });
export const OrderView = OrderSummary.extend({
  items: z.array(OrderItemView), dropAddress: z.string().nullable(), drop: LatLng.nullable(), note: z.string().nullable(), paymentStatus: z.string(), shops: z.array(z.object({ id: Id, name: z.string(), lat: z.number(), lng: z.number() })),
  rider: z.object({ id: Id, name: z.string(), lat: z.number().nullable(), lng: z.number().nullable(), locationAt: When.nullable() }).nullable(), timeline: z.array(z.object({ type: z.string(), message: z.string(), simulated: z.boolean(), at: When })), proofId: Id.nullable(), disputeStatus: z.string().nullable(),
  can: z.object({ cancel: z.boolean(), resolve: z.boolean(), pay: z.boolean(), confirmPayment: z.boolean(), dispute: z.boolean(), prioritise: z.boolean() }),
});

export const StopView = z.object({ id: Id, seq: z.number(), kind: z.enum(["pickup", "drop"]), shopId: Id.nullable(), orderId: Id.nullable(), title: z.string(), address: z.string(), lat: z.number(), lng: z.number(), etaAt: When, doneAt: When.nullable(), lines: z.array(z.object({ name: z.string(), qtyMilli: z.number(), unit: Unit, orderCode: z.string(), packed: z.boolean() })) });
export const AssignmentView = z.object({ id: Id, planId: Id, laneId: Id, riderId: Id, riderName: z.string(), status: AssignmentStatus, costMin: z.number(), createdAt: When, startedAt: When.nullable(), completedAt: When.nullable(), orderCodes: z.array(z.string()), stops: z.array(StopView) });
export const StrategyView = z.object({ strategy: z.string(), backend: z.string(), variables: z.number(), stockConflicts: z.number(), trips: z.number(), delivered: z.number(), late: z.number(), deferred: z.number(), avgDeliveryMin: z.number().nullable(), routeCost: z.number(), objective: z.number(), gapPct: z.number().nullable(), proven: z.boolean(), runtimeMs: z.number(), tripGenMs: z.number(), memoryBytes: z.number() });
export const PlanSummary = z.object({ id: Id, createdAt: When, trigger: z.string(), status: z.string(), orders: z.number(), deferred: z.number(), trips: z.number(), tripsSaved: z.number(), runtimeMs: z.number().nullable(), proven: z.boolean() });
export const PlanView = PlanSummary.extend({ assignments: z.array(AssignmentView), strategies: z.array(StrategyView), candidates: z.array(z.object({ rider: z.string(), orders: z.array(z.string()), shops: z.array(z.string()), costMin: z.number(), gain: z.number(), chosen: z.boolean() })), deferredOrders: z.array(z.string()), drops: z.array(z.object({ code: z.string(), lat: z.number(), lng: z.number() })) });
export const PickList = z.object({ assignmentId: Id, riderName: z.string(), status: AssignmentStatus, pickupAt: When, packed: z.boolean(), collected: z.boolean(), lines: z.array(z.object({ orderItemId: Id, orderCode: z.string(), name: z.string(), size: z.string().nullable(), unit: Unit, qtyMilli: z.number(), status: z.string() })) });
export const ShopOffer = z.object({ id: Id, createdAt: When, items: z.array(z.object({ name: z.string(), unit: Unit, askedMilli: z.number(), offeredMilli: z.number() })), holds: z.array(z.object({ name: z.string(), unit: Unit, qtyMilli: z.number(), status: z.string(), expiresAt: When })) });

export const CheckView = z.object({ id: z.string(), ok: z.boolean().nullable(), detail: z.string() });
export const ProofSummary = z.object({ id: Id, orderId: Id, orderCode: z.string(), riderName: z.string(), status: z.enum(["verified", "flagged", "invalid"]), keyBacking: KeyBacking, simulated: z.boolean(), capturedAt: When, receivedAt: When, distanceM: z.number().nullable(), disputeStatus: z.string().nullable() });
export const ProofView = ProofSummary.extend({ checks: z.array(CheckView), bundleHash: z.string(), bundle: ProofBundle, signature: z.string(), publicKey: z.string(), history: z.array(z.object({ status: z.string(), source: z.string(), at: When })), verifyUrl: z.string(), photoShared: z.boolean(), disputes: z.array(z.object({ id: Id, reason: z.string(), status: z.string(), resolution: z.string().nullable(), createdAt: When })) });
/** The public page shows enough to check a proof, and no coordinates, names or addresses. */
export const PublicProof = z.object({ id: Id, orderCode: z.string(), laneName: z.string(), status: z.enum(["verified", "flagged", "invalid"]), keyBacking: KeyBacking, keyFingerprint: z.string(), simulated: z.boolean(), capturedAt: When, receivedAt: When, checks: z.array(CheckView), bundleHash: z.string() });

export const LedgerEntryView = z.object({ id: Id, sequence: z.number(), previousHash: z.string(), hash: z.string(), fromShopId: Id, fromShop: z.string(), toShopId: Id, toShop: z.string(), amountPaise: z.number(), orderCode: z.string(), item: z.string(), unit: Unit, qtyMilli: z.number(), at: When, status: LedgerStatus, signedBy: z.array(z.object({ shopId: Id, keyBacking: KeyBacking })), needsMySignature: z.boolean() });
/** Positive: this shop owes the neighbour. Negative: the neighbour owes this shop. */
export const BalanceView = z.object({ shopId: Id, shopName: z.string(), counterpartyId: Id, counterparty: z.string(), pendingPaise: z.number(), confirmedPaise: z.number() });
export const SettlementView = z.object({ id: Id, businessDate: z.string(), fromShopId: Id, fromShop: z.string(), toShopId: Id, toShop: z.string(), amountPaise: z.number(), grossPaise: z.number(), entryCount: z.number(), status: SettlementStatus, payerReference: z.string().nullable(), createdAt: When, settledAt: When.nullable(), iAmPayer: z.boolean(), iAmPayee: z.boolean() });
export const PaymentIntentView = z.object({ id: Id, uri: z.string(), payeeUpi: z.string(), payeeName: z.string(), amountPaise: z.number(), note: z.string(), status: z.string() });

export const ToolTraceView = z.object({ id: Id.nullable(), tool: z.string(), input: z.unknown(), output: z.unknown(), ok: z.boolean(), error: z.string().nullable(), ms: z.number(), needsConfirmation: z.boolean() });
export const MessageView = z.object({ id: Id, role: z.enum(["user", "assistant"]), content: z.string(), provider: z.string().nullable(), createdAt: When, trace: z.array(ToolTraceView) });

export const Overview = z.object({
  from: When, to: When, activeOrders: z.number(), awaiting: z.number(), completed: z.number(), cancelled: z.number(), avgFulfilmentMin: z.number().nullable(), onTimePct: z.number().nullable(), activeShops: z.number(), availableRiders: z.number(), tripsSaved: z.number(), trips: z.number(),
  recoveredOrders: z.number(), recoveredPaise: z.number(), revenuePaise: z.number(), pendingIouPaise: z.number(), pendingIouCount: z.number(), settledPaise: z.number(), avgPickups: z.number().nullable(), simulated: z.boolean(),
});
export const ShopHome = z.object({ shopId: Id, todayOrders: z.number(), pendingPickups: z.number(), products: z.number(), lowStock: z.number(), outOfStock: z.number(), stockValuePaise: z.number(), suppliedOrders: z.number(), earningsPaise: z.number(), owedPaise: z.number(), receivablePaise: z.number(), unsigned: z.number() });
export const SeriesPoint = z.object({ bucket: z.string(), orders: z.number(), delivered: z.number(), onTime: z.number(), recovered: z.number(), revenuePaise: z.number(), avgMin: z.number().nullable() });
export const BenchmarkView = z.object({ id: Id, createdAt: When, machine: z.string(), result: z.object({ orders: z.number(), riders: z.number(), shops: z.number(), lanes: z.number(), firstSeed: z.number(), scarce: z.boolean(), variablesMedian: z.number(), tripGenMsP50: z.number(), memoryBytesMax: z.number(), rows: z.array(z.record(z.string(), z.union([z.string(), z.number()]))), rush: z.array(z.record(z.string(), z.union([z.string(), z.number()]))) }) });

export const PlanOption = z.object({ code: z.string(), name: z.string(), pricePaise: z.number(), features: z.array(z.string()) });
export const SubscriptionView = z.object({ shopId: Id, plan: PlanOption, status: z.string(), periodEnd: When, records: z.array(z.object({ amountPaise: z.number(), status: z.string(), periodStart: When, periodEnd: When })) });
export const NotificationView = z.object({ id: Id, type: z.string(), title: z.string(), body: z.string(), href: z.string().nullable(), readAt: When.nullable(), createdAt: When });
export const DemoState = z.object({ sandboxId: Id, laneId: Id, step: z.number(), steps: z.array(z.object({ id: z.string(), title: z.string(), actor: z.string(), done: z.boolean(), ms: z.number().nullable(), detail: z.unknown() })), personas: z.array(z.object({ key: z.string(), name: z.string(), role: Role, shop: z.string().nullable() })), expiresAt: When });

/** Commands a device may queue offline. Each is applied by the same service that handles the online request. */
export const SyncCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("inventory.adjust"), payload: z.object({ itemId: Id, deltaMilli: z.number().int(), reason: z.enum(["adjustment", "sale", "restock", "voice_bill"]), note: z.string().max(200).optional() }) }),
  z.object({ type: z.literal("picklist.pack"), payload: z.object({ assignmentId: Id, shopId: Id }) }),
  z.object({ type: z.literal("trip.start"), payload: z.object({ assignmentId: Id }) }),
  z.object({ type: z.literal("trip.pickup"), payload: z.object({ stopId: Id }) }),
  z.object({ type: z.literal("trip.deliver"), payload: z.object({ stopId: Id, bundle: ProofBundle, signature: z.string(), deviceId: Id }) }),
  z.object({ type: z.literal("rider.availability"), payload: z.object({ laneId: Id, available: z.boolean() }) }),
  z.object({ type: z.literal("ledger.sign"), payload: z.object({ entryId: Id, shopId: Id, signature: z.string(), deviceId: Id }) }),
  z.object({ type: z.literal("order.create"), payload: OrderInput }),
]);
export const SyncEvent = z.object({ eventId: Id, version: z.number().int().default(1), occurredAt: z.iso.datetime(), command: SyncCommand });
export const SyncResult = z.object({ eventId: Id, result: z.enum(["applied", "conflict", "rejected"]), message: z.string().nullable(), data: z.unknown() });

export const Breakdown = z.object({
  shops: z.array(z.object({ name: z.string(), orders: z.number(), suppliedPaise: z.number().nullable(), mine: z.boolean() })),
  riders: z.array(z.object({ name: z.string(), trips: z.number(), deliveries: z.number(), onTimePct: z.number().nullable(), busyPct: z.number().nullable() })),
  demand: z.array(z.object({ product: z.string(), unit: Unit, qtyMilli: z.number(), orders: z.number() })),
  solver: z.array(z.object({ strategy: z.string(), runs: z.number(), avgTrips: z.number(), avgLate: z.number(), avgGapPct: z.number().nullable(), avgRuntimeMs: z.number(), avgDeliveryMin: z.number().nullable() })),
  ai: z.object({ parses: z.number(), avgParseMs: z.number().nullable(), p95ParseMs: z.number().nullable(), reviewPct: z.number().nullable(), llmCalls: z.number(), llmTokens: z.number(), llmFailures: z.number(), toolCalls: z.number() }),
  offline: z.object({ events: z.number(), applied: z.number(), conflicts: z.number(), rejected: z.number(), avgDelaySec: z.number().nullable() }),
});
