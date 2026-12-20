import { and, asc, desc, eq, inArray, isNull, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { STARTER_CATALOGUE } from "@kiranaq/ai-core";
import { signingMessage } from "@kiranaq/ledger";
import { AppError, hmacHex, keyPairFromSeed, newId, proofMessage, randomToken, signEs256, verifyProof, type ProofBundle, type Role } from "@kiranaq/shared";
import { addMinutes, one, tx, type AuthedCtx, type Ctx } from "./context";
import { createUser, hashPassword, meView, openSession } from "./auth";
import { addMember, createLaneFor, createShopFor } from "./lanes";
import { stockProduct } from "./inventory";
import { complete, getProof, pack, pickup, startTrip } from "./delivery";
import { confirmSettlement, markPaid, netLane, settlementIntent, sign, verifyLedger } from "./money";
import { create, parse } from "./orders";
import { assignmentViews, getPlan, planLane } from "./plan";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
export const DEMO_AREA = { area: "Malleshwaram", city: "Bengaluru", lat: 13.0031, lng: 77.5703 };

/* The cast. Invented people and shops; the streets are real, the pins are approximate. */
interface Person { name: string; role: Role; language: string; lat?: number; lng?: number; address?: string; shop?: { name: string; kind: string; lat: number; lng: number; address: string; stock: [sku: string, qty: number][] } }
export const CAST: Record<string, Person> = {
  sharma: { name: "Ramesh Sharma", role: "shopkeeper", language: "hi", shop: { name: "Sharma General", kind: "general", lat: 13.00312, lng: 77.57031, address: "8th Cross, Malleshwaram", stock: [["maggi_4pk", 24], ["parle_g", 60], ["good_day_200g", 18], ["lays_magic_masala", 30], ["tea_250g", 12], ["coffee_200g", 8], ["surf_1kg", 10], ["vim_bar", 20], ["harpic_500ml", 6], ["matchbox", 50], ["dettol_soap", 16], ["colgate_100g", 14], ["salt_1kg", 20], ["sugar_loose", 25], ["atta_5kg", 8], ["sunflower_oil_1l", 12], ["haldiram_bhujia", 1]] } },
  lakshmi: { name: "Lakshmi Rao", role: "shopkeeper", language: "kn", shop: { name: "Lakshmi Provisions", kind: "provisions", lat: 13.00398, lng: 77.57072, address: "Margosa Road, Malleshwaram", stock: [["amul_taaza_500ml", 40], ["nandini_curd_500g", 22], ["amul_butter_100g", 12], ["amul_cheese_200g", 6], ["paneer_200g", 9], ["eggs_loose", 120], ["rice_sona_loose", 60], ["toor_dal_loose", 18], ["poha_500g", 14], ["sugar_loose", 20], ["salt_1kg", 10], ["tea_250g", 2]] } },
  ganesh: { name: "Ganesh Gowda", role: "shopkeeper", language: "kn", shop: { name: "Ganesh Fruits", kind: "produce", lat: 13.00255, lng: 77.57118, address: "8th Cross market, Malleshwaram", stock: [["tomato_loose", 18], ["onion_loose", 30], ["potato_loose", 28], ["banana_loose", 14], ["apple_loose", 9], ["chilli_loose", 3], ["coriander_bunch", 25], ["lemon_loose", 60], ["ginger_loose", 2]] } },
  anand: { name: "Anand Shetty", role: "shopkeeper", language: "en", shop: { name: "Anand Bakery", kind: "bakery", lat: 13.00421, lng: 77.56979, address: "Sampige Road, Malleshwaram", stock: [["bread_400g", 20], ["pav_6", 16], ["rusk_200g", 10], ["good_day_200g", 8], ["eggs_loose", 48], ["coke_750ml", 18], ["water_1l", 36], ["amul_butter_100g", 3]] } },
  imran: { name: "Imran Khan", role: "rider", language: "hi" }, suresh: { name: "Suresh Kumar", role: "rider", language: "kn" },
  priya: { name: "Priya Nair", role: "customer", language: "en", lat: 13.00468, lng: 77.5718, address: "14, 11th Cross, Malleshwaram" },
  rahul: { name: "Rahul Mehta", role: "customer", language: "hi", lat: 13.0051, lng: 77.57135, address: "3, 12th Cross, Malleshwaram" },
  neha: { name: "Neha Hegde", role: "customer", language: "kn", lat: 13.0016, lng: 77.5695, address: "22, 5th Cross, Malleshwaram" },
};

interface Made { laneId: string; people: Record<string, string>; shops: Record<string, string> }
/** Builds the Malleshwaram lane through the same services real shops use. */
export async function createDemoLane(ctx: Ctx, o: { expiresAt?: Date; email: (key: string) => string; passwordHash: string; name?: string }): Promise<Made> {
  return tx(ctx, async (c) => {
    const people: Made["people"] = {}, shops: Made["shops"] = {};
    for (const [key, p] of Object.entries(CAST)) people[key] = await createUser(c, { email: o.email(key), password: "", passwordHash: o.passwordHash, name: p.name, roles: [p.role], language: p.language, isDemo: true, verified: true, address: p.address, lat: p.lat, lng: p.lng });
    const prods = await c.db.select({ id: s.products.id, sku: s.products.sku }).from(s.products).where(inArray(s.products.sku, STARTER_CATALOGUE.map((p) => p.sku)));
    for (const [key, p] of Object.entries(CAST)) if (p.shop) {
      const { stock, ...b } = p.shop;
      // The UPI handle does not exist, so a demo link can never move money.
      const id = shops[key] = await createShopFor(c, people[key]!, { ...b, ownerName: p.name, upiId: `${key}.demo@kiranaqdemo` }, { isDemo: true, verification: "verified" });
      for (const [sku, qty] of stock) {
        const q = STARTER_CATALOGUE.find((x) => x.sku === sku)!;
        await stockProduct(c, { shopId: id, productId: prods.find((x) => x.sku === sku)!.id, pricePaise: q.pricePaise, costPaise: Math.round(q.pricePaise * 0.88), lowStockMilli: q.unit === "kg" ? 3000 : 5000, openingMilli: qty * 1000, userId: people[key] });
      }
    }
    const laneId = await createLaneFor(c, { name: o.name ?? "Malleshwaram lane (demo)", ...DEMO_AREA, shopId: shops.sharma!, ownerId: people.sharma!, isDemo: true, demoExpiresAt: o.expiresAt });
    for (const [key, p] of Object.entries(CAST)) if (key !== "sharma") await addMember(c, { laneId, userId: people[key]!, role: p.role as "shopkeeper" | "rider" | "customer", shopId: shops[key] });
    for (const key of ["imran", "suresh"]) {
      const r = one(await c.db.update(s.riders).set({ vehicle: key === "imran" ? "scooter" : "bike", lat: DEMO_AREA.lat, lng: DEMO_AREA.lng, locationAt: c.now() }).where(eq(s.riders.userId, people[key]!)).returning());
      await c.db.update(s.riderAvailability).set({ available: true, since: c.now() }).where(eq(s.riderAvailability.riderId, r.id));
    }
    return { laneId, people, shops };
  });
}
export async function deleteDemoLane(ctx: Ctx, laneId: string) {
  await tx(ctx, async (c) => {
    const lane = (await c.db.select().from(s.lanes).where(and(eq(s.lanes.id, laneId), eq(s.lanes.isDemo, true))))[0];
    if (!lane) return; // never delete a real lane
    const users = (await c.db.select({ id: s.users.id }).from(s.laneMembers).innerJoin(s.users, and(eq(s.users.id, s.laneMembers.userId), eq(s.users.isDemo, true))).where(eq(s.laneMembers.laneId, laneId))).map((u) => u.id);
    await c.db.delete(s.settlements).where(eq(s.settlements.laneId, laneId));
    await c.db.delete(s.ledgerEntries).where(eq(s.ledgerEntries.laneId, laneId));
    const orders = c.db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.laneId, laneId));
    await c.db.delete(s.deliveryDisputes).where(inArray(s.deliveryDisputes.orderId, orders));
    await c.db.delete(s.deliveryProofs).where(eq(s.deliveryProofs.laneId, laneId));
    await c.db.delete(s.riderAssignments).where(eq(s.riderAssignments.laneId, laneId));
    await c.db.delete(s.dispatchPlans).where(eq(s.dispatchPlans.laneId, laneId));
    await c.db.delete(s.orderEnvelopes).where(eq(s.orderEnvelopes.laneId, laneId));
    await c.db.delete(s.orders).where(eq(s.orders.laneId, laneId));
    await c.db.delete(s.lanes).where(eq(s.lanes.id, laneId));
    if (users.length) {
      const shops = c.db.select({ id: s.shops.id }).from(s.shops).where(inArray(s.shops.ownerId, users));
      await c.db.delete(s.products).where(inArray(s.products.ownerShopId, shops));
      await c.db.delete(s.shops).where(inArray(s.shops.ownerId, users));
      await c.db.delete(s.users).where(inArray(s.users.id, users));
    }
    await c.db.delete(s.appSettings).where(eq(s.appSettings.key, `demo:${laneId}`));
  });
}

/* Simulated people */
export async function actAs(ctx: Ctx, userId: string): Promise<AuthedCtx> {
  const u = one(await ctx.db.select().from(s.users).where(and(eq(s.users.id, userId), eq(s.users.isDemo, true)))), roles = (await ctx.db.select({ r: s.userRoles.role }).from(s.userRoles).where(eq(s.userRoles.userId, userId))).map((x) => x.r);
  return { ...ctx, user: { id: u.id, email: u.email, roles, isDemo: true }, sessionId: null };
}
/** The server holds these keys, so they are registered as "simulated" and every check and screen says so. */
async function simulatedKey(ctx: AuthedCtx) {
  const pair = keyPairFromSeed(hmacHex(ctx.env.authSecret, `demo-key:${ctx.user.id}`));
  const d = (await ctx.db.insert(s.devices).values({ userId: ctx.user.id, name: "Simulated phone", platform: "demo", publicKey: pair.publicKey, keyBacking: "simulated" }).onConflictDoNothing().returning())[0] ?? one(await ctx.db.select().from(s.devices).where(eq(s.devices.publicKey, pair.publicKey)));
  return { deviceId: d.id, sign: (m: string) => signEs256(m, pair.privateKey) };
}
export async function simulatedDelivery(rider: AuthedCtx, stopId: string) {
  const st = one(await rider.db.select().from(s.routeStops).where(eq(s.routeStops.id, stopId))), r = one(await rider.db.select().from(s.riders).where(eq(s.riders.userId, rider.user.id))), key = await simulatedKey(rider);
  const bundle: ProofBundle = { v: 1, order_id: st.orderId!, rider_id: r.id, timestamp: rider.now().toISOString(), gps: { latitude: Math.round((st.lat + 0.00006) * 1e6) / 1e6, longitude: st.lng, accuracy: 8 }, photo_sha256: null, gyro_trace_sha256: null, app_build: "demo", simulated: true };
  return complete(rider, { params: { stopId }, body: { bundle, signature: key.sign(proofMessage(bundle)), deviceId: key.deviceId } });
}
export async function simulatedLedgerSign(shop: AuthedCtx, shopId: string, entry: { id: string; hash: string }) { const key = await simulatedKey(shop); return sign(shop, { params: { id: entry.id }, body: { shopId, signature: key.sign(signingMessage(entry.hash)), deviceId: key.deviceId } }); }

/* The walkthrough */
interface State extends Made { step: number; results: { ms: number; detail: unknown }[]; orders: Record<string, string> }
interface Env { ctx: Ctx; st: State; as: (key: string) => Promise<AuthedCtx>; names: Map<string, string> }
const MESSAGES: Record<string, { text: string; channel: "voice" | "text" | "share"; takenBy?: string }> = {
  priya: { text: "Bhaiya do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar bhej do", channel: "voice" },
  rahul: { text: "1 bread, 1 parle g and 6 eggs", channel: "text", takenBy: "lakshmi" },
  neha: { text: "onderadu haalu, ondu bread mattu ardha kg eerulli", channel: "share" },
};
async function order(e: Env, key: string) {
  const c = await e.as(key), p = CAST[key]!, read = await parse(c, { params: {}, query: undefined, body: { laneId: e.st.laneId, text: MESSAGES[key]!.text, channel: MESSAGES[key]!.channel, useAi: false } });
  return { c, p, read };
}
async function place(e: Env, key: string) {
  const { c, p, read } = await order(e, key), items = read.lines.flatMap((l) => (l.match && l.qtyMilli ? [{ productId: l.match.productId, qtyMilli: l.qtyMilli }] : []));
  const o = await create(c, { params: {}, query: undefined, body: { laneId: e.st.laneId, originShopId: e.st.shops[MESSAGES[key]!.takenBy ?? "sharma"], items, drop: { lat: p.lat!, lng: p.lng!, address: p.address! }, channel: MESSAGES[key]!.channel, envelopeId: read.envelopeId ?? undefined } });
  e.st.orders[key] = o.id;
  return o;
}
const autoDispatch = (e: Env, on: boolean) => e.ctx.db.update(s.laneSettings).set({ autoDispatch: on }).where(eq(s.laneSettings.laneId, e.st.laneId));
const trips = (e: Env, statuses: ("assigned" | "started" | "completed")[]) => assignmentViews(e.ctx, { laneId: e.st.laneId, statuses }, { showCustomers: true });
const riderKey = (name: string) => (name.startsWith("Imran") ? "imran" : "suresh");
const shopKey = (e: Env, id: string) => Object.keys(e.st.shops).find((k) => e.st.shops[k] === id)!;
const priyaOrder = (e: Env) => { const id = e.st.orders.priya; if (!id) throw new AppError("conflict", "Run the earlier steps first."); return id; };

const STEPS: { id: string; title: string; actor: string; run: (e: Env) => Promise<unknown> }[] = [
  { id: "speak", title: "Priya sends a voice order in Hinglish", actor: "Priya", run: async (e) => { const { read } = await order(e, "priya"); return { text: MESSAGES.priya!.text, lang: read.lang, parser: read.parser, parseMs: read.ms, needsReview: read.needsReview, lines: read.lines.map((l) => ({ heard: l.text, product: l.match?.name ?? null, qtyMilli: l.qtyMilli, unit: l.unit, confidence: l.confidence })) }; } },
  { id: "confirm", title: "She checks the basket and confirms", actor: "Priya", run: async (e) => { await autoDispatch(e, false); const o = await place(e, "priya"); return { code: o.code, totalPaise: o.totalPaise, needsPooling: o.needsPooling, items: o.items.map((i) => ({ name: i.name, qtyMilli: i.qtyMilli, unit: i.unit, totalPaise: i.totalPaise })) }; } },
  { id: "query", title: "The lane asks each shop what it can spare", actor: "Lane hub", run: async (e) => {
    const q = one(await e.ctx.db.select().from(s.stockQueries).where(eq(s.stockQueries.orderId, priyaOrder(e))).orderBy(desc(s.stockQueries.createdAt)).limit(1)), offers = await e.ctx.db.select().from(s.stockOffers).where(eq(s.stockOffers.queryId, q.id));
    const prods = await e.ctx.db.select().from(s.products).where(inArray(s.products.id, q.items.map((i) => i.productId))), p = (id: string) => prods.find((x) => x.id === id)!;
    return { asked: q.items.map((i) => ({ name: p(i.productId).name, qtyMilli: i.qtyMilli, unit: p(i.productId).unit })), shops: Object.entries(e.st.shops).map(([k, id]) => ({ shop: CAST[k]!.shop!.name, offers: (offers.find((o) => o.shopId === id)?.items ?? []).map((i) => ({ name: p(i.productId).name, qtyMilli: i.qtyMilli, unit: p(i.productId).unit })) })), note: "An offer is capped at what was asked for, so shelf counts stay private." };
  } },
  { id: "hold", title: "Offered stock is held for three minutes", actor: "Shops", run: async (e) => {
    const rows = await e.ctx.db.select({ h: s.stockHolds, name: s.products.name, unit: s.products.unit, shop: s.shops.name }).from(s.stockHolds).innerJoin(s.products, eq(s.products.id, s.stockHolds.productId)).innerJoin(s.shops, eq(s.shops.id, s.stockHolds.shopId)).where(eq(s.stockHolds.orderId, priyaOrder(e))).orderBy(asc(s.stockHolds.createdAt));
    return { holds: rows.map((r) => ({ shop: r.shop, name: r.name, unit: r.unit, qtyMilli: r.h.qtyMilli, status: r.h.status, expiresAt: r.h.expiresAt.toISOString() })) };
  } },
  { id: "rush", title: "Rahul and Neha order too", actor: "Rahul, Neha", run: async (e) => { const out = []; for (const k of ["rahul", "neha"]) { const o = await place(e, k); out.push({ customer: CAST[k]!.name, text: MESSAGES[k]!.text, code: o.code, status: o.status, items: o.items.length, totalPaise: o.totalPaise }); } return { orders: out }; } },
  { id: "plan", title: "The optimiser plans every order together", actor: "Dispatch engine", run: async (e) => {
    const id = await planLane(e.ctx, e.st.laneId, "demo"); await autoDispatch(e, true);
    const plan = id ?? one(await e.ctx.db.select({ id: s.dispatchPlans.id }).from(s.dispatchPlans).where(eq(s.dispatchPlans.laneId, e.st.laneId)).orderBy(desc(s.dispatchPlans.createdAt)).limit(1)).id;
    const v = await getPlan(await e.as("sharma"), { params: { id: plan }, query: undefined, body: undefined });
    return { planId: v.id, orders: v.orders, trips: v.trips, tripsSaved: v.tripsSaved, strategies: v.strategies, assignments: v.assignments.map((a) => ({ rider: a.riderName, orders: a.orderCodes, shops: a.stops.filter((x) => x.kind === "pickup").map((x) => x.title), costMin: a.costMin })) };
  } },
  { id: "pack", title: "Each shop packs its own pick list", actor: "Shops", run: async (e) => {
    const out = [];
    for (const t of await trips(e, ["assigned", "started"])) for (const st of t.stops) if (st.kind === "pickup" && !st.doneAt) {
      const k = shopKey(e, st.shopId!);
      await pack(await e.as(k), { params: { id: st.shopId!, assignmentId: t.id }, query: undefined, body: undefined });
      out.push({ shop: st.title, rider: t.riderName, lines: st.lines.map((l) => ({ name: l.name, qtyMilli: l.qtyMilli, unit: l.unit, order: l.orderCode })) });
    }
    return { packed: out };
  } },
  { id: "start", title: "Riders set off", actor: "Riders", run: async (e) => { const out = []; for (const t of await trips(e, ["assigned"])) { try { await startTrip(await e.as(riderKey(t.riderName)), { params: { assignmentId: t.id } }); out.push({ rider: t.riderName, stops: t.stops.map((x) => ({ kind: x.kind, title: x.title })) }); } catch (x) { if (!(x instanceof AppError)) throw x; } } return { trips: out }; } },
  { id: "pickup", title: "Goods change hands and the ledger records who owes whom", actor: "Riders", run: async (e) => {
    for (const t of await trips(e, ["started"])) for (const st of t.stops) if (st.kind === "pickup" && !st.doneAt) await pickup(await e.as(riderKey(t.riderName)), { params: { stopId: st.id } });
    const rows = await e.ctx.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.laneId, e.st.laneId)).orderBy(asc(s.ledgerEntries.sequence));
    return { entries: rows.map((r) => ({ sequence: r.sequence, from: e.names.get(r.fromShopId), to: e.names.get(r.toShopId), sku: r.sku, amountPaise: r.amountPaise, hash: r.hash, previousHash: r.previousHash })) };
  } },
  { id: "deliver", title: "Each delivery is signed at the door", actor: "Riders", run: async (e) => {
    const out = [];
    for (const t of await trips(e, ["started"])) for (const st of t.stops) if (st.kind === "drop" && !st.doneAt) { const r = await simulatedDelivery(await e.as(riderKey(t.riderName)), st.id); out.push({ order: r.proof.orderCode, rider: t.riderName, proofId: r.proof.id, status: r.proof.status, distanceM: r.proof.distanceM }); }
    return { proofs: out };
  } },
  { id: "verify", title: "Priya checks the proof. One changed digit breaks it", actor: "Priya", run: async (e) => {
    const p = one(await e.ctx.db.select({ id: s.deliveryProofs.id }).from(s.deliveryProofs).where(eq(s.deliveryProofs.orderId, priyaOrder(e))), "The proof"), v = await getProof(await e.as("priya"), { params: { id: p.id }, query: undefined, body: undefined });
    const forged = { ...v.bundle, timestamp: new Date(Date.parse(v.bundle.timestamp) - 600_000).toISOString() };
    const t = verifyProof({ bundle: forged, signature: v.signature, publicKey: v.publicKey, storedHash: v.bundleHash, keyBacking: "simulated" });
    return { proofId: v.id, verifyUrl: v.verifyUrl, status: v.status, checks: v.checks, bundleHash: v.bundleHash, tampered: { change: "Capture time moved back 10 minutes", status: t.status, checks: t.checks.filter((x) => x.ok === false) } };
  } },
  { id: "sign", title: "Both shops sign each entry", actor: "Shops", run: async (e) => {
    const rows = await e.ctx.db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.laneId, e.st.laneId), eq(s.ledgerEntries.status, "pending"))).orderBy(asc(s.ledgerEntries.sequence));
    for (const r of rows) for (const id of [r.fromShopId, r.toShopId]) await simulatedLedgerSign(await e.as(shopKey(e, id)), id, r);
    return { signed: rows.length, chain: await verifyLedger(await e.as("sharma"), { params: {}, query: { laneId: e.st.laneId }, body: undefined }) };
  } },
  { id: "net", title: "Nightly netting turns entries into one transfer per pair", actor: "Lane", run: async (e) => {
    const n = await netLane(e.ctx, e.st.laneId), rows = await e.ctx.db.select().from(s.settlements).where(eq(s.settlements.laneId, e.st.laneId)).orderBy(asc(s.settlements.createdAt)), links = [];
    for (const r of rows) if (r.status !== "settled") { const i = await settlementIntent(await e.as(shopKey(e, r.fromShopId)), { params: { id: r.id }, query: undefined, body: undefined }); links.push({ from: e.names.get(r.fromShopId), to: e.names.get(r.toShopId), amountPaise: r.amountPaise, entries: r.entryCount, uri: i.uri, status: "intent_opened" }); }
    return { ...n, transfers: links, note: "A UPI link is not a payment. Nothing is settled yet." };
  } },
  { id: "settle", title: "The payer records a reference, the payee confirms receipt", actor: "Shops", run: async (e) => {
    const rows = await e.ctx.db.select().from(s.settlements).where(eq(s.settlements.laneId, e.st.laneId)), out = [];
    for (const r of rows) {
      if (r.status !== "settled") { await markPaid(await e.as(shopKey(e, r.fromShopId)), { params: { id: r.id }, query: undefined, body: { reference: "SIMULATED" } }); await confirmSettlement(await e.as(shopKey(e, r.toShopId)), { params: { id: r.id }, query: undefined, body: { received: true } }); }
      out.push({ from: e.names.get(r.fromShopId), to: e.names.get(r.toShopId), amountPaise: r.amountPaise, status: "settled" });
    }
    return { settled: out, chain: await verifyLedger(await e.as("sharma"), { params: {}, query: { laneId: e.st.laneId }, body: undefined }), note: "Simulated. No money moved." };
  } },
];

const key = (id: string) => `demo:${id}`;
async function load(ctx: Ctx, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError("not_found", "That demo has ended. Start a new one.");
  const lane = (await ctx.db.select().from(s.lanes).where(and(eq(s.lanes.id, id), isNull(s.lanes.deletedAt))))[0], row = (await ctx.db.select().from(s.appSettings).where(eq(s.appSettings.key, key(id))))[0];
  if (!lane?.isDemo || !lane.demoExpiresAt || lane.demoExpiresAt < ctx.now() || !row) throw new AppError("not_found", "That demo has ended. Start a new one.");
  return { st: row.value as State, expiresAt: lane.demoExpiresAt };
}
const view = (st: State, expiresAt: Date): View<"DemoState"> => ({
  sandboxId: st.laneId, laneId: st.laneId, step: st.step, expiresAt: expiresAt.toISOString(),
  steps: STEPS.map((x, i) => ({ id: x.id, title: x.title, actor: x.actor, done: i < st.step, ms: st.results[i]?.ms ?? null, detail: st.results[i]?.detail ?? null })),
  personas: Object.entries(CAST).map(([k, p]) => ({ key: k, name: p.name, role: p.role, shop: p.shop?.name ?? null })),
});
let unusable: Promise<string> | undefined;
export async function startDemo(ctx: Ctx) {
  if (!ctx.env.demo) throw new AppError("not_configured", "Demo mode is switched off on this server.");
  const tag = newId().slice(-12), expiresAt = addMinutes(ctx.now(), 24 * 60);
  // No one can sign in with a password: the hash is of a random value that is thrown away.
  const made = await createDemoLane(ctx, { expiresAt, email: (k) => `${k}.${tag}@demo.kiranaq.invalid`, passwordHash: await (unusable ??= hashPassword(randomToken())) });
  const st: State = { ...made, step: 0, results: [], orders: {} };
  await ctx.db.insert(s.appSettings).values({ key: key(made.laneId), value: st });
  return view(st, expiresAt);
}
export async function demoState(ctx: Ctx, { params }: H<"demo.state">) { const { st, expiresAt } = await load(ctx, params.id); return view(st, expiresAt); }
export async function demoStep(ctx: Ctx, { params }: H<"demo.step">) {
  const { st, expiresAt } = await load(ctx, params.id), step = STEPS[st.step];
  if (!step) return view(st, expiresAt);
  // Claim the step so a double tap cannot run it twice.
  const claimed = await ctx.db.update(s.appSettings).set({ value: { ...st, step: -1 } }).where(and(eq(s.appSettings.key, key(params.id)), sql`(${s.appSettings.value} ->> 'step')::int = ${st.step}`)).returning({ key: s.appSettings.key });
  if (!claimed.length) throw new AppError("conflict", "That step is already running.");
  const at = st.step;
  try {
    const actors = new Map<string, AuthedCtx>(), t0 = performance.now();
    const e: Env = { ctx, st, names: new Map(Object.entries(st.shops).map(([k, id]) => [id, CAST[k]!.shop!.name])), as: async (k) => { const a = actors.get(k) ?? (await actAs(ctx, st.people[k]!)); actors.set(k, a); return a; } };
    const detail = await step.run(e);
    st.results[at] = { ms: performance.now() - t0, detail }; st.step = at + 1;
  } finally { st.step = st.step === -1 ? at : st.step; await ctx.db.update(s.appSettings).set({ value: st }).where(eq(s.appSettings.key, key(params.id))); }
  return view(st, expiresAt);
}
export async function demoPersona(ctx: Ctx, { params, body }: H<"demo.persona">, ua: string | null) {
  const { st } = await load(ctx, params.id), id = st.people[body.key];
  if (!id) throw new AppError("not_found", "That person is not in this demo.");
  return { me: await meView(ctx, id), token: await openSession(ctx, id, body.client, ua), devLink: null };
}
