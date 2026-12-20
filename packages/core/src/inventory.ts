import { and, asc, desc, eq, inArray, isNull, lt, or, schema as s, sql } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { Catalogue, parseOrder, parseOrderWithLlm, type CatalogueEntry, type ParsedOrder } from "@kiranaq/ai-core";
import { AppError, lineTotalPaise, newId, type Unit } from "@kiranaq/shared";
import { emit, laneAccess, laneOfShop, log, notify, one, ownShop, tx, type AuthedCtx, type Ctx } from "./context";
import { laneShops } from "./lanes";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;
const ok = { ok: true as const };
type Product = typeof s.products.$inferSelect;
export const productView = (p: Product, c: typeof s.productCategories.$inferSelect | null): View<"ProductView"> => ({ id: p.id, sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, category: c?.slug ?? null, categoryName: c?.name ?? null });

export async function aliasesOf(ctx: Ctx, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length) for (const a of await ctx.db.select().from(s.productAliases).where(inArray(s.productAliases.productId, ids))) out.set(a.productId, [...(out.get(a.productId) ?? []), a.alias]);
  return out;
}
/** Products a lane may use: the shared catalogue, plus anything its own shops created. */
export async function visibleProducts(ctx: Ctx, shopIds: string[]) {
  return ctx.db.select({ p: s.products, c: s.productCategories }).from(s.products).leftJoin(s.productCategories, eq(s.productCategories.id, s.products.categoryId)).where(and(isNull(s.products.deletedAt), or(isNull(s.products.ownerShopId), shopIds.length ? inArray(s.products.ownerShopId, shopIds) : undefined))).orderBy(asc(s.productCategories.sort), asc(s.products.name));
}
const toEntries = (rows: { p: Product }[], al: Map<string, string[]>): CatalogueEntry[] => rows.map(({ p }) => ({ productId: p.id, sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, aliases: al.get(p.id) ?? [] }));
export async function laneCatalogue(ctx: Ctx, laneId: string): Promise<Catalogue> {
  const rows = await visibleProducts(ctx, (await laneShops(ctx, laneId)).map((x) => x.id));
  return new Catalogue(toEntries(rows, await aliasesOf(ctx, rows.map((r) => r.p.id))));
}

/** UNDERSTAND: rules first. A model is asked only when the rules are unsure and a provider is configured. */
export async function understand(ctx: Ctx, text: string, cat: Catalogue, opts: { useAi: boolean; userId?: string }): Promise<ParsedOrder> {
  const rules = parseOrder(text, cat);
  if (!rules.needsReview || !opts.useAi || !ctx.env.ai) return rules;
  const t0 = performance.now(), base = { userId: opts.userId, provider: ctx.env.ai.name, model: ctx.env.ai.model, purpose: "parse_order" };
  try {
    const { order, raw } = await parseOrderWithLlm(text, cat, ctx.env.ai);
    await ctx.db.insert(s.aiUsageLogs).values({ ...base, inputTokens: raw.usage.inputTokens, outputTokens: raw.usage.outputTokens, ms: raw.ms, ok: true });
    const better = order.lines.filter((l) => l.match).length > rules.lines.filter((l) => l.match && !l.review).length;
    return { ...(better ? order : rules), ms: rules.ms + order.ms };
  } catch (e) {
    await ctx.db.insert(s.aiUsageLogs).values({ ...base, ms: performance.now() - t0, ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "failed" });
    log("warn", "AI order reading failed; using rules", { error: String(e) });
    return rules;
  }
}

export async function searchProducts(ctx: AuthedCtx, { query }: H<"products.search">) {
  const shops = query.laneId ? (await laneAccess(ctx, query.laneId), (await laneShops(ctx, query.laneId)).map((x) => x.id)) : (await ctx.db.select({ id: s.shops.id }).from(s.shops).where(eq(s.shops.ownerId, ctx.user.id))).map((x) => x.id);
  const rows = (await visibleProducts(ctx, shops)).filter((r) => !query.category || r.c?.slug === query.category);
  return filterByText(rows, query.q, await aliasesOf(ctx, rows.map((r) => r.p.id))).slice(0, 60).map((r) => productView(r.p, r.c));
}
function filterByText<T extends { p: Product }>(rows: T[], q: string, al: Map<string, string[]>): T[] {
  const t = q.trim().toLowerCase();
  if (!t) return rows;
  const direct = rows.filter((r) => [r.p.name, r.p.brand ?? "", ...(al.get(r.p.id) ?? [])].some((x) => x.toLowerCase().includes(t)));
  if (direct.length || t.length < 3) return direct;
  const m = new Catalogue(toEntries(rows, al)).match(t, 8).filter((x) => x.score > 0.6).map((x) => x.productId); // tolerate spelling
  return m.flatMap((id) => rows.filter((r) => r.p.id === id));
}
/** The customer's view: what the lane can supply and the most it will cost. Stock counts and shop names stay private. */
export async function store(ctx: AuthedCtx, { query }: H<"products.store">) {
  await laneAccess(ctx, query.laneId);
  const prices = await lanePrices(ctx, query.laneId), rows = (await visibleProducts(ctx, (await laneShops(ctx, query.laneId)).map((x) => x.id))).filter((r) => prices.has(r.p.id));
  const cats = new Map(rows.flatMap((r) => (r.c ? [[r.c.slug, { slug: r.c.slug, name: r.c.name }] as const] : [])));
  return { categories: [...cats.values()], products: filterByText(rows, query.q, query.q ? await aliasesOf(ctx, rows.map((r) => r.p.id)) : new Map()).map((r) => ({ ...productView(r.p, r.c), pricePaise: prices.get(r.p.id)! })) };
}
/** Highest current price among open lane shops with any free stock, so the final bill never exceeds what was shown. */
export async function lanePrices(ctx: Ctx, laneId: string, productIds?: string[]): Promise<Map<string, number>> {
  const open = (await laneShops(ctx, laneId)).filter((x) => x.open).map((x) => x.id);
  if (!open.length || productIds?.length === 0) return new Map();
  const rows = await ctx.db.select({ id: s.shopProducts.productId, price: sql<number>`max(${s.shopProducts.pricePaise})::int` }).from(s.shopProducts).innerJoin(s.inventory, eq(s.inventory.shopProductId, s.shopProducts.id))
    .where(and(inArray(s.shopProducts.shopId, open), eq(s.shopProducts.active, true), productIds ? inArray(s.shopProducts.productId, productIds) : undefined, sql`${s.inventory.onHandMilli} > ${s.inventory.heldMilli}`)).groupBy(s.shopProducts.productId);
  return new Map(rows.map((r) => [r.id, r.price]));
}
export async function byBarcode(ctx: AuthedCtx, { params }: H<"products.barcode">) {
  const r = (await ctx.db.select({ p: s.products, c: s.productCategories }).from(s.barcodeMappings).innerJoin(s.products, eq(s.products.id, s.barcodeMappings.productId)).leftJoin(s.productCategories, eq(s.productCategories.id, s.products.categoryId)).where(and(eq(s.barcodeMappings.code, params.code), isNull(s.products.deletedAt))))[0];
  if (r?.p.ownerShopId) { const mine = (await ctx.db.select({ id: s.shops.id }).from(s.shops).where(and(eq(s.shops.id, r.p.ownerShopId), eq(s.shops.ownerId, ctx.user.id))))[0]; if (!mine) return { product: null }; }
  return { product: r ? productView(r.p, r.c) : null };
}

/* A shop's own stock */
export async function inventoryItems(ctx: Ctx, where: { shopId?: string; id?: string }): Promise<(View<"InventoryItem"> & { shopId: string })[]> {
  const rows = await ctx.db.select({ sp: s.shopProducts, i: s.inventory, p: s.products, c: s.productCategories }).from(s.shopProducts).innerJoin(s.inventory, eq(s.inventory.shopProductId, s.shopProducts.id)).innerJoin(s.products, eq(s.products.id, s.shopProducts.productId)).leftJoin(s.productCategories, eq(s.productCategories.id, s.products.categoryId))
    .where(and(where.shopId ? eq(s.shopProducts.shopId, where.shopId) : undefined, where.id ? eq(s.shopProducts.id, where.id) : eq(s.shopProducts.active, true))).orderBy(asc(s.productCategories.sort), asc(s.products.name));
  const ids = rows.map((r) => r.p.id), al = await aliasesOf(ctx, ids), codes = ids.length ? await ctx.db.select().from(s.barcodeMappings).where(inArray(s.barcodeMappings.productId, ids)) : [];
  return rows.map(({ sp, i, p, c }) => ({ id: sp.id, shopId: sp.shopId, product: productView(p, c), pricePaise: sp.pricePaise, costPaise: sp.costPaise, onHandMilli: i.onHandMilli, heldMilli: i.heldMilli, lowStockMilli: sp.lowStockMilli, low: i.onHandMilli - i.heldMilli <= sp.lowStockMilli, active: sp.active, barcode: codes.find((b) => b.productId === p.id)?.code ?? null, aliases: al.get(p.id) ?? [], updatedAt: i.updatedAt.toISOString() }));
}
const itemView = async (ctx: Ctx, id: string) => one(await inventoryItems(ctx, { id }), "That product");
async function ownItem(ctx: AuthedCtx, id: string) { const sp = one(await ctx.db.select().from(s.shopProducts).where(eq(s.shopProducts.id, id)), "That product"); await ownShop(ctx, sp.shopId); return sp; }

export async function listInventory(ctx: AuthedCtx, { params, query }: H<"inventory.list">) {
  await ownShop(ctx, params.shopId);
  const t = query.q.trim().toLowerCase();
  return (await inventoryItems(ctx, { shopId: params.shopId })).filter((i) => (!t || [i.product.name, i.product.brand ?? "", i.barcode ?? "", ...i.aliases].some((x) => x.toLowerCase().includes(t))) && (query.filter === "all" || (query.filter === "low" ? i.low : i.onHandMilli - i.heldMilli <= 0)));
}

/** The only way stock on hand changes. It never drops below what is already promised to open orders. */
export async function moveStock(c: Ctx, m: { shopProductId: string; deltaMilli: number; reason: (typeof s.inventoryMovements.$inferInsert)["reason"]; refId?: string; note?: string; userId?: string | null; consumeHeld?: boolean }) {
  const held = m.consumeHeld ? sql`${s.inventory.heldMilli} + ${m.deltaMilli}` : sql`${s.inventory.heldMilli}`;
  const row = (await c.db.update(s.inventory).set({ onHandMilli: sql`${s.inventory.onHandMilli} + ${m.deltaMilli}`, heldMilli: held, version: sql`${s.inventory.version} + 1` }).where(and(eq(s.inventory.shopProductId, m.shopProductId), sql`${s.inventory.onHandMilli} + ${m.deltaMilli} >= ${held}`)).returning())[0];
  if (!row) throw new AppError("insufficient_stock", "There is not enough free stock for that. Some may be promised to open orders.", { shopProductId: m.shopProductId });
  await c.db.insert(s.inventoryMovements).values({ shopProductId: m.shopProductId, deltaMilli: m.deltaMilli, afterMilli: row.onHandMilli, reason: m.reason, refId: m.refId, note: m.note, byUserId: m.userId, createdAt: c.now() });
  const sp = (await c.db.select({ low: s.shopProducts.lowStockMilli, shopId: s.shopProducts.shopId, owner: s.shops.ownerId, name: s.products.name }).from(s.shopProducts).innerJoin(s.shops, eq(s.shops.id, s.shopProducts.shopId)).innerJoin(s.products, eq(s.products.id, s.shopProducts.productId)).where(eq(s.shopProducts.id, m.shopProductId)))[0]!;
  if (m.deltaMilli < 0 && row.onHandMilli <= sp.low && row.onHandMilli - m.deltaMilli > sp.low) await notify(c, [sp.owner], { type: "low_stock", title: `${sp.name} is running low`, body: "Restock soon to keep filling lane orders.", href: "/app/inventory?filter=low" });
  const laneId = await laneOfShop(c, sp.shopId);
  if (laneId) await emit(c, laneId, "inventory.changed", [`shop:${sp.shopId}`]);
  return row;
}

export async function stockProduct(ctx: Ctx, o: { shopId: string; productId: string; pricePaise: number; costPaise?: number; lowStockMilli?: number; openingMilli: number; userId?: string }): Promise<string> {
  return tx(ctx, async (c) => {
    const sp = (await c.db.insert(s.shopProducts).values({ shopId: o.shopId, productId: o.productId, pricePaise: o.pricePaise, costPaise: o.costPaise, lowStockMilli: o.lowStockMilli ?? 2000 })
      .onConflictDoUpdate({ target: [s.shopProducts.shopId, s.shopProducts.productId], set: { pricePaise: o.pricePaise, costPaise: o.costPaise, active: true } }).returning())[0]!;
    await c.db.insert(s.inventory).values({ shopProductId: sp.id }).onConflictDoNothing();
    if (o.openingMilli > 0) await moveStock(c, { shopProductId: sp.id, deltaMilli: o.openingMilli, reason: "opening", userId: o.userId });
    return sp.id;
  });
}
export async function addItem(ctx: AuthedCtx, { params, body }: H<"inventory.add">) {
  await ownShop(ctx, params.shopId);
  return tx(ctx, async (c) => {
    let productId = body.productId;
    if (productId) {
      const p = one(await c.db.select().from(s.products).where(and(eq(s.products.id, productId), isNull(s.products.deletedAt))), "That product");
      if (p.ownerShopId && p.ownerShopId !== params.shopId) throw new AppError("not_found", "That product was not found.");
      const dup = (await c.db.select().from(s.shopProducts).where(and(eq(s.shopProducts.shopId, params.shopId), eq(s.shopProducts.productId, productId), eq(s.shopProducts.active, true))))[0];
      if (dup) throw new AppError("conflict", `${p.name} is already in your stock. Adjust its quantity instead.`);
    } else if (body.newProduct) {
      const n = body.newProduct, cat = n.category ? (await c.db.select().from(s.productCategories).where(eq(s.productCategories.slug, n.category)))[0] : undefined;
      productId = (await c.db.insert(s.products).values({ sku: `own_${newId().replace(/-/g, "").slice(-12)}`, name: n.name, brand: n.brand, size: n.size, unit: n.unit, categoryId: cat?.id, ownerShopId: params.shopId }).returning())[0]!.id;
      await saveAliases(c, productId, n.aliases);
    } else throw new AppError("bad_request", "Choose a product or describe a new one.");
    if (body.barcode) {
      const prior = (await c.db.insert(s.barcodeMappings).values({ code: body.barcode, productId }).onConflictDoNothing().returning())[0] ?? (await c.db.select().from(s.barcodeMappings).where(eq(s.barcodeMappings.code, body.barcode)))[0]!;
      if (prior.productId !== productId) throw new AppError("conflict", "That barcode already belongs to another product.");
    }
    return itemView(c, await stockProduct(c, { shopId: params.shopId, productId, ...body, userId: c.user.id }));
  });
}
const saveAliases = async (c: Ctx, productId: string, list: string[]) => { const v = [...new Set(list.map((a) => a.trim().toLowerCase()).filter(Boolean))]; if (v.length) await c.db.insert(s.productAliases).values(v.map((alias) => ({ productId, alias, lang: "mixed" as const }))).onConflictDoNothing(); };
export async function updateItem(ctx: AuthedCtx, { params, body }: H<"inventory.update">) {
  const sp = await ownItem(ctx, params.id), { aliases, ...set } = body;
  return tx(ctx, async (c) => {
    if (Object.values(set).some((v) => v !== undefined)) await c.db.update(s.shopProducts).set(set).where(eq(s.shopProducts.id, sp.id));
    if (aliases) {
      const p = one(await c.db.select().from(s.products).where(eq(s.products.id, sp.productId)));
      if (p.ownerShopId !== sp.shopId) throw new AppError("forbidden", "Only products you created can have their names changed.");
      await c.db.delete(s.productAliases).where(eq(s.productAliases.productId, p.id));
      await saveAliases(c, p.id, aliases);
    }
    return itemView(c, sp.id);
  });
}
export async function removeItem(ctx: AuthedCtx, { params }: H<"inventory.remove">) {
  const sp = await ownItem(ctx, params.id), inv = one(await ctx.db.select().from(s.inventory).where(eq(s.inventory.shopProductId, sp.id)));
  if (inv.heldMilli > 0) throw new AppError("conflict", "Some of this stock is promised to open orders. Remove it once they are delivered.");
  await ctx.db.update(s.shopProducts).set({ active: false }).where(eq(s.shopProducts.id, sp.id));
  return ok;
}
export async function adjust(ctx: AuthedCtx, { params, body }: { params: { id: string }; body: { deltaMilli: number; reason: "adjustment" | "sale" | "restock" | "voice_bill"; note?: string } }) {
  const sp = await ownItem(ctx, params.id);
  return tx(ctx, async (c) => { await moveStock(c, { shopProductId: sp.id, ...body, userId: c.user.id }); return itemView(c, sp.id); });
}
export async function movements(ctx: AuthedCtx, { params, query }: H<"inventory.movements">) {
  await ownShop(ctx, params.shopId);
  const rows = await ctx.db.select({ m: s.inventoryMovements, name: s.products.name, unit: s.products.unit }).from(s.inventoryMovements).innerJoin(s.shopProducts, eq(s.shopProducts.id, s.inventoryMovements.shopProductId)).innerJoin(s.products, eq(s.products.id, s.shopProducts.productId))
    .where(and(eq(s.shopProducts.shopId, params.shopId), query.itemId ? eq(s.shopProducts.id, query.itemId) : undefined, query.cursor ? lt(s.inventoryMovements.id, query.cursor) : undefined)).orderBy(desc(s.inventoryMovements.id)).limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  return { items: page.map(({ m, name, unit }) => ({ id: m.id, productName: name, unit: unit as Unit, deltaMilli: m.deltaMilli, afterMilli: m.afterMilli, reason: m.reason, note: m.note, createdAt: m.createdAt })), nextCursor: rows.length > query.limit ? page.at(-1)!.m.id : null };
}

/* Voice and counter billing: read, show, then apply only what the shopkeeper confirmed. */
export async function parseBill(ctx: AuthedCtx, { params, body }: H<"billing.parse">) {
  await ownShop(ctx, params.shopId);
  const items = (await inventoryItems(ctx, { shopId: params.shopId }));
  const cat = new Catalogue(items.map((i) => ({ productId: i.product.id, sku: i.product.sku, name: i.product.name, brand: i.product.brand, size: i.product.size, unit: i.product.unit, aliases: i.aliases })));
  const parsed = await understand(ctx, body.text, cat, { useAi: true, userId: ctx.user.id });
  const lines = parsed.lines.flatMap((l) => {
    const i = l.match && items.find((x) => x.product.id === l.match!.productId);
    return i && l.qtyMilli ? [{ itemId: i.id, name: i.product.name, unit: i.product.unit, qtyMilli: l.qtyMilli, pricePaise: i.pricePaise, totalPaise: lineTotalPaise(i.pricePaise, l.qtyMilli), enough: i.onHandMilli - i.heldMilli >= l.qtyMilli }] : [];
  });
  return { parsed: { ...parsed, envelopeId: null }, lines, totalPaise: lines.reduce((t, l) => t + l.totalPaise, 0) };
}
export async function commitBill(ctx: AuthedCtx, { params, body }: H<"billing.commit">) {
  await ownShop(ctx, params.shopId);
  return tx(ctx, async (c) => {
    const bill = newId(); let total = 0;
    for (const l of body.lines) {
      const sp = one(await c.db.select().from(s.shopProducts).where(and(eq(s.shopProducts.id, l.itemId), eq(s.shopProducts.shopId, params.shopId))), "A product on this bill");
      await moveStock(c, { shopProductId: sp.id, deltaMilli: -l.qtyMilli, reason: body.voice ? "voice_bill" : "sale", refId: bill, userId: c.user.id });
      total += lineTotalPaise(sp.pricePaise, l.qtyMilli);
    }
    return { totalPaise: total, lines: body.lines.length };
  });
}
