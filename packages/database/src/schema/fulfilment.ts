import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { AssignmentStatus, KeyBacking, LedgerStatus, ProofBundle, ProofCheck, SettlementStatus } from "@kiranaq/shared";
import { createdAt, id, milli, paise, sql, ts, updatedAt } from "./_";
import { devices, users } from "./identity";
import { lanes, shops } from "./lane";
import { orderItems, orders } from "./commerce";

export const riders = pgTable("riders", {
  id: id(), userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }), vehicle: text("vehicle").notNull().default("bike"), phone: text("phone"),
  lat: doublePrecision("lat"), lng: doublePrecision("lng"), locationAt: ts("location_at"), createdAt: createdAt(), updatedAt: updatedAt(),
});
export const riderAvailability = pgTable("rider_availability", {
  riderId: uuid("rider_id").notNull().references(() => riders.id, { onDelete: "cascade" }), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }),
  available: boolean("available").notNull().default(false), since: ts("since").notNull().defaultNow(),
}, (t) => [uniqueIndex("rider_avail_uq").on(t.riderId, t.laneId)]);

export const dispatchPlans = pgTable("dispatch_plans", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), laneVersion: integer("lane_version").notNull(), trigger: text("trigger").notNull(), status: text("status").$type<"current" | "superseded">().notNull().default("current"),
  orderIds: jsonb("order_ids").$type<string[]>().notNull(), deferredOrderIds: jsonb("deferred_order_ids").$type<string[]>().notNull(), tripsSaved: integer("trips_saved").notNull().default(0), createdAt: createdAt(),
}, (t) => [index("plans_lane_idx").on(t.laneId, t.createdAt)]);

/** The trips worth keeping for explanation: everything chosen, plus the best alternatives. */
export const candidateTrips = pgTable("candidate_trips", {
  id: id(), planId: uuid("plan_id").notNull().references(() => dispatchPlans.id, { onDelete: "cascade" }), riderId: uuid("rider_id").notNull().references(() => riders.id), orderIds: jsonb("order_ids").$type<string[]>().notNull(), shopIds: jsonb("shop_ids").$type<string[]>().notNull(),
  costMin: doublePrecision("cost_min").notNull(), gain: doublePrecision("gain").notNull(), etas: jsonb("etas").$type<number[]>().notNull(), chosen: boolean("chosen").notNull(), rank: integer("rank").notNull(),
}, (t) => [index("cand_plan_idx").on(t.planId)]);

export const solverRuns = pgTable("solver_runs", {
  id: id(), planId: uuid("plan_id").references(() => dispatchPlans.id, { onDelete: "cascade" }), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), strategy: text("strategy").notNull(), backend: text("backend").notNull(),
  variables: integer("variables").notNull(), stockConflicts: integer("stock_conflicts").notNull(), trips: integer("trips").notNull(), delivered: integer("delivered").notNull(), late: integer("late").notNull(), deferred: integer("deferred").notNull(),
  avgDeliveryMin: doublePrecision("avg_delivery_min"), routeCost: doublePrecision("route_cost").notNull(), objective: doublePrecision("objective").notNull(), gapPct: doublePrecision("gap_pct"), proven: boolean("proven").notNull(), runtimeMs: doublePrecision("runtime_ms").notNull(), tripGenMs: doublePrecision("trip_gen_ms").notNull(), memoryBytes: integer("memory_bytes").notNull(), createdAt: createdAt(),
}, (t) => [index("solver_runs_lane_idx").on(t.laneId, t.createdAt), index("solver_runs_plan_idx").on(t.planId)]);

export const solverBenchmarks = pgTable("solver_benchmarks", { id: id(), requestedBy: uuid("requested_by").references(() => users.id), machine: text("machine").notNull(), config: jsonb("config").$type<Record<string, unknown>>().notNull(), result: jsonb("result").$type<unknown>().notNull(), createdAt: createdAt() });

export const riderAssignments = pgTable("rider_assignments", {
  id: id(), planId: uuid("plan_id").notNull().references(() => dispatchPlans.id), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), riderId: uuid("rider_id").notNull().references(() => riders.id), status: text("status").$type<AssignmentStatus>().notNull().default("assigned"),
  costMin: doublePrecision("cost_min").notNull(), plannedEndAt: ts("planned_end_at").notNull(), startedAt: ts("started_at"), completedAt: ts("completed_at"), createdAt: createdAt(),
}, (t) => [index("asg_rider_idx").on(t.riderId, t.status), index("asg_lane_idx").on(t.laneId, t.status), uniqueIndex("one_started_trip_per_rider").on(t.riderId).where(sql`${t.status} = 'started'`)]);

export const routeStops = pgTable("route_stops", {
  id: id(), assignmentId: uuid("assignment_id").notNull().references(() => riderAssignments.id, { onDelete: "cascade" }), seq: integer("seq").notNull(), kind: text("kind").$type<"pickup" | "drop">().notNull(), shopId: uuid("shop_id").references(() => shops.id), orderId: uuid("order_id").references(() => orders.id),
  lat: doublePrecision("lat").notNull(), lng: doublePrecision("lng").notNull(), etaAt: ts("eta_at").notNull(), doneAt: ts("done_at"),
}, (t) => [uniqueIndex("stops_uq").on(t.assignmentId, t.seq)]);

export const orderAssignments = pgTable("order_assignments", {
  id: id(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), assignmentId: uuid("assignment_id").notNull().references(() => riderAssignments.id, { onDelete: "cascade" }), active: boolean("active").notNull().default(true), createdAt: createdAt(),
}, (t) => [uniqueIndex("one_active_assignment_per_order").on(t.orderId).where(sql`${t.active}`), index("oa_asg_idx").on(t.assignmentId)]);

/* PROVE */
export const deliveryProofs = pgTable("delivery_proofs", {
  id: id(), orderId: uuid("order_id").notNull().unique().references(() => orders.id, { onDelete: "cascade" }), riderId: uuid("rider_id").notNull().references(() => riders.id), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }),
  bundle: jsonb("bundle").$type<ProofBundle>().notNull(), bundleHash: text("bundle_hash").notNull(), status: text("status").$type<"verified" | "flagged" | "invalid">().notNull(), checks: jsonb("checks").$type<ProofCheck[]>().notNull(), distanceM: doublePrecision("distance_m"), /** Set only if the rider chose to share the original photo. */ photoKey: text("photo_key"), receivedAt: ts("received_at").notNull().defaultNow(),
}, (t) => [index("proofs_lane_idx").on(t.laneId, t.receivedAt)]);
export const proofSignatures = pgTable("proof_signatures", {
  id: id(), proofId: uuid("proof_id").notNull().references(() => deliveryProofs.id, { onDelete: "cascade" }), deviceId: uuid("device_id").notNull().references(() => devices.id), algorithm: text("algorithm").notNull().default("ES256"), signature: text("signature").notNull(), publicKey: text("public_key").notNull(), keyBacking: text("key_backing").$type<KeyBacking>().notNull(), createdAt: createdAt(),
}, (t) => [index("proof_sig_idx").on(t.proofId)]);
export const proofVerificationEvents = pgTable("proof_verification_events", {
  id: id(), proofId: uuid("proof_id").notNull().references(() => deliveryProofs.id, { onDelete: "cascade" }), status: text("status").notNull(), source: text("source").$type<"submission" | "public_page" | "app">().notNull(), createdAt: createdAt(),
}, (t) => [index("proof_ver_idx").on(t.proofId, t.createdAt)]);
export const deliveryDisputes = pgTable("delivery_disputes", {
  id: id(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), proofId: uuid("proof_id").references(() => deliveryProofs.id), openedBy: uuid("opened_by").notNull().references(() => users.id), reason: text("reason").notNull(), status: text("status").$type<"open" | "resolved" | "rejected">().notNull().default("open"),
  resolution: text("resolution"), resolvedBy: uuid("resolved_by").references(() => users.id), resolvedAt: ts("resolved_at"), createdAt: createdAt(),
}, (t) => [index("disputes_order_idx").on(t.orderId)]);

/* SETTLE */
export const ledgerEntries = pgTable("ledger_entries", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), sequence: integer("sequence").notNull(), previousHash: text("previous_hash").notNull(), hash: text("hash").notNull(),
  /** `fromShop` owes `toShop`. */
  fromShopId: uuid("from_shop_id").notNull().references(() => shops.id), toShopId: uuid("to_shop_id").notNull().references(() => shops.id), amountPaise: paise("amount_paise").notNull(),
  orderId: uuid("order_id").notNull().references(() => orders.id), orderItemId: uuid("order_item_id").notNull().references(() => orderItems.id), sku: text("sku").notNull(), qtyMilli: milli("qty_milli").notNull(), unitPricePaise: paise("unit_price_paise").notNull(),
  at: text("at").notNull(), status: text("status").$type<LedgerStatus>().notNull().default("pending"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex("ledger_seq_uq").on(t.laneId, t.sequence), uniqueIndex("ledger_item_uq").on(t.orderItemId), index("ledger_pair_idx").on(t.laneId, t.status, t.fromShopId, t.toShopId)]);
export const ledgerSignatures = pgTable("ledger_signatures", {
  id: id(), entryId: uuid("entry_id").notNull().references(() => ledgerEntries.id, { onDelete: "cascade" }), shopId: uuid("shop_id").notNull().references(() => shops.id), deviceId: uuid("device_id").notNull().references(() => devices.id), signature: text("signature").notNull(), publicKey: text("public_key").notNull(), keyBacking: text("key_backing").$type<KeyBacking>().notNull(), createdAt: createdAt(),
}, (t) => [uniqueIndex("ledger_sig_uq").on(t.entryId, t.shopId)]);
/** Running balance for a pair, where shopA < shopB. Positive means A owes B. It is a cache: the ledger is the record. */
export const shopBalances = pgTable("shop_balances", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), shopA: uuid("shop_a").notNull().references(() => shops.id), shopB: uuid("shop_b").notNull().references(() => shops.id), pendingPaise: paise("pending_paise").notNull().default(0), confirmedPaise: paise("confirmed_paise").notNull().default(0), updatedAt: updatedAt(),
}, (t) => [uniqueIndex("balances_uq").on(t.laneId, t.shopA, t.shopB)]);
export const settlements = pgTable("settlements", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), businessDate: text("business_date").notNull(), fromShopId: uuid("from_shop_id").notNull().references(() => shops.id), toShopId: uuid("to_shop_id").notNull().references(() => shops.id), amountPaise: paise("amount_paise").notNull(), grossPaise: paise("gross_paise").notNull(), entryCount: integer("entry_count").notNull(),
  status: text("status").$type<SettlementStatus>().notNull().default("open"), payerReference: text("payer_reference"), payerMarkedAt: ts("payer_marked_at"), settledAt: ts("settled_at"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index("settlements_lane_idx").on(t.laneId, t.createdAt)]);
export const settlementItems = pgTable("settlement_items", { id: id(), settlementId: uuid("settlement_id").notNull().references(() => settlements.id, { onDelete: "cascade" }), entryId: uuid("entry_id").notNull().unique().references(() => ledgerEntries.id), amountPaise: paise("amount_paise").notNull() });
/** A UPI link we generated. Opening one is not payment, so there is no "paid by link" state. */
export const paymentIntents = pgTable("payment_intents", {
  id: id(), kind: text("kind").$type<"order" | "settlement">().notNull(), orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }), settlementId: uuid("settlement_id").references(() => settlements.id, { onDelete: "cascade" }), payeeUpi: text("payee_upi").notNull(), payeeName: text("payee_name").notNull(), amountPaise: paise("amount_paise").notNull(), note: text("note").notNull(), uri: text("uri").notNull(),
  status: text("status").$type<"generated" | "opened" | "reported" | "confirmed">().notNull().default("generated"), reference: text("reference"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index("pi_order_idx").on(t.orderId), index("pi_settlement_idx").on(t.settlementId)]);
