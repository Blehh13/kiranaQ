/** Makes an existing account a platform admin: `pnpm admin you@example.com`. There is no way to do this from the app. */
import { eq, schema as s, sql } from "@kiranaq/database";
import { createApp } from "../src/index";
const email = process.argv[2]?.toLowerCase();
if (!email) { console.error("Give the account's email address."); process.exit(1); }
const app = await createApp(), u = (await app.db.select({ id: s.users.id }).from(s.users).where(eq(sql`lower(${s.users.email})`, email)))[0];
if (u) await app.db.insert(s.userRoles).values({ userId: u.id, role: "platform_admin" }).onConflictDoNothing();
console.log(u ? `${email} is now a platform admin.` : "No account uses that email. Register first, then run this again.");
await app.close(); process.exit(u ? 0 : 1);
