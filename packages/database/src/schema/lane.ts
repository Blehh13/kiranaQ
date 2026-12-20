import { bigserial, boolean, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Role } from "@kiranaq/shared";
import { createdAt, deletedAt, id, sql, ts, updatedAt } from "./_";
import { users } from "./identity";

export const lanes = pgTable("lanes", {
  id: id(), name: text("name").notNull(), area: text("area").notNull(), city: text("city").notNull(),
  lat: doublePrecision("lat").notNull(), lng: doublePrecision("lng").notNull(), hubShopId: uuid("hub_shop_id"),
  createdBy: uuid("created_by").notNull().references(() => users.id), isDemo: boolean("is_demo").notNull().default(false), demoExpiresAt: ts("demo_expires_at"),
  /** Bumped on every plan, so a device can tell stale lane state from current. */
  version: integer("version").notNull().default(0),
  createdAt: createdAt(), updatedAt: updatedAt(), deletedAt: deletedAt(),
}, (t) => [index("lanes_creator_idx").on(t.createdBy)]);

export const laneSettings = pgTable("lane_settings", {
  laneId: uuid("lane_id").primaryKey().references(() => lanes.id, { onDelete: "cascade" }),
  promiseMin: integer("promise_min").notNull().default(10), autoDispatch: boolean("auto_dispatch").notNull().default(true),
  maxOrdersPerTrip: integer("max_orders_per_trip").notNull().default(3), riderSpeedMPerMin: integer("rider_speed_m_per_min").notNull().default(250),
  proofMaxDistanceM: integer("proof_max_distance_m").notNull().default(75), updatedAt: updatedAt(),
});

export const shops = pgTable("shops", {
  id: id(), ownerId: uuid("owner_id").notNull().references(() => users.id), name: text("name").notNull(), kind: text("kind").notNull().default("general"),
  ownerName: text("owner_name").notNull(), phone: text("phone"), upiId: text("upi_id"), gstin: text("gstin"),
  verification: text("verification").$type<"unverified" | "pending" | "verified" | "rejected">().notNull().default("unverified"),
  isDemo: boolean("is_demo").notNull().default(false), createdAt: createdAt(), updatedAt: updatedAt(), deletedAt: deletedAt(),
}, (t) => [index("shops_owner_idx").on(t.ownerId)]);

export const shopLocations = pgTable("shop_locations", {
  shopId: uuid("shop_id").primaryKey().references(() => shops.id, { onDelete: "cascade" }),
  lat: doublePrecision("lat").notNull(), lng: doublePrecision("lng").notNull(), address: text("address").notNull(), updatedAt: updatedAt(),
});

export const shopBusinessHours = pgTable("shop_business_hours", {
  id: id(), shopId: uuid("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }), day: integer("day").notNull(),
  opens: text("opens").notNull().default("07:00"), closes: text("closes").notNull().default("22:00"), closed: boolean("closed").notNull().default(false),
}, (t) => [uniqueIndex("shop_hours_uq").on(t.shopId, t.day)]);

export const shopVerifications = pgTable("shop_verifications", {
  id: id(), shopId: uuid("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }), status: text("status").$type<"pending" | "verified" | "rejected">().notNull().default("pending"),
  document: text("document").notNull(), reference: text("reference").notNull(), note: text("note"), decidedBy: uuid("decided_by").references(() => users.id), decidedAt: ts("decided_at"), createdAt: createdAt(),
}, (t) => [index("shop_verif_shop_idx").on(t.shopId)]);

/** Either a shop or a person (rider, lane admin, customer) belongs to a lane. */
export const laneMembers = pgTable("lane_members", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), userId: uuid("user_id").notNull().references(() => users.id),
  role: text("role").$type<Exclude<Role, "platform_admin">>().notNull(), shopId: uuid("shop_id").references(() => shops.id), removedAt: ts("removed_at"), createdAt: createdAt(),
}, (t) => [
  uniqueIndex("lane_members_uq").on(t.laneId, t.userId, t.role, sql`coalesce(${t.shopId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
  // A shop belongs to one lane at a time.
  uniqueIndex("lane_members_shop_uq").on(t.shopId).where(sql`${t.shopId} is not null and ${t.removedAt} is null`),
  index("lane_members_user_idx").on(t.userId),
]);

export const laneInvitations = pgTable("lane_invitations", {
  id: id(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), role: text("role").$type<"shopkeeper" | "rider" | "customer">().notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id), maxUses: integer("max_uses").notNull().default(1), uses: integer("uses").notNull().default(0),
  expiresAt: ts("expires_at").notNull(), revokedAt: ts("revoked_at"), createdAt: createdAt(),
}, (t) => [index("lane_inv_lane_idx").on(t.laneId)]);

/** Feed for live updates. `audience` limits each event to the people it concerns; empty means every lane shop and admin. */
export const laneEvents = pgTable("lane_events", {
  seq: bigserial("seq", { mode: "number" }).primaryKey(), laneId: uuid("lane_id").notNull().references(() => lanes.id, { onDelete: "cascade" }), type: text("type").notNull(),
  audience: jsonb("audience").$type<string[]>().notNull().default([]), data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}), createdAt: createdAt(),
}, (t) => [index("lane_events_lane_idx").on(t.laneId, t.seq)]);
