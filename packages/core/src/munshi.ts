import { and, asc, desc, eq, inArray, isNull, schema as s } from "@kiranaq/database";
import type { Contract, HandlerArgs, View } from "@kiranaq/api-client";
import { askMunshi, isToolName, MUNSHI_TOOLS, type ExplainOut, type ToolName } from "@kiranaq/ai-core";
import { AppError, formatQty, OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { emit, laneAccess, minutesBetween, notify, one, requireLaneAdmin, tx, type AuthedCtx, type LaneAccess, lockLane } from "./context";
import { inventoryItems, laneCatalogue, understand } from "./inventory";
import { laneShops } from "./lanes";
import { balancesFor } from "./money";
import { applyFind, assignmentViews, planLane } from "./plan";
import { isAtRisk, sight, summaries } from "./orders";
import { findForOrder, liveHolds, queryLane, releaseHolds } from "./stock";

type H<K extends keyof Contract> = HandlerArgs<Contract[K]>;

const orderByCode = async (ctx: AuthedCtx, laneId: string, code: string) => {
  const o = one(await ctx.db.select().from(s.orders).where(and(eq(s.orders.laneId, laneId), eq(s.orders.code, code.toUpperCase().replace(/^KQ\s?-?/, "KQ-")))), `Order ${code}`);
  await sight(ctx, o.id); // same rules as opening the order
  return o;
};
const staffOnly = (a: LaneAccess) => { if (!a.isAdmin && !a.roles.includes("shopkeeper")) throw new AppError("forbidden", "Only lane shops can ask that."); };
/** A hosted model gets order codes, never customer names. Rules mode runs on this server, so it may use a first name. */
const customerLabel = (ctx: AuthedCtx, name: string | null) => (ctx.env.ai || !name ? "customer" : name.split(" ")[0]!);

async function explain(ctx: AuthedCtx, laneId: string, a: LaneAccess, q: { orderCode?: string; riderName?: string }): Promise<ExplainOut> {
  const none: ExplainOut = { found: false, trips: [], tripsSaved: 0, proven: false, strategy: null };
  let ids: string[] = [];
  if (q.orderCode) {
    const o = await orderByCode(ctx, laneId, q.orderCode);
    ids = (await ctx.db.select({ id: s.orderAssignments.assignmentId }).from(s.orderAssignments).where(and(eq(s.orderAssignments.orderId, o.id), eq(s.orderAssignments.active, true)))).map((r) => r.id);
  } else {
    staffOnly(a);
    const rows = await ctx.db.select({ id: s.riderAssignments.id, name: s.userProfiles.name }).from(s.riderAssignments).innerJoin(s.riders, eq(s.riders.id, s.riderAssignments.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId))
      .where(and(eq(s.riderAssignments.laneId, laneId), inArray(s.riderAssignments.status, ["assigned", "started", "completed"]))).orderBy(desc(s.riderAssignments.createdAt)).limit(40);
    const hit = q.riderName ? rows.find((r) => r.name.toLowerCase().includes(q.riderName!.toLowerCase())) : rows[0];
    ids = hit ? [hit.id] : [];
  }
  const trips = await assignmentViews(ctx, { ids }, { showCustomers: true });
  if (!trips[0]) return none;
  const t = trips[0], plan = one(await ctx.db.select().from(s.dispatchPlans).where(eq(s.dispatchPlans.id, t.planId)));
  const others = (await assignmentViews(ctx, { laneId, statuses: ["assigned", "started", "completed"], limit: 30 }, { showCustomers: false })).filter((x) => x.riderId !== t.riderId && Math.abs(Date.parse(x.createdAt) - Date.parse(t.createdAt)) < 20 * 60_000);
  const cand = await ctx.db.select({ c: s.candidateTrips, name: s.userProfiles.name }).from(s.candidateTrips).innerJoin(s.riders, eq(s.riders.id, s.candidateTrips.riderId)).innerJoin(s.userProfiles, eq(s.userProfiles.userId, s.riders.userId)).where(eq(s.candidateTrips.planId, plan.id)).orderBy(asc(s.candidateTrips.costMin));
  const dropIds = t.stops.flatMap((x) => (x.orderId ? [x.orderId] : [])), set = [...dropIds].sort().join(), alt = cand.find((x) => x.c.riderId !== t.riderId && [...x.c.orderIds].sort().join() === set);
  const runs = await ctx.db.select().from(s.solverRuns).where(eq(s.solverRuns.planId, plan.id)), kq = runs.find((r) => r.strategy === "kiranaq"), greedy = runs.find((r) => r.strategy === "greedy");
  const mayName = new Set((await ctx.db.select({ id: s.orders.id, origin: s.orders.originShopId, cust: s.orders.customerId }).from(s.orders).where(inArray(s.orders.id, dropIds))).filter((o) => a.shopIds.includes(o.origin) || o.cust === ctx.user.id).map((o) => o.id));
  return {
    found: true, tripsSaved: plan.tripsSaved, proven: kq?.proven ?? false,
    trips: [{
      rider: t.riderName, status: t.status, costMin: t.costMin, orders: t.stops.filter((x) => x.kind === "drop").map((x, i) => ({ code: t.orderCodes[i]!, customer: customerLabel(ctx, mayName.has(x.orderId!) ? x.title : null), etaMin: Math.round(minutesBetween(new Date(t.createdAt), new Date(x.etaAt)) * 10) / 10 })),
      stops: t.stops.filter((x) => x.kind === "pickup").map((x) => ({ shop: x.title, items: x.lines.map((l) => `${formatQty(l.qtyMilli, l.unit)} ${l.name}`) })),
      otherRiders: others.slice(0, 3).map((x) => ({ rider: x.riderName, busyWith: x.orderCodes, shops: x.stops.filter((y) => y.kind === "pickup").map((y) => y.title) })),
      bestAlternative: alt ? { rider: alt.name, extraMin: Math.max(0, alt.c.costMin - t.costMin) } : null,
    }],
    strategy: kq && greedy ? { kiranaqTrips: kq.trips, greedyTrips: greedy.trips, greedyGapPct: greedy.gapPct } : null,
  };
}

/** Every tool the assistant can use, as ordinary reads through the same access rules as the screens. */
async function execTool(ctx: AuthedCtx, laneId: string, tool: ToolName, raw: unknown): Promise<unknown> {
  const a = await laneAccess(ctx, laneId), input = MUNSHI_TOOLS[tool].input.parse(raw) as { text: string; orderCode: string; riderName?: string };
  switch (tool) {
    case "parse_order": {
      const p = await understand(ctx, input.text, await laneCatalogue(ctx, laneId), { useAi: false });
      return { lines: p.lines.map((l) => ({ heard: l.text, product: l.match?.name ?? null, quantity: l.quantity, unit: l.unit, sure: !l.review })) };
    }
    case "find_stock": {
      staffOnly(a);
      const p = await understand(ctx, input.text, await laneCatalogue(ctx, laneId), { useAi: false }), lines = p.lines.filter((l) => l.match && l.qtyMilli), shops = await laneShops(ctx, laneId);
      const offers = await tx(ctx, (c) => queryLane(c, { laneId, items: lines.map((l) => ({ productId: l.match!.productId, qtyMilli: l.qtyMilli! })), neededByMin: 10 }));
      return { items: lines.map((l) => ({ product: l.match!.name, asked: formatQty(l.qtyMilli!, l.unit ?? "unit"), shops: offers.filter((o) => o.productId === l.match!.productId).map((o) => ({ shop: shops.find((x) => x.id === o.shopId)!.name, canSupply: formatQty(o.qtyMilli, l.unit ?? "unit"), enough: o.qtyMilli >= l.qtyMilli! })) })) };
    }
    case "ledger_entry": {
      staffOnly(a);
      const o = await orderByCode(ctx, laneId, input.orderCode), shops = await laneShops(ctx, laneId), name = (id: string) => shops.find((x) => x.id === id)?.name ?? "a former member";
      const rows = (await ctx.db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.orderId, o.id))).filter((e) => [e.fromShopId, e.toShopId].some((x) => a.shopIds.includes(x)));
      return { entries: rows.map((e) => ({ from: name(e.fromShopId), to: name(e.toShopId), paise: e.amountPaise, item: e.sku, status: e.status })) };
    }
    case "explain": return explain(ctx, laneId, a, input);
    case "get_order_status": {
      const rows = input.orderCode ? [await orderByCode(ctx, laneId, input.orderCode)] : (await ctx.db.select().from(s.orders).where(and(eq(s.orders.laneId, laneId), inArray(s.orders.status, OPEN_ORDER_STATUSES))).orderBy(asc(s.orders.placedAt)).limit(40)).filter((o) => a.isAdmin || a.shopIds.includes(o.originShopId) || o.customerId === ctx.user.id);
      const sums = await summaries(ctx, rows, (o) => a.shopIds.includes(o.originShopId) || o.customerId === ctx.user.id);
      return { orders: rows.map((o, i) => ({ code: o.code, customer: customerLabel(ctx, sums[i]!.customerName), status: o.status, etaMin: o.etaAt && OPEN_ORDER_STATUSES.includes(o.status) ? Math.round(minutesBetween(ctx.now(), o.etaAt)) : null, promiseLeftMin: Math.round(o.promiseMin - minutesBetween(o.placedAt, ctx.now())), atRisk: isAtRisk(o, ctx.now()), rider: sums[i]!.riderName })) };
    }
    case "get_shop_balance": {
      staffOnly(a);
      const b = await balancesFor(ctx, laneId, a.shopIds), total = b.map((x) => ({ shop: x.counterparty, paise: x.pendingPaise + x.confirmedPaise }));
      return { shop: b[0]?.shopName ?? null, owes: total.filter((x) => x.paise > 0), owed: total.filter((x) => x.paise < 0).map((x) => ({ ...x, paise: -x.paise })), netPaise: total.reduce((t, x) => t + x.paise, 0) };
    }
    case "get_inventory_summary": {
      staffOnly(a);
      const items = (await Promise.all(a.shopIds.map((id) => inventoryItems(ctx, { shopId: id })))).flat(), shops = await laneShops(ctx, laneId);
      return { shop: shops.find((x) => x.id === a.shopIds[0])?.name ?? null, products: items.length, low: items.filter((i) => i.low).sort((x, y) => x.onHandMilli - y.onHandMilli).map((i) => ({ name: i.product.name, left: formatQty(Math.max(0, i.onHandMilli - i.heldMilli), i.product.unit) })) };
    }
    case "hold_stock": {
      const o = await orderByCode(ctx, laneId, input.orderCode); staffOnly(a);
      if (!["held", "needs_action"].includes(o.status)) throw new AppError("conflict", `${o.code} is not waiting for stock.`);
      return tx(ctx, async (c) => {
        await lockLane(c, laneId);
        const items = (await c.db.select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id))).filter((i) => i.status !== "removed");
        await releaseHolds(c, await liveHolds(c, [o.id]), "replanned");
        const r = await findForOrder(c, { laneId, orderId: o.id, items, promiseMin: o.promiseMin });
        await applyFind(c, o, r);
        return { ok: r.ok, message: r.ok ? `Stock for ${o.code} is held for 3 minutes.` : `The lane still cannot supply every item in ${o.code}.` };
      });
    }
    case "solve_dispatch": {
      await requireLaneAdmin(ctx, laneId);
      const id = await planLane(ctx, laneId, "munshi"), trips = id ? await assignmentViews(ctx, { planId: id }, { showCustomers: false }) : [];
      return { ok: !!id, message: id ? `New plan: ${trips.length} trip${trips.length === 1 ? "" : "s"}. ${trips.map((t) => `${t.riderName} takes ${t.orderCodes.join(", ")}`).join("; ")}.` : "No orders are waiting to be planned." };
    }
    case "notify": {
      const o = await orderByCode(ctx, laneId, input.orderCode), v = await sight(ctx, o.id);
      if (!v.isOrigin) throw new AppError("forbidden", "Only the shop that took the order can message its customer.");
      if (!o.customerId) throw new AppError("conflict", "This order was taken at the counter, so there is no app account to message.");
      const left = o.etaAt ? Math.max(1, Math.round(minutesBetween(ctx.now(), o.etaAt))) : null;
      // Fixed wording: the assistant cannot write to a customer in its own words.
      const body = o.status === "delivered" ? "Your order has been delivered." : o.status === "needs_action" ? "Some items are short. Open the order to decide." : left ? `Your order should arrive in about ${left} minutes.` : "Your order is being prepared.";
      await notify(ctx, [o.customerId], { type: "order", title: `Update on ${o.code}`, body, href: `/app/orders/${o.id}` });
      await emit(ctx, laneId, "order.updated", [`user:${o.customerId}`], { orderId: o.id });
      return { ok: true, message: `Sent to the customer of ${o.code}: "${body}"` };
    }
  }
}

type Trace = View<"ToolTraceView">;
const traceOf = (t: typeof s.aiToolCalls.$inferSelect): Trace => ({ id: t.id, tool: t.tool, input: t.input, output: t.output, ok: t.ok, error: t.error, ms: t.ms, needsConfirmation: isToolName(t.tool) && MUNSHI_TOOLS[t.tool].mutates && t.output === null && t.ok });
async function messageViews(ctx: AuthedCtx, rows: (typeof s.aiMessages.$inferSelect)[]): Promise<View<"MessageView">[]> {
  const calls = rows.length ? await ctx.db.select().from(s.aiToolCalls).where(inArray(s.aiToolCalls.messageId, rows.map((r) => r.id))).orderBy(asc(s.aiToolCalls.id)) : [];
  return rows.map((m) => ({ id: m.id, role: m.role, content: m.content, provider: m.provider, createdAt: m.createdAt.toISOString(), trace: calls.filter((c) => c.messageId === m.id).map(traceOf) }));
}
const ownConversation = async (ctx: AuthedCtx, id: string) => one(await ctx.db.select().from(s.aiConversations).where(and(eq(s.aiConversations.id, id), eq(s.aiConversations.userId, ctx.user.id))), "That conversation");

export async function chat(ctx: AuthedCtx, { body }: H<"ai.chat">) {
  await laneAccess(ctx, body.laneId);
  const conv = body.conversationId ? await ownConversation(ctx, body.conversationId) : (await ctx.db.insert(s.aiConversations).values({ userId: ctx.user.id, laneId: body.laneId, title: body.message.slice(0, 60) }).returning())[0]!;
  if (conv.laneId !== body.laneId) throw new AppError("bad_request", "That conversation belongs to another lane.");
  const history = (await ctx.db.select().from(s.aiMessages).where(eq(s.aiMessages.conversationId, conv.id)).orderBy(desc(s.aiMessages.id)).limit(10)).reverse();
  await ctx.db.insert(s.aiMessages).values({ conversationId: conv.id, role: "user", content: body.message });
  const ask = (provider: typeof ctx.env.ai) => askMunshi({ question: body.message, history, provider, exec: (tool, input) => execTool(ctx, body.laneId, tool, input) });
  let r: Awaited<ReturnType<typeof ask>>;
  const t0 = performance.now();
  try { r = await ask(ctx.env.ai); }
  catch (e) { // the AI service is down: answer from rules, and say which one answered
    await ctx.db.insert(s.aiUsageLogs).values({ userId: ctx.user.id, provider: ctx.env.ai!.name, model: ctx.env.ai!.model, purpose: "munshi", ms: performance.now() - t0, ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "failed" });
    r = await ask(null);
  }
  for (const c of r.calls) await ctx.db.insert(s.aiUsageLogs).values({ userId: ctx.user.id, provider: r.provider, model: c.model, purpose: "munshi", inputTokens: c.usage.inputTokens, outputTokens: c.usage.outputTokens, ms: c.ms, ok: true });
  const m = (await ctx.db.insert(s.aiMessages).values({ conversationId: conv.id, role: "assistant", content: r.text, provider: r.provider }).returning())[0]!;
  for (const t of r.trace) await ctx.db.insert(s.aiToolCalls).values({ messageId: m.id, userId: ctx.user.id, tool: t.tool, input: t.input ?? {}, output: t.output ?? null, ok: t.ok, error: t.error, ms: t.ms, createdAt: ctx.now() });
  await ctx.db.update(s.aiConversations).set({ updatedAt: ctx.now() }).where(eq(s.aiConversations.id, conv.id));
  return { conversationId: conv.id, message: (await messageViews(ctx, [m]))[0]! };
}
/** A person tapped Confirm. The call runs with that person's own permissions, once. */
export async function confirm(ctx: AuthedCtx, { params }: H<"ai.confirm">) {
  const call = one(await ctx.db.select({ t: s.aiToolCalls, conv: s.aiConversations }).from(s.aiToolCalls).innerJoin(s.aiMessages, eq(s.aiMessages.id, s.aiToolCalls.messageId)).innerJoin(s.aiConversations, eq(s.aiConversations.id, s.aiMessages.conversationId)).where(and(eq(s.aiToolCalls.id, params.id), eq(s.aiToolCalls.userId, ctx.user.id))), "That suggestion");
  if (!isToolName(call.t.tool) || !MUNSHI_TOOLS[call.t.tool].mutates) throw new AppError("bad_request", "That suggestion needs no confirmation.");
  if (ctx.now().getTime() - call.t.createdAt.getTime() > 15 * 60_000) throw new AppError("conflict", "That suggestion is more than 15 minutes old. Ask again.");
  const claimed = await ctx.db.update(s.aiToolCalls).set({ output: { running: true } }).where(and(eq(s.aiToolCalls.id, call.t.id), isNull(s.aiToolCalls.output), eq(s.aiToolCalls.ok, true))).returning();
  if (!claimed.length) throw new AppError("conflict", "That was already done.");
  const t0 = performance.now(); let text: string;
  try {
    const out = (await execTool(ctx, call.conv.laneId!, call.t.tool, call.t.input)) as { message: string };
    await ctx.db.update(s.aiToolCalls).set({ output: out, ms: performance.now() - t0 }).where(eq(s.aiToolCalls.id, call.t.id));
    text = out.message;
  } catch (e) {
    text = e instanceof AppError ? e.message : "That did not work. Please try again.";
    await ctx.db.update(s.aiToolCalls).set({ output: { failed: true }, ok: false, error: text, ms: performance.now() - t0 }).where(eq(s.aiToolCalls.id, call.t.id));
  }
  const m = (await ctx.db.insert(s.aiMessages).values({ conversationId: call.conv.id, role: "assistant", content: text, provider: "system" }).returning())[0]!;
  return { message: (await messageViews(ctx, [m]))[0]! };
}
export const conversations = async (ctx: AuthedCtx) => ctx.db.select({ id: s.aiConversations.id, title: s.aiConversations.title, updatedAt: s.aiConversations.updatedAt }).from(s.aiConversations).where(eq(s.aiConversations.userId, ctx.user.id)).orderBy(desc(s.aiConversations.updatedAt)).limit(30);
export async function conversation(ctx: AuthedCtx, { params }: H<"ai.conversation">) {
  const c = await ownConversation(ctx, params.id);
  return { id: c.id, title: c.title, messages: await messageViews(ctx, await ctx.db.select().from(s.aiMessages).where(eq(s.aiMessages.conversationId, c.id)).orderBy(asc(s.aiMessages.id)).limit(200)) };
}
