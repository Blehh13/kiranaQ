import { boolean, check, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Channel, HoldStatus, Lang, OrderStatus, StockLine, Unit } from "@kiranaq/shared";
import { createdAt, deletedAt, id, milli, paise, sql, ts, updatedAt } from "./_";
import { users } from "./identity";
import { lanes, shops } from "./lane";

export const productCategories = pgTable("product_categories", { id: id(), slug: text("slug").notNull().unique(), name: text("name").notNull(), sort: integer("sort").notNull().default(0) });

/** Shared catalogue. `ownerShopId` marks a product one shop created; it stays private to that shop's lane. */
export const products = pgTable("products", {
  id: id(), sku: text("sku").notNull().unique(), name: text("name").notNull(), brand: text("brand"), size: text("size"), unit: text("unit").$type<Unit>().notNull(),
  categoryId: uuid("category_id").references(() => productCategories.id), mrpPaise: paise("mrp_paise"), ownerShopId: uuid("owner_shop_id").references(() => shops.id),
  createdAt: createdAt(), updatedAt: updatedAt(), deletedAt: deletedAt(),
}, (t) => [index("products_cat_idx").on(t.categoryId)]);

export const productAliases = pgTable("product_aliases", {
  id: id(), productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }), alias: text("alias").notNull(), lang: text("lang").$type<Lang>().notNull(),
}, (t) => [uniqueIndex("aliases_uq").on(t.productId, t.alias)]);

export const barcodeMappings = pgTable("barcode_mappings", { code: text("code").primaryKey(), productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }), createdAt: createdAt() });

export const shopProducts = pgTable("shop_products", {
  id: id(), shopId: uuid("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }), productId: uuid("product_id").notNull().references(() => products.id),
  pricePaise: paise("price_paise").notNull(), costPaise: paise("cost_paise"), lowStockMilli: milli("low_stock_milli").notNull().default(2000),
  active: boolean("active").notNull().default(true), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex("shop_products_uq").on(t.shopId, t.productId), check("price_nonneg", sql`${t.pricePaise} >= 0`)]);

/** The database itself refuses to promise more than the shop has. */
export const inventory = pgTable("inventory", {
  shopProductId: uuid("shop_product_id").primaryKey().references(() => shopProducts.id, { onDelete: "cascade" }),
  onHandMilli: milli("on_hand_milli").notNull().default(0), heldMilli: milli("held_milli").notNull().default(0), version: integer("version").notNull().default(0), updatedAt: updatedAt(),
}, (t) => [check("held_within_stock", sql`${t.heldMilli} >= 0 and ${t.heldMilli} <= ${t.onHandMilli}`)]);

export const inventoryMovements = pgTable("inventory_movements", {
  id: id(), shopProductId: uuid("shop_product_id").notNull().references(() => shopProducts.id, { onDelete: "cascade" }), deltaMilli: milli("delta_milli").notNull(), afterMilli: milli("after_milli").notNull(),
  reason: text("reason").$type<"opening" | "adjustment" | "sale" | "lane_order" | "restock" | "voice_bill" | "sync">().notNull(),
  refId: text("ref_id"), note: text("note"), byUserId: uuid("by_user_id").references(() => users.id), createdAt: createdAt(),
}, (t) => [index("inv_mov_sp_idx").on(t.shopProductId, t.createdAt)]);

export const orders = pgTable("orders", {
  id: id(), code: text("code").notNull(), laneId: uuid("lane_id").notNull().references(() => lanes.id), customerId: uuid("customer_id").references(() => users.id), customerName: text("customer_name").notNull(),
  /** The shop that took the order. It collects from the customer and owes the other shops for what they supply. */
  originShopId: uuid("origin_shop_id").notNull().references(() => shops.id),
  channel: text("channel").$type<Channel>().notNull(), status: text("status").$type<OrderStatus>().notNull(), priority: integer("priority").notNull().default(1),
  dropLat: doublePrecision("drop_lat").notNull(), dropLng: doublePrecision("drop_lng").notNull(), dropAddress: text("drop_address").notNull(), note: text("note"),
  totalPaise: paise("total_paise").notNull().default(0), promiseMin: integer("promise_min").notNull(), etaAt: ts("eta_at"),
  needsPooling: boolean("needs_pooling").notNull().default(false), paymentStatus: text("payment_status").$type<"unpaid" | "reported" | "confirmed">().notNull().default("unpaid"),
  placedAt: ts("placed_at").notNull().defaultNow(), deliveredAt: ts("delivered_at"), cancelledAt: ts("cancelled_at"), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex("orders_code_uq").on(t.laneId, t.code), index("orders_lane_status_idx").on(t.laneId, t.status), index("orders_customer_idx").on(t.customerId), index("orders_placed_idx").on(t.laneId, t.placedAt), check("priority_range", sql`${t.priority} between 1 and 3`)]);

export const orderItems = pgTable("order_items", {
  id: id(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), productId: uuid("product_id").notNull().references(() => products.id), qtyMilli: milli("qty_milli").notNull(),
  /** Set once a supplying shop is chosen. */
  shopId: uuid("shop_id").references(() => shops.id), /** Customer price, fixed when the order is placed. */ pricePaise: paise("price_paise").notNull().default(0), totalPaise: paise("total_paise").notNull().default(0),
  /** What the order-taking shop owes the supplier per unit. Never more than the customer price. */ supplyPricePaise: paise("supply_price_paise"),
  status: text("status").$type<"open" | "unavailable" | "supplied" | "packed" | "picked" | "removed">().notNull().default("open"),
  matchedText: text("matched_text"), confidence: doublePrecision("confidence"),
}, (t) => [index("order_items_order_idx").on(t.orderId), check("qty_pos", sql`${t.qtyMilli} > 0`)]);

/** What arrived, before and after understanding, with measured timings. */
export const orderEnvelopes = pgTable("order_envelopes", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), orderId: uuid("order_id").references(() => orders.id), userId: uuid("user_id").references(() => users.id),
  channel: text("channel").$type<Channel>().notNull(), rawText: text("raw_text").notNull(), lang: text("lang").$type<Lang>().notNull(), parser: text("parser").notNull(),
  parsed: jsonb("parsed").$type<unknown>().notNull(), confidence: doublePrecision("confidence").notNull(), needsReview: boolean("needs_review").notNull(), parseMs: doublePrecision("parse_ms").notNull(), createdAt: createdAt(),
}, (t) => [index("envelopes_lane_idx").on(t.laneId, t.createdAt)]);

export const orderEvents = pgTable("order_events", {
  id: id(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), type: text("type").notNull(), message: text("message").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}), simulated: boolean("simulated").notNull().default(false), createdAt: createdAt(),
}, (t) => [index("order_events_idx").on(t.orderId, t.createdAt)]);

export const orderStatusHistory = pgTable("order_status_history", {
  id: id(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }), from: text("from_status").$type<OrderStatus>(), to: text("to_status").$type<OrderStatus>().notNull(), byUserId: uuid("by_user_id").references(() => users.id), createdAt: createdAt(),
}, (t) => [index("order_status_idx").on(t.orderId)]);

/* Stock discovery: QUERY, OFFER, hold, COMMIT, RELEASE. */
export const stockQueries = pgTable("stock_queries", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }), items: jsonb("items").$type<StockLine[]>().notNull(), neededBy: ts("needed_by").notNull(), createdAt: createdAt(),
}, (t) => [index("stock_q_lane_idx").on(t.laneId, t.createdAt)]);

export const stockOffers = pgTable("stock_offers", {
  id: id(), queryId: uuid("query_id").notNull().references(() => stockQueries.id, { onDelete: "cascade" }), shopId: uuid("shop_id").notNull().references(() => shops.id),
  /** Each quantity is capped at what was requested. */
  items: jsonb("items").$type<{ productId: string; qtyMilli: number; pricePaise: number }[]>().notNull(), createdAt: createdAt(),
}, (t) => [uniqueIndex("stock_offers_uq").on(t.queryId, t.shopId), index("stock_offers_shop_idx").on(t.shopId, t.createdAt)]);

export const stockHolds = pgTable("stock_holds", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), offerId: uuid("offer_id").references(() => stockOffers.id, { onDelete: "set null" }), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  shopId: uuid("shop_id").notNull().references(() => shops.id), shopProductId: uuid("shop_product_id").notNull().references(() => shopProducts.id), productId: uuid("product_id").notNull().references(() => products.id),
  qtyMilli: milli("qty_milli").notNull(), status: text("status").$type<HoldStatus>().notNull().default("active"), expiresAt: ts("expires_at").notNull(), createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index("holds_status_idx").on(t.laneId, t.status, t.expiresAt), index("holds_order_idx").on(t.orderId), index("holds_shop_idx").on(t.shopId, t.status)]);

export const stockCommits = pgTable("stock_commits", {
  id: id(), holdId: uuid("hold_id").notNull().references(() => stockHolds.id, { onDelete: "cascade" }), assignmentId: uuid("assignment_id"), qtyMilli: milli("qty_milli").notNull(), packedAt: ts("packed_at"), createdAt: createdAt(),
}, (t) => [index("commits_hold_idx").on(t.holdId), index("commits_asg_idx").on(t.assignmentId)]);

export const stockReleases = pgTable("stock_releases", {
  id: id(), holdId: uuid("hold_id").notNull().references(() => stockHolds.id, { onDelete: "cascade" }), qtyMilli: milli("qty_milli").notNull(), reason: text("reason").$type<"not_chosen" | "expired" | "cancelled" | "replanned" | "cannot_supply">().notNull(), createdAt: createdAt(),
}, (t) => [index("releases_hold_idx").on(t.holdId)]);
