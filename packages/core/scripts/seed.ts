/**
 * Adds a lasting demo lane you can sign in to, with two weeks of history.
 * The history is not invented rows: every order goes through the real services, on a clock that runs fast.
 *   pnpm db:seed              add the lane (stop the dev server first if you use the embedded database)
 *   pnpm db:seed --reset      remove it and make it again
 *   pnpm db:seed --days 0     no history
 */
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNull, schema as s } from "@kiranaq/database";
import { actAs, CAST, createApp, createDemoLane, deleteDemoLane, hashPassword, newCtx, simulatedDelivery, simulatedLedgerSign } from "../src/index";
import { parse, create } from "../src/orders";
import { pack, pickup, startTrip } from "../src/delivery";
import { confirmSettlement, markPaid, netLane } from "../src/money";
import { assignmentViews } from "../src/plan";
import { adjust, inventoryItems } from "../src/inventory";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : (process.argv[i + 1] ?? ""); };
const days = Number(arg("days") ?? 14), DAY = 86_400_000, clock = { at: Date.now() };
const app = await createApp({ now: () => new Date(clock.at), settings: { push: null, mail: null, ai: null }, migrate: true }), ctx = newCtx(app);
if (process.env.NODE_ENV === "production" && !process.argv.includes("--yes")) { console.error("This adds demo accounts to a production database. Add --yes if you mean it."); process.exit(1); }

const EMAIL = (k: string) => `${k}@demo.kiranaq.local`;
const old = (await ctx.db.select({ lane: s.laneMembers.laneId }).from(s.laneMembers).innerJoin(s.users, eq(s.users.id, s.laneMembers.userId)).where(eq(s.users.email, EMAIL("sharma"))))[0];
if (old && !process.argv.includes("--reset")) { console.log("The demo lane is already here. Use --reset to make it again."); await app.close(); process.exit(0); }
if (old) await deleteDemoLane(ctx, old.lane);

const password = process.env.SEED_PASSWORD || randomBytes(6).toString("hex");
let r = 20261220; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2 ** 32; }, pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
const ist = (d: number, h: number, m: number) => Date.parse(new Date(Date.now() + 5.5 * 3_600_000 - d * DAY).toISOString().slice(0, 10) + "T00:00:00Z") - 5.5 * 3_600_000 + (h * 60 + m) * 60_000;
clock.at = days ? ist(days, 8, 0) : Date.now();
const made = await createDemoLane(ctx, { email: EMAIL, passwordHash: await hashPassword(password) }), as = (k: string) => actAs(ctx, made.people[k]!);
const shopKey = (id: string) => Object.keys(made.shops).find((k) => made.shops[k] === id)!;

const TALK = ["2 amul taaza aur 1 bread", "ek maggi 4-pack, aadha kilo tamatar", "1 kg onion, 1 kg potato and 6 eggs", "dahi ek, doodh do packet", "haalu eradu, bread ondu", "1 tea, 2 parle g, 1 kg sugar", "half kg tomato, 1 coriander, 4 lemons", "surf excel 1, vim bar 2", "1 pav, 1 butter, 500 g onion", "ek kilo chawal aur aadha kilo toor dal", "2 coke aur 1 lays", "6 eggs and bread", "1 paneer, 1 curd, half kg tomato", "banana 1 kg, apple half kg"];
let placed = 0;
for (let d = days; d >= 1; d--) {
  for (const k of Object.keys(made.shops)) { const me = await as(k); clock.at = ist(d, 8, 30); for (const i of await inventoryItems(me, { shopId: made.shops[k]! })) if (i.low) await adjust(me, { params: { id: i.id }, body: { deltaMilli: i.product.unit === "kg" ? 12_000 : 20_000, reason: "restock" } }); }
  const rushes = 2 + Math.floor(rnd() * 2), slots = [9, 12, 17, 19].sort(() => rnd() - 0.5).slice(0, rushes).sort((a, b) => a - b);
  for (const h of slots) {
    clock.at = ist(d, h, Math.floor(rnd() * 50));
    const who = ["priya", "rahul", "neha"].sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * 3));
    for (const k of who) {
      const c = await as(k), p = CAST[k]!, read = await parse(c, { params: {}, query: undefined, body: { laneId: made.laneId, text: pick(TALK), channel: pick(["voice", "text", "share"] as const), useAi: false } });
      const items = read.lines.flatMap((l) => (l.match && l.qtyMilli && !l.review ? [{ productId: l.match.productId, qtyMilli: l.qtyMilli }] : []));
      if (items.length) { await create(c, { params: {}, query: undefined, body: { laneId: made.laneId, originShopId: made.shops[pick(["sharma", "sharma", "lakshmi", "anand", "ganesh"])], items, envelopeId: read.envelopeId ?? undefined, channel: "app", drop: { lat: p.lat!, lng: p.lng!, address: p.address! } } }); placed++; }
      clock.at += 20_000 + rnd() * 60_000;
    }
    const start = clock.at;
    for (const t of await assignmentViews(ctx, { laneId: made.laneId, statuses: ["assigned"] }, { showCustomers: true })) {
      const rider = await as(t.riderName.startsWith("Imran") ? "imran" : "suresh"), drag = rnd() < 0.18 ? 1.6 : 0.9 + rnd() * 0.3, at = (iso: string) => start + Math.max(0.2, (Date.parse(iso) - start) / 60_000) * drag * 60_000;
      for (const st of t.stops) if (st.kind === "pickup") { clock.at = start + 5_000; await pack(await as(shopKey(st.shopId!)), { params: { id: st.shopId!, assignmentId: t.id }, query: undefined, body: undefined }); }
      clock.at = start + 15_000; await startTrip(rider, { params: { assignmentId: t.id } });
      for (const st of t.stops) { clock.at = at(st.etaAt); if (st.kind === "pickup") await pickup(rider, { params: { stopId: st.id } }); else await simulatedDelivery(rider, st.id); }
    }
  }
  clock.at = ist(d, 21, 30);
  for (const e of await ctx.db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.laneId, made.laneId), eq(s.ledgerEntries.status, "pending")))) {
    if (d === 1 && rnd() < 0.6) continue; // leave some for you to sign
    for (const id of [e.fromShopId, e.toShopId]) await simulatedLedgerSign(await as(shopKey(id)), id, e);
  }
  clock.at = ist(d, 22, 15); await netLane(ctx, made.laneId);
  if (d > 1) for (const st of await ctx.db.select().from(s.settlements).where(and(eq(s.settlements.laneId, made.laneId), isNull(s.settlements.settledAt)))) { clock.at += 60_000; await markPaid(await as(shopKey(st.fromShopId)), { params: { id: st.id }, query: undefined, body: { reference: "SIMULATED" } }); await confirmSettlement(await as(shopKey(st.toShopId)), { params: { id: st.id }, query: undefined, body: { received: true } }); }
}
clock.at = Date.now();
await ctx.db.update(s.riders).set({ lat: 13.0031, lng: 77.5703, locationAt: new Date() }).where(inArray(s.riders.userId, [made.people.imran!, made.people.suresh!]));
await ctx.db.update(s.notifications).set({ readAt: new Date() }).where(inArray(s.notifications.userId, Object.values(made.people)));
console.log(`\nDemo lane ready: ${placed} simulated orders over ${days} days.\nPassword for every account: ${password}\n`);
for (const [k, p] of Object.entries(CAST)) console.log(`  ${EMAIL(k).padEnd(32)} ${p.name}, ${p.role}${p.shop ? ` at ${p.shop.name}` : ""}`);
await app.close();
