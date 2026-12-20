import { sql } from "drizzle-orm";
import { integer, timestamp, uuid } from "drizzle-orm/pg-core";
import { newId } from "@kiranaq/shared";

export const id = () => uuid("id").primaryKey().$defaultFn(() => newId());
/** UTC everywhere. */
export const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
export const createdAt = () => ts("created_at").notNull().defaultNow();
export const updatedAt = () => ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date());
export const deletedAt = () => ts("deleted_at");
/** Integer paise. */
export const paise = (name: string) => integer(name);
/** Thousandths of a selling unit. */
export const milli = (name: string) => integer(name);
export { sql };
