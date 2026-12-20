import { and, asc, desc, eq, inArray, lt, notInArray, or, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { AppError, lineTotalPaise } from "@kiranaq/shared";
import { entryHash, GENESIS_HASH, netPairwise, upiIntent, verifyChain, verifyEntrySignature, type LedgerRecord } from "@kiranaq/ledger";
import { emit, laneAccess, myShopIds, notify, one, requireLaneAdmin, shopOwners, tx, type AuthedCtx, type Ctx, lockLane } from "./context";
import { trustedDevice } from "./auth";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
type Entry = typeof s.ledgerEntries.$inferSelect;
type Item = typeof s.orderItems.$inferSelect;

const recordOf = (e: Entry): LedgerRecord => ({ sequence: e.sequence, previous_hash: e.previousHash, lane: e.laneId, from_shop: e.fromShopId, to_shop: e.toShopId, amount_paise: e.amountPaise, reason: { order_id: e.orderId, sku: e.sku, qty_milli: e.qtyMilli, unit_price_paise: e.unitPricePaise }, timestamp: e.at });

async function addToBalance(c: Ctx, laneId: string, from: string, to: string, pending: number, confirmed: number) {
  const [a, b] = from < to ? [from, to] : [to, from], k = from === a ? 1 : -1;
  await c.db.insert(s.shopBalances).values({ laneId, shopA: a, shopB: b, pendingPaise: k * pending, confirmedPaise: k * confirmed })
    .onConflictDoUpdate({ target: [s.shopBalances.laneId, s.shopBalances.shopA, s.shopBalances.shopB], set: { pendingPaise: sql`${s.shopBalances.pendingPaise} + ${k * pending}`, confirmedPaise: sql`${s.shopBalances.confirmedPaise} + ${k * confirmed}`, updatedAt: c.now() } });
}

/** One entry per collected line whose supplier is not the shop that took the order. Amounts come only from stored prices and quantities. */
export async function createIous(c: Ctx, laneId: string, items: Item[]) {
  if (!items.length) return;
  await lockLane(c, laneId); // the chain grows one entry at a time
  const orders = await c.db.select({ id: s.orders.id, origin: s.orders.originShopId }).from(s.orders).where(inArray(s.orders.id, items.map((i) => i.orderId))), prods = await c.db.select({ id: s.products.id, sku: s.products.sku }).from(s.products).where(inArray(s.products.id, items.map((i) => i.productId)));
  const last = (await c.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.laneId, laneId)).orderBy(desc(s.ledgerEntries.sequence)).limit(1))[0];
  let seq = last?.sequence ?? 0, prev = last?.hash ?? GENESIS_HASH;
  const parties = new Set<string>();
  for (const i of items) {
    const from = orders.find((o) => o.id === i.orderId)!.origin, to = i.shopId!;
    if (from === to) continue;
    const unit = i.supplyPricePaise ?? i.pricePaise, amountPaise = lineTotalPaise(unit, i.qtyMilli), sku = prods.find((p) => p.id === i.productId)!.sku, at = c.now().toISOString();
    const record: LedgerRecord = { sequence: ++seq, previous_hash: prev, lane: laneId, from_shop: from, to_shop: to, amount_paise: amountPaise, reason: { order_id: i.orderId, sku, qty_milli: i.qtyMilli, unit_price_paise: unit }, timestamp: at };
    const hash = entryHash(record);
    await c.db.insert(s.ledgerEntries).values({ laneId, sequence: seq, previousHash: prev, hash, fromShopId: from, toShopId: to, amountPaise, orderId: i.orderId, orderItemId: i.id, sku, qtyMilli: i.qtyMilli, unitPricePaise: unit, at });
    await addToBalance(c, laneId, from, to, amountPaise, 0);
    prev = hash; parties.add(from).add(to);
  }
  if (parties.size) await emit(c, laneId, "ledger.entry", [...[...parties].map((x) => `shop:${x}`)], {});
}

async function entryViews(ctx: Ctx, rows: Entry[], mine: string[]): Promise<View<"LedgerEntryView">[]> {
  if (!rows.length) return [];
  const shops = await ctx.db.select({ id: s.shops.id, name: s.shops.name }).from(s.shops).where(inArray(s.shops.id, [...new Set(rows.flatMap((r) => [r.fromShopId, r.toShopId]))])), name = (id: string) => shops.find((x) => x.id === id)!.name;
  const sigs = await ctx.db.select().from(s.ledgerSignatures).where(inArray(s.ledgerSignatures.entryId, rows.map((r) => r.id))), codes = await ctx.db.select({ id: s.orders.id, code: s.orders.code }).from(s.orders).where(inArray(s.orders.id, rows.map((r) => r.orderId))), prods = await ctx.db.select({ sku: s.products.sku, name: s.products.name, unit: s.products.unit }).from(s.products).where(inArray(s.products.sku, rows.map((r) => r.sku)));
  return rows.map((e) => {
    const signed = sigs.filter((x) => x.entryId === e.id), p = prods.find((x) => x.sku === e.sku)!;
    return { id: e.id, sequence: e.sequence, previousHash: e.previousHash, hash: e.hash, fromShopId: e.fromShopId, fromShop: name(e.fromShopId), toShopId: e.toShopId, toShop: name(e.toShopId), amountPaise: e.amountPaise, orderCode: codes.find((x) => x.id === e.orderId)!.code, item: p.name, unit: p.unit, qtyMilli: e.qtyMilli, at: e.at, status: e.status, signedBy: signed.map((x) => ({ shopId: x.shopId, keyBacking: x.keyBacking })), needsMySignature: e.status === "pending" && [e.fromShopId, e.toShopId].some((id) => mine.includes(id) && !signed.some((x) => x.shopId === id)) };
  });
}
const involves = (ids: string[]) => or(inArray(s.ledgerEntries.fromShopId, ids), inArray(s.ledgerEntries.toShopId, ids));
/** A shop sees only the entries it is part of. */
export async function entries(ctx: AuthedCtx, laneId: string, o: { limit: number; cursor?: string; status?: string }) {
  const { shopIds } = await laneAccess(ctx, laneId, ["shopkeeper"]);
  if (!shopIds.length) return { items: [], nextCursor: null };
  const rows = await ctx.db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.laneId, laneId), involves(shopIds), o.status ? eq(s.ledgerEntries.status, o.status as Entry["status"]) : undefined, o.cursor ? lt(s.ledgerEntries.sequence, Number(o.cursor) || 0) : undefined)).orderBy(desc(s.ledgerEntries.sequence)).limit(o.limit + 1), page = rows.slice(0, o.limit);
  return { items: await entryViews(ctx, page, shopIds), nextCursor: rows.length > o.limit ? String(page.at(-1)!.sequence) : null };
}

export async function sign(ctx: AuthedCtx, { params, body }: { params: { id: string }; body: { shopId: string; signature: string; deviceId: string } }) {
  const mine = await myShopIds(ctx);
  return tx(ctx, async (c) => {
    const e = one(await c.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.id, params.id)).for("update"), "That entry");
    if (!mine.includes(body.shopId) || ![e.fromShopId, e.toShopId].includes(body.shopId)) throw new AppError("not_found", "That entry was not found.");
    const sigs = await c.db.select().from(s.ledgerSignatures).where(eq(s.ledgerSignatures.entryId, e.id));
    if (sigs.some((x) => x.shopId === body.shopId)) return (await entryViews(c, [e], mine))[0]!;
    if (e.status !== "pending") throw new AppError("conflict", `This entry is already ${e.status}.`);
    if (entryHash(recordOf(e)) !== e.hash) throw new AppError("conflict", "This entry does not match its hash, so it cannot be signed. Report it to the lane admin.");
    const d = await trustedDevice(c, c.user.id, body.deviceId);
    if (!verifyEntrySignature(e.hash, body.signature, d.publicKey)) throw new AppError("validation", "The signature does not match this device's key.");
    await c.db.insert(s.ledgerSignatures).values({ entryId: e.id, shopId: body.shopId, deviceId: d.id, signature: body.signature, publicKey: d.publicKey, keyBacking: d.keyBacking });
    if (sigs.length + 1 === 2) { await c.db.update(s.ledgerEntries).set({ status: "confirmed" }).where(eq(s.ledgerEntries.id, e.id)); e.status = "confirmed"; await addToBalance(c, e.laneId, e.fromShopId, e.toShopId, -e.amountPaise, e.amountPaise); }
    await emit(c, e.laneId, "ledger.signed", [`shop:${e.fromShopId}`, `shop:${e.toShopId}`], { entryId: e.id });
    return (await entryViews(c, [e], mine))[0]!;
  });
}
export async function disputeEntry(ctx: AuthedCtx, { params }: H<"ledger.dispute">) {
  const mine = await myShopIds(ctx);
  return tx(ctx, async (c) => {
    const e = one(await c.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.id, params.id)).for("update"), "That entry");
    if (![e.fromShopId, e.toShopId].some((x) => mine.includes(x))) throw new AppError("not_found", "That entry was not found.");
    if (e.status !== "pending") throw new AppError("conflict", "Only entries that both shops have not yet signed can be disputed.");
    await c.db.update(s.ledgerEntries).set({ status: "disputed" }).where(eq(s.ledgerEntries.id, e.id)); e.status = "disputed";
    await addToBalance(c, e.laneId, e.fromShopId, e.toShopId, -e.amountPaise, 0);
    const owners = await shopOwners(c, [e.fromShopId, e.toShopId]);
    await notify(c, owners.filter((u) => u !== c.user.id), { type: "ledger", title: "A neighbour disputed an entry", body: `Entry ${e.sequence} is kept but will not be settled until you agree.`, href: "/app/ledger" });
    await emit(c, e.laneId, "ledger.disputed", [`shop:${e.fromShopId}`, `shop:${e.toShopId}`], { entryId: e.id });
    return (await entryViews(c, [e], mine))[0]!;
  });
}
export async function balancesFor(ctx: Ctx, laneId: string, shopIds: string[]): Promise<View<"BalanceView">[]> {
  if (!shopIds.length) return [];
  const rows = await ctx.db.select().from(s.shopBalances).where(and(eq(s.shopBalances.laneId, laneId), or(inArray(s.shopBalances.shopA, shopIds), inArray(s.shopBalances.shopB, shopIds))));
  const shops = rows.length ? await ctx.db.select({ id: s.shops.id, name: s.shops.name }).from(s.shops).where(inArray(s.shops.id, rows.flatMap((r) => [r.shopA, r.shopB]))) : [], name = (id: string) => shops.find((x) => x.id === id)!.name;
  // Positive: this shop owes the neighbour.
  return rows.flatMap((r) => [[r.shopA, r.shopB, 1], [r.shopB, r.shopA, -1]] as const).length ? rows.flatMap((r) => ([[r.shopA, r.shopB, 1], [r.shopB, r.shopA, -1]] as const).filter(([m]) => shopIds.includes(m)).map(([m, o, k]) => ({ shopId: m, shopName: name(m), counterpartyId: o, counterparty: name(o), pendingPaise: k * r.pendingPaise || 0, confirmedPaise: k * r.confirmedPaise || 0 }))) : [];
}
export async function balances(ctx: AuthedCtx, { query }: H<"ledger.balances">) { const { shopIds } = await laneAccess(ctx, query.laneId, ["shopkeeper"]); return balancesFor(ctx, query.laneId, shopIds); }
/** Any lane shop may check the whole chain. The result says where it breaks, not what the entries are. */
export async function verifyLedger(ctx: AuthedCtx, { query }: H<"ledger.verify">) {
  await laneAccess(ctx, query.laneId, ["shopkeeper", "lane_admin"]);
  const rows = await ctx.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.laneId, query.laneId)).orderBy(asc(s.ledgerEntries.sequence));
  return { ...verifyChain(rows.map((e) => ({ record: recordOf(e), hash: e.hash }))), headHash: rows.at(-1)?.hash ?? null };
}

/* SETTLE */
/** Nets every entry both shops have signed. Pending and disputed entries stay out until they are resolved. */
export async function netLane(ctx: Ctx, laneId: string) {
  return tx(ctx, async (c) => {
    await lockLane(c, laneId);
    const taken = c.db.select({ id: s.settlementItems.entryId }).from(s.settlementItems), open = await c.db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.laneId, laneId), eq(s.ledgerEntries.status, "confirmed"), notInArray(s.ledgerEntries.id, taken)));
    const nets = netPairwise(open.map((e) => ({ id: e.id, from: e.fromShopId, to: e.toShopId, amountPaise: e.amountPaise }))), businessDate = new Date(c.now().getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    for (const n of nets) {
      const st = (await c.db.insert(s.settlements).values({ laneId, businessDate, fromShopId: n.from, toShopId: n.to, amountPaise: n.amountPaise, grossPaise: n.grossPaise, entryCount: n.entryIds.length, createdAt: c.now() }).returning())[0]!;
      await c.db.insert(s.settlementItems).values(n.entryIds.map((entryId) => ({ settlementId: st.id, entryId, amountPaise: open.find((e) => e.id === entryId)!.amountPaise })));
      if (n.amountPaise === 0) await close(c, st);
      else await notify(c, await shopOwners(c, [n.from]), { type: "settlement", title: "A settlement is ready", body: `${n.entryIds.length} entries became one UPI transfer.`, href: "/app/settlements" });
      await emit(c, laneId, "settlement.created", [`shop:${n.from}`, `shop:${n.to}`], { settlementId: st.id });
    }
    return { created: nets.length, entries: open.length, grossPaise: open.reduce((t, e) => t + e.amountPaise, 0), netPaise: nets.reduce((t, n) => t + n.amountPaise, 0) };
  });
}
async function close(c: Ctx, st: typeof s.settlements.$inferSelect) {
  await c.db.update(s.settlements).set({ status: "settled", settledAt: c.now() }).where(eq(s.settlements.id, st.id));
  const ids = (await c.db.select({ id: s.settlementItems.entryId }).from(s.settlementItems).where(eq(s.settlementItems.settlementId, st.id))).map((x) => x.id);
  const rows = await c.db.update(s.ledgerEntries).set({ status: "settled" }).where(inArray(s.ledgerEntries.id, ids)).returning();
  for (const e of rows) await addToBalance(c, e.laneId, e.fromShopId, e.toShopId, 0, -e.amountPaise);
}
export async function runNetting(ctx: AuthedCtx, { body }: H<"settlements.run">) { await requireLaneAdmin(ctx, body.laneId); return netLane(ctx, body.laneId); }

async function settlementViews(ctx: Ctx, rows: (typeof s.settlements.$inferSelect)[], mine: string[]): Promise<View<"SettlementView">[]> {
  const shops = rows.length ? await ctx.db.select({ id: s.shops.id, name: s.shops.name }).from(s.shops).where(inArray(s.shops.id, rows.flatMap((r) => [r.fromShopId, r.toShopId]))) : [], name = (id: string) => shops.find((x) => x.id === id)!.name;
  return rows.map((r) => ({ id: r.id, businessDate: r.businessDate, fromShopId: r.fromShopId, fromShop: name(r.fromShopId), toShopId: r.toShopId, toShop: name(r.toShopId), amountPaise: r.amountPaise, grossPaise: r.grossPaise, entryCount: r.entryCount, status: r.status, payerReference: r.payerReference, createdAt: r.createdAt.toISOString(), settledAt: r.settledAt?.toISOString() ?? null, iAmPayer: mine.includes(r.fromShopId), iAmPayee: mine.includes(r.toShopId) }));
}
export async function listSettlements(ctx: AuthedCtx, { query }: H<"settlements.list">) {
  const { shopIds } = await laneAccess(ctx, query.laneId, ["shopkeeper"]);
  if (!shopIds.length) return { items: [], nextCursor: null };
  const rows = await ctx.db.select().from(s.settlements).where(and(eq(s.settlements.laneId, query.laneId), or(inArray(s.settlements.fromShopId, shopIds), inArray(s.settlements.toShopId, shopIds)), query.cursor ? lt(s.settlements.id, query.cursor) : undefined)).orderBy(desc(s.settlements.id)).limit(query.limit + 1), page = rows.slice(0, query.limit);
  return { items: await settlementViews(ctx, page, shopIds), nextCursor: rows.length > query.limit ? page.at(-1)!.id : null };
}
async function settlementFor(c: AuthedCtx, id: string, side: "payer" | "payee") {
  const mine = await myShopIds(c), st = one(await c.db.select().from(s.settlements).where(eq(s.settlements.id, id)).for("update"), "That settlement");
  if (![st.fromShopId, st.toShopId].some((x) => mine.includes(x))) throw new AppError("not_found", "That settlement was not found.");
  if (!mine.includes(side === "payer" ? st.fromShopId : st.toShopId)) throw new AppError("forbidden", side === "payer" ? "Only the shop that owes can do that." : "Only the shop being paid can do that.");
  return { st, mine };
}
export async function settlementIntent(ctx: AuthedCtx, { params }: H<"settlements.intent">) {
  return tx(ctx, async (c) => {
    const { st } = await settlementFor(c, params.id, "payer");
    if (st.status === "settled") throw new AppError("conflict", "This settlement is already complete.");
    const payee = one(await c.db.select().from(s.shops).where(eq(s.shops.id, st.toShopId)));
    if (!payee.upiId) throw new AppError("not_configured", `${payee.name} has not added a UPI ID yet. Ask them to add it, or settle in cash.`);
    // Making the link changes nothing about whether money moved.
    if (st.status === "open") await c.db.update(s.settlements).set({ status: "intent_opened" }).where(eq(s.settlements.id, st.id));
    const prior = (await c.db.select().from(s.paymentIntents).where(and(eq(s.paymentIntents.settlementId, st.id), eq(s.paymentIntents.payeeUpi, payee.upiId))))[0];
    if (prior) return prior;
    const note = `KiranaQ net ${st.businessDate}`;
    return (await c.db.insert(s.paymentIntents).values({ kind: "settlement", settlementId: st.id, payeeUpi: payee.upiId, payeeName: payee.name, amountPaise: st.amountPaise, note, uri: upiIntent({ payeeUpi: payee.upiId, payeeName: payee.name, amountPaise: st.amountPaise, note, reference: st.id }) }).returning())[0]!;
  });
}
export async function markPaid(ctx: AuthedCtx, { params, body }: H<"settlements.markPaid">) {
  return tx(ctx, async (c) => {
    const { st, mine } = await settlementFor(c, params.id, "payer");
    if (st.status === "settled") throw new AppError("conflict", "This settlement is already complete.");
    const row = (await c.db.update(s.settlements).set({ status: "payer_marked_paid", payerReference: body.reference, payerMarkedAt: c.now() }).where(eq(s.settlements.id, st.id)).returning())[0]!;
    await notify(c, await shopOwners(c, [st.toShopId]), { type: "settlement", title: "A neighbour says they paid you", body: `UPI reference ${body.reference}. Check your account, then confirm.`, href: "/app/settlements" });
    await emit(c, st.laneId, "settlement.updated", [`shop:${st.fromShopId}`, `shop:${st.toShopId}`], { settlementId: st.id });
    return (await settlementViews(c, [row], mine))[0]!;
  });
}
export async function confirmSettlement(ctx: AuthedCtx, { params, body }: H<"settlements.confirm">) {
  return tx(ctx, async (c) => {
    const { st, mine } = await settlementFor(c, params.id, "payee");
    if (st.status === "settled") return (await settlementViews(c, [st], mine))[0]!;
    if (body.received) await close(c, st);
    else {
      if (st.status !== "payer_marked_paid") throw new AppError("conflict", "The other shop has not said they paid yet.");
      await c.db.update(s.settlements).set({ status: "disputed" }).where(eq(s.settlements.id, st.id));
      await notify(c, await shopOwners(c, [st.fromShopId]), { type: "settlement", title: "Your neighbour has not received the money", body: `Check UPI reference ${st.payerReference}.`, href: "/app/settlements" });
    }
    await emit(c, st.laneId, "settlement.updated", [`shop:${st.fromShopId}`, `shop:${st.toShopId}`], { settlementId: st.id });
    return (await settlementViews(c, [one(await c.db.select().from(s.settlements).where(eq(s.settlements.id, st.id)))], mine))[0]!;
  });
}
