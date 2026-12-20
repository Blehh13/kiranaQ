import { z } from "zod";

export const ROLES = ["platform_admin", "lane_admin", "shopkeeper", "rider", "customer"] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

/** Roles a person may give themselves. Admin roles are granted (platform) or earned by creating a lane. */
export const SELF_SERVE_ROLES = ["shopkeeper", "rider", "customer"] as const;

export const UNITS = ["packet", "pack", "bottle", "unit", "kg", "litre"] as const;
export const Unit = z.enum(UNITS);
export type Unit = z.infer<typeof Unit>;
export const isLoose = (u: Unit) => u === "kg" || u === "litre";

/**
 * draft        parsed, waiting for the customer to confirm
 * needs_action the lane cannot supply every line; the customer decides
 * held         stock is held, waiting for the optimiser
 * planned      assigned to a rider who has not left
 * picking      the rider has started the trip
 * on_the_way   every pickup is done
 */
export const ORDER_STATUSES = ["needs_action", "held", "planned", "picking", "on_the_way", "delivered", "cancelled"] as const;
export const OrderStatus = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatus>;
export const OPEN_ORDER_STATUSES: OrderStatus[] = ["needs_action", "held", "planned", "picking", "on_the_way"];

export const CHANNELS = ["app", "text", "voice", "share", "counter", "ondc"] as const;
export const Channel = z.enum(CHANNELS);
export type Channel = z.infer<typeof Channel>;

export const LANGS = ["en", "hi", "kn", "hi-en", "kn-en", "mixed"] as const;
export const Lang = z.enum(LANGS);
export type Lang = z.infer<typeof Lang>;

export const HoldStatus = z.enum(["active", "committed", "consumed", "released", "expired"]);
export type HoldStatus = z.infer<typeof HoldStatus>;

export const AssignmentStatus = z.enum(["assigned", "started", "completed", "superseded", "cancelled"]);
export type AssignmentStatus = z.infer<typeof AssignmentStatus>;

/**
 * Who vouches for a signing key. `hardware_reported` means the device says the key lives in Android
 * Keystore/StrongBox; the server has not validated the attestation chain, so the UI must not say "attested".
 */
export const KeyBacking = z.enum(["hardware_attested", "hardware_reported", "software", "simulated"]);
export type KeyBacking = z.infer<typeof KeyBacking>;

export const LedgerStatus = z.enum(["pending", "confirmed", "disputed", "settled", "void"]);
export type LedgerStatus = z.infer<typeof LedgerStatus>;

export const SettlementStatus = z.enum(["open", "intent_opened", "payer_marked_paid", "settled", "disputed"]);
export type SettlementStatus = z.infer<typeof SettlementStatus>;
