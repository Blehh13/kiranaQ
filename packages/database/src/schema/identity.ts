import { boolean, doublePrecision, index, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { KeyBacking, Role } from "@kiranaq/shared";
import { createdAt, deletedAt, id, sql, ts, updatedAt } from "./_";

export const users = pgTable("users", {
  id: id(), email: text("email").notNull(), passwordHash: text("password_hash").notNull(), emailVerifiedAt: ts("email_verified_at"),
  isDemo: boolean("is_demo").notNull().default(false), createdAt: createdAt(), updatedAt: updatedAt(), deletedAt: deletedAt(),
}, (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`)]);

export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(), phone: text("phone"), language: text("language").notNull().default("en"),
  lat: doublePrecision("lat"), lng: doublePrecision("lng"), address: text("address"), updatedAt: updatedAt(),
});

export const userRoles = pgTable("user_roles", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), role: text("role").$type<Role>().notNull(), createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.role] })]);

export const sessions = pgTable("sessions", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** SHA-256 of the bearer token. The token itself is never stored. */
  tokenHash: text("token_hash").notNull().unique(), client: text("client").notNull().default("web"), userAgent: text("user_agent"),
  expiresAt: ts("expires_at").notNull(), lastSeenAt: ts("last_seen_at").notNull().defaultNow(), revokedAt: ts("revoked_at"), createdAt: createdAt(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const authTokens = pgTable("auth_tokens", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), kind: text("kind").$type<"verify_email" | "reset_password">().notNull(),
  tokenHash: text("token_hash").notNull().unique(), expiresAt: ts("expires_at").notNull(), usedAt: ts("used_at"), createdAt: createdAt(),
}, (t) => [index("auth_tokens_user_idx").on(t.userId)]);

/** A phone or browser that can sign messages, proofs and ledger entries. Only the public key is ever sent to us. */
export const devices = pgTable("devices", {
  id: id(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), name: text("name").notNull(), platform: text("platform").notNull(),
  publicKey: text("public_key").notNull().unique(), keyBacking: text("key_backing").$type<KeyBacking>().notNull().default("software"),
  attestationChain: jsonb("attestation_chain").$type<string[]>(), pushToken: text("push_token"),
  revokedAt: ts("revoked_at"), lastSeenAt: ts("last_seen_at").notNull().defaultNow(), createdAt: createdAt(),
}, (t) => [index("devices_user_idx").on(t.userId)]);
