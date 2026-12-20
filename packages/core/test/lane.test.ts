import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, schema as s, sql } from "@kiranaq/database";
import { newId, proofMessage, sha256Hex, verifyProof } from "@kiranaq/shared";
import { handle, newCtx, runJobs } from "../src/index";
import { APP_URL, boot, bundleFor, caller, device, drop, laneOfFour, person, product, rideAll, signAll, type Device, type Four } from "./harness";

let t: Awaited<ReturnType<typeof boot>>, L: Four, lane: string, imranKey: Device, sureshKey: Device;
beforeAll(async () => { t = await boot(); L = await laneOfFour(t.app); lane = L.lane.id; imranKey = await device(L.imran); sureshKey = await device(L.suresh); });
afterAll(() => t.app.close());
const order = async (who = L.priya, items: Record<string, number> = { amul_taaza_500ml: 2, maggi_4pk: 1, tomato_loose: 0.5 }, extra: object = {}) =>
  who.call("orders.create", { body: { laneId: lane, items: await Promise.all(Object.entries(items).map(async ([sku, q]) => ({ productId: (await product(L.priya, lane, sku)).id, qtyMilli: q * 1000 }))), drop: drop(), ...extra } });
const finish = async () => { for (let i = 0; i < 3; i++) { await rideAll(L.imran, imranKey); await rideAll(L.suresh, sureshKey); } };
const stockOf = async (who: Four["sharma"], shopId: string, sku: string) => (await who.call("inventory.list", { shopId })).find((i) => i.product.sku === sku)!;

describe("an order no single shop can fill", () => {
  it("goes from order to proof to settlement, with stock and money adding up", async () => {
    const o = await order();
    expect(o).toMatchObject({ status: "planned", needsPooling: true, totalPaise: 2 * 2800 + 5600 + 2000 });
    expect(o.items.map((i) => i.shopName).sort()).toEqual(["Ganesh Fruits", "Lakshmi Provisions", "Sharma General"]);
    expect((await stockOf(L.lakshmi, L.shops.lakshmi.id, "amul_taaza_500ml"))).toMatchObject({ onHandMilli: 20_000, heldMilli: 2000 });

    const list = await L.lakshmi.call("shops.pickLists", { id: L.shops.lakshmi.id });
    expect(list[0]!.lines).toMatchObject([{ name: "Amul Taaza", qtyMilli: 2000 }]); // only her own items
    await L.lakshmi.call("shops.pack", { id: L.shops.lakshmi.id, assignmentId: list[0]!.assignmentId });
    const proofs = [...(await rideAll(L.imran, imranKey)), ...(await rideAll(L.suresh, sureshKey))];
    expect(proofs).toHaveLength(1); expect(proofs[0]).toMatchObject({ status: "verified", keyBacking: "software", simulated: false });
    expect((await L.priya.call("orders.get", { id: o.id })).status).toBe("delivered");
    expect((await stockOf(L.lakshmi, L.shops.lakshmi.id, "amul_taaza_500ml"))).toMatchObject({ onHandMilli: 18_000, heldMilli: 0 });

    const led = (await L.sharma.call("ledger.entries", { query: { laneId: lane } })).items;
    expect(led.map((e) => [e.toShop, e.amountPaise]).sort()).toEqual([["Ganesh Fruits", 2000], ["Lakshmi Provisions", 5600]]);
    // Nothing nets until both shops sign.
    expect((await L.sharma.call("settlements.run", { body: { laneId: lane } })).created).toBe(0);
    await signAll(L.sharma, await device(L.sharma), lane, L.shops.sharma.id);
    expect((await L.sharma.call("settlements.run", { body: { laneId: lane } })).created).toBe(0);
    await signAll(L.lakshmi, await device(L.lakshmi), lane, L.shops.lakshmi.id); await signAll(L.ganesh, await device(L.ganesh), lane, L.shops.ganesh.id);
    expect(await L.sharma.call("settlements.run", { body: { laneId: lane } })).toMatchObject({ created: 2, entries: 2, grossPaise: 7600, netPaise: 7600 });
    expect((await L.sharma.call("settlements.run", { body: { laneId: lane } })).created).toBe(0); // never twice

    const st = (await L.sharma.call("settlements.list", { query: { laneId: lane } })).items.find((x) => x.toShop === "Lakshmi Provisions")!;
    const intent = await L.sharma.call("settlements.intent", { id: st.id });
    expect(intent.uri).toContain("upi://pay?pa=lakshmiprovisions@okbank"); expect(intent.uri).toContain("am=56.00");
    expect((await L.sharma.call("settlements.list", { query: { laneId: lane } })).items.find((x) => x.id === st.id)!.status).toBe("intent_opened"); // a link is not a payment
    await expect(L.sharma.call("settlements.confirm", { id: st.id, body: { received: true } })).rejects.toThrow("Only the shop being paid");
    await L.sharma.call("settlements.markPaid", { id: st.id, body: { reference: "412345678901" } });
    expect((await L.lakshmi.call("settlements.confirm", { id: st.id, body: { received: true } })).status).toBe("settled");
    const bal = await L.sharma.call("ledger.balances", { query: { laneId: lane } });
    expect(bal.find((b) => b.counterparty === "Lakshmi Provisions")).toMatchObject({ pendingPaise: 0, confirmedPaise: 0 });
    expect(bal.find((b) => b.counterparty === "Ganesh Fruits")).toMatchObject({ confirmedPaise: 2000 });
    expect(await L.sharma.call("ledger.verify", { query: { laneId: lane } })).toMatchObject({ ok: true, checked: 2 });
  });
  it("notices a ledger row edited in the database", async () => {
    const e = (await t.app.db.select().from(s.ledgerEntries).limit(1))[0]!;
    await t.app.db.update(s.ledgerEntries).set({ amountPaise: e.amountPaise + 100 }).where(eq(s.ledgerEntries.id, e.id));
    const v = await L.ganesh.call("ledger.verify", { query: { laneId: lane } });
    expect(v.ok).toBe(false); expect(v.problems[0]).toMatchObject({ sequence: e.sequence, problem: "hash" });
    await t.app.db.update(s.ledgerEntries).set({ amountPaise: e.amountPaise }).where(eq(s.ledgerEntries.id, e.id));
  });
});

describe("privacy", () => {
  it("never shows a shop's stock to neighbours, customers or the lane admin", async () => {
    for (const w of [L.sharma, L.anand, L.imran, L.priya]) await expect(w.call("inventory.list", { shopId: L.shops.lakshmi.id })).rejects.toMatchObject({ status: w === L.sharma || w === L.anand ? 404 : 403 });
    const store = JSON.stringify(await L.priya.call("products.store", { query: { laneId: lane } }));
    expect(store).not.toMatch(/onHand|held|Lakshmi|Ganesh/);
    // Asked for 2 of 18, an offer says 2.
    await order(); const offers = await L.lakshmi.call("shops.offers", { id: L.shops.lakshmi.id });
    expect(Math.max(...offers.flatMap((o) => o.items.map((i) => i.offeredMilli)))).toBe(2000);
    await finish();
  });
  it("shows customer details only to the customer, the order-taking shop and the rider", async () => {
    const o = await order(L.priya, { bread_400g: 1 }, { originShopId: L.shops.anand.id, note: "Ring twice" });
    expect((await L.anand.call("orders.get", { id: o.id })).customerName).toBe("Priya Nair");
    const admin = await L.sharma.call("orders.get", { id: o.id });
    expect(admin).toMatchObject({ customerName: null, dropAddress: null, drop: null, note: null });
    await expect(L.lakshmi.call("orders.get", { id: o.id })).rejects.toMatchObject({ status: 404 });
    await expect(L.rahul.call("orders.get", { id: o.id })).rejects.toMatchObject({ status: 404 });
    expect((await L.rahul.call("orders.list", { query: { laneId: lane } })).items).toHaveLength(0);
    await finish();
    const p = (await L.priya.call("orders.get", { id: o.id })).proofId!;
    const pub = await caller(t.app)("proofs.verify", { id: p });
    expect(pub.status).toBe("verified"); expect(JSON.stringify(pub)).not.toMatch(/Priya|Imran|Suresh|11th Cross|latitude/);
  });
  it("shows a shop only the ledger entries it is part of", async () => {
    const g = (await L.ganesh.call("ledger.entries", { query: { laneId: lane } })).items;
    expect(g.length).toBeGreaterThan(0); expect(g.every((e) => [e.fromShop, e.toShop].includes("Ganesh Fruits"))).toBe(true);
    await expect(L.priya.call("ledger.entries", { query: { laneId: lane } })).rejects.toMatchObject({ status: 403 });
  });
  it("keeps strangers out of the lane", async () => {
    const x = await person(t.app, "Stranger", "shopkeeper");
    for (const f of [() => x.call("lanes.get", { id: lane }), () => x.call("orders.list", { query: { laneId: lane } }), () => x.call("dispatch.current", { laneId: lane }), () => x.call("analytics.overview", { query: { laneId: lane } })]) await expect(f()).rejects.toMatchObject({ status: 404 });
    await expect(caller(t.app)("auth.me")).rejects.toMatchObject({ status: 401 });
    await expect(L.lakshmi.call("dispatch.run", { laneId: lane })).rejects.toMatchObject({ status: 403 });
    await expect(L.sharma.call("users.list")).rejects.toMatchObject({ status: 403 });
  });
});

describe("stock promises", () => {
  it("never sells the same item twice, whatever order requests arrive in", async () => {
    const before = await stockOf(L.anand, L.shops.anand.id, "bread_400g"), n = before.onHandMilli / 1000;
    const rs = await Promise.all(Array.from({ length: n + 3 }, (_, i) => order(i % 2 ? L.priya : L.rahul, { bread_400g: 1 }).catch((e: Error) => e)));
    const good = rs.filter((r) => !(r instanceof Error) && r.status !== "needs_action"), now = await stockOf(L.anand, L.shops.anand.id, "bread_400g");
    expect(good.length).toBeLessThanOrEqual(n); expect(now.heldMilli).toBeLessThanOrEqual(now.onHandMilli);
    for (const r of rs) if (!(r instanceof Error)) { const v = await L.priya.call("orders.get", { id: r.id }).catch(() => L.rahul.call("orders.get", { id: r.id })); if (v.can.cancel) await (v.customerName === "Priya Nair" ? L.priya : L.rahul).call("orders.cancel", { id: r.id }); }
    expect((await stockOf(L.anand, L.shops.anand.id, "bread_400g")).heldMilli).toBe(0); // cancelling gives everything back
  });
  it("says what is short, capped at what was asked, and lets the customer shrink the order", async () => {
    const o = await order(L.priya, { tomato_loose: 99, parle_g: 1 });
    expect(o.status).toBe("needs_action");
    const short = o.items.find((i) => i.status === "unavailable")!;
    expect(short.name).toBe("Tomato"); expect(short.availableMilli).toBeLessThanOrEqual(5000);
    await expect(L.priya.call("orders.resolve", { id: o.id, body: { items: [{ orderItemId: short.id, qtyMilli: 200_000 }] } })).rejects.toThrow("only reduce");
    const r = await L.priya.call("orders.resolve", { id: o.id, body: { items: [{ orderItemId: short.id, qtyMilli: 500 }] } });
    expect(r.status).toBe("planned"); expect(r.totalPaise).toBe(2000 + 1000);
    await finish();
  });
  it("re-plans when a shop finds the shelf empty", async () => {
    const o = await order(L.priya, { eggs_loose: 6 });
    const from = o.items[0]!.shopName === "Anand Bakery" ? [L.anand, L.shops.anand.id, "Lakshmi Provisions"] as const : [L.lakshmi, L.shops.lakshmi.id, "Anand Bakery"] as const;
    await from[0].call("shops.cannotSupply", { id: from[1], orderItemId: o.items[0]!.id });
    const v = await L.priya.call("orders.get", { id: o.id });
    expect(v.status).toBe("planned"); expect(v.items[0]!.shopName).toBe(from[2]);
    expect((await stockOf(from[0], from[1], "eggs_loose")).onHandMilli).toBe(0);
    await from[0].call("inventory.adjust", { id: (await stockOf(from[0], from[1], "eggs_loose")).id, body: { deltaMilli: 30_000, reason: "restock" } });
    await finish();
  });
  it("frees holds that outlive three minutes when no rider is free", async () => {
    for (const w of [L.imran, L.suresh]) await w.call("riders.availability", { body: { laneId: lane, available: false } });
    const o = await order(L.priya, { maggi_4pk: 1 });
    expect(o.status).toBe("held"); expect((await stockOf(L.sharma, L.shops.sharma.id, "maggi_4pk")).heldMilli).toBe(1000);
    await L.sharma.call("lanes.update", { id: lane, body: { autoDispatch: false } });
    t.pass(4); expect((await runJobs(newCtx(t.app))).expiredHolds).toBeGreaterThan(0);
    expect((await stockOf(L.sharma, L.shops.sharma.id, "maggi_4pk")).heldMilli).toBe(0);
    await L.sharma.call("lanes.update", { id: lane, body: { autoDispatch: true } });
    for (const w of [L.imran, L.suresh]) await w.call("riders.availability", { body: { laneId: lane, available: true } });
    expect((await L.priya.call("orders.get", { id: o.id })).status).toBe("planned"); // a rider came on duty
    await finish();
  });
});

describe("proofs", () => {
  it("rejects a wrong key, flags a wrong place, and catches a changed record", async () => {
    const o = await order(L.priya, { parle_g: 1 }), w = (await L.imran.call("riders.trips")).length ? L.imran : L.suresh, key = w === L.imran ? imranKey : sureshKey, trip = (await w.call("riders.trips"))[0]!;
    const dropStop = trip.stops.find((x) => x.kind === "drop")!, b = bundleFor(dropStop, trip.riderId);
    await w.call("delivery.start", { assignmentId: trip.id });
    await expect(w.call("delivery.complete", { stopId: dropStop.id, body: { bundle: b, signature: key.sign(proofMessage(b)), deviceId: key.id } })).rejects.toThrow("Collect everything");
    for (const st of trip.stops.filter((x) => x.kind === "pickup")) await w.call("delivery.pickup", { stopId: st.id });
    await expect(w.call("delivery.complete", { stopId: dropStop.id, body: { bundle: b, signature: (w === L.imran ? sureshKey : imranKey).sign(proofMessage(b)), deviceId: key.id } })).rejects.toThrow("signature does not match");
    const sim = { ...b, simulated: true };
    await expect(w.call("delivery.complete", { stopId: dropStop.id, body: { bundle: sim, signature: key.sign(proofMessage(sim)), deviceId: key.id } })).rejects.toThrow("simulated proof");
    const far = bundleFor({ ...dropStop, lat: dropStop.lat + 0.01 }, trip.riderId, { photo_sha256: sha256Hex(new TextEncoder().encode("the real photo")) });
    const r = await w.call("delivery.complete", { stopId: dropStop.id, body: { bundle: far, signature: key.sign(proofMessage(far)), deviceId: key.id } });
    expect(r.proof.status).toBe("flagged"); expect(r.trip.status).toBe("completed");

    await expect(w.call("proofs.addPhoto", { id: r.proof.id, body: { base64: Buffer.from("another photo").toString("base64") } })).rejects.toThrow("not the photo");
    await w.call("proofs.addPhoto", { id: r.proof.id, body: { base64: Buffer.from("the real photo").toString("base64") } });
    expect(Buffer.from((await L.priya.call("proofs.photo", { id: r.proof.id })).base64, "base64").toString()).toBe("the real photo");
    await expect(L.lakshmi.call("proofs.photo", { id: r.proof.id })).rejects.toMatchObject({ status: 404 });

    await L.priya.call("orders.dispute", { id: o.id, body: { reason: "Nothing arrived at my door" } });
    const pv = await L.sharma.call("proofs.get", { id: r.proof.id }); expect(pv.disputes[0]!.status).toBe("open");
    await L.sharma.call("proofs.resolveDispute", { id: pv.disputes[0]!.id, body: { accept: true, resolution: "We will send it again" } });

    await t.app.db.execute(sql`update delivery_proofs set bundle = jsonb_set(bundle, '{gps,latitude}', '13.0045') where id = ${r.proof.id}`);
    const pub = await caller(t.app)("proofs.verify", { id: r.proof.id });
    expect(pub.status).toBe("invalid"); expect(pub.checks.filter((c) => c.ok === false).map((c) => c.id)).toContain("signature");
    expect(verifyProof({ bundle: far, signature: pv.signature, publicKey: pv.publicKey, storedHash: pv.bundleHash, keyBacking: "software" }).checks[1]!.ok).toBe(true); // anyone can check it themselves
  });
});

describe("offline work", () => {
  it("applies each queued command once, in order, and reports conflicts without changing anything", async () => {
    const item = await stockOf(L.sharma, L.shops.sharma.id, "parle_g"), ev = (deltaMilli: number) => ({ eventId: newId(), occurredAt: new Date(Date.now() - 600_000).toISOString(), command: { type: "inventory.adjust" as const, payload: { itemId: item.id, deltaMilli, reason: "sale" as const } } });
    const events = [ev(-2000), ev(-999_000), ev(-1000)];
    const a = await L.sharma.call("sync.push", { body: { deviceId: "phone-1", events } });
    expect(a.results.map((r) => r.result)).toEqual(["applied", "conflict", "applied"]);
    const b = await L.sharma.call("sync.push", { body: { deviceId: "phone-1", events } }); // the reply was lost, so the phone sends it all again
    expect(b.results.map((r) => r.result)).toEqual(["applied", "conflict", "applied"]);
    expect((await stockOf(L.sharma, L.shops.sharma.id, "parle_g")).onHandMilli).toBe(item.onHandMilli - 3000);
    const c = await L.sharma.call("sync.conflicts"); expect(c).toHaveLength(1);
    await L.sharma.call("sync.resolve", { id: c[0]!.eventId }); expect(await L.sharma.call("sync.conflicts")).toHaveLength(0);
    const stolen = await L.lakshmi.call("sync.push", { body: { deviceId: "x", events: [ev(-1000)] } }); // someone else's stock
    expect(stolen.results[0]!.result).toBe("rejected");
  });
  it("accepts a whole trip ridden without a signal", async () => {
    const o = await order(L.priya, { parle_g: 1, onion_loose: 1 }), w = (await L.imran.call("riders.trips")).length ? L.imran : L.suresh, key = w === L.imran ? imranKey : sureshKey;
    const cache = await w.call("sync.pull"), trip = cache.trips[0]!, d = trip.stops.find((x) => x.kind === "drop")!, at = t.app.now().toISOString(), b = bundleFor(d, trip.riderId, { timestamp: at });
    const e = (command: any) => ({ eventId: newId(), occurredAt: at, command });
    t.pass(45); // the phone finds a signal much later
    const r = await w.call("sync.push", { body: { deviceId: "rider", events: [e({ type: "trip.start", payload: { assignmentId: trip.id } }), ...trip.stops.filter((x) => x.kind === "pickup").map((x) => e({ type: "trip.pickup", payload: { stopId: x.id } })), e({ type: "trip.deliver", payload: { stopId: d.id, bundle: b, signature: key.sign(proofMessage(b)), deviceId: key.id } })] } });
    expect(r.results.every((x) => x.result === "applied")).toBe(true);
    const v = await L.priya.call("orders.get", { id: o.id });
    expect(v.status).toBe("delivered"); expect(new Date(v.deliveredAt!).toISOString()).toBe(at); // when it happened, not when it synced
    expect(JSON.stringify(cache.lane)).not.toContain("onHand"); expect(cache.inventory).toHaveLength(0);
  });
  it("queues orders through the same rules", async () => {
    const p = await product(L.priya, lane, "parle_g"), e = { eventId: newId(), occurredAt: new Date().toISOString(), command: { type: "order.create" as const, payload: { laneId: lane, items: [{ productId: p.id, qtyMilli: 1000 }], drop: drop() } } };
    const r = await L.priya.call("sync.push", { body: { deviceId: "c", events: [e, e] } });
    expect(r.results.map((x) => x.result)).toEqual(["applied", "applied"]);
    const id = (r.results[0]!.data as { id: string }).id; expect((r.results[1]!.data as { id: string }).id).toBe(id);
    expect((await L.priya.call("orders.get", { id })).status).toBe("planned"); await finish();
  });
});

describe("requests", () => {
  const raw = (path: string, init: RequestInit) => handle(t.app, new Request(`${APP_URL}/api${path}`, init));
  it("returns the first answer to a retried order", async () => {
    const key = newId(), p = await product(L.priya, lane, "parle_g"), body = { laneId: lane, items: [{ productId: p.id, qtyMilli: 1000 }], drop: drop() };
    const a = await L.priya.call("orders.create", { body, key }), b = await L.priya.call("orders.create", { body, key });
    expect(b.id).toBe(a.id);
    await expect(L.priya.call("orders.create", { body: { ...body, note: "changed" }, key })).rejects.toMatchObject({ status: 422 });
    await L.priya.call("orders.cancel", { id: a.id });
  });
  it("keeps the session in an HttpOnly cookie and refuses writes from other sites", async () => {
    const r = await raw("/auth/login", { method: "POST", body: JSON.stringify({ email: L.priya.email, password: "correct horse battery" }), headers: { origin: APP_URL } });
    const cookie = r.headers.get("set-cookie")!; expect(cookie).toMatch(/HttpOnly; SameSite=Lax/); expect(((await r.json()) as any).token).toBeNull();
    const c = cookie.split(";")[0]!;
    expect((await raw("/auth/me", { headers: { cookie: c } })).status).toBe(200);
    expect((await raw("/notifications/read", { method: "POST", headers: { cookie: c, origin: "https://evil.example" } })).status).toBe(403);
    expect((await raw("/notifications/read", { method: "POST", headers: { cookie: c, origin: APP_URL } })).status).toBe(200);
    await raw("/auth/logout", { method: "POST", headers: { cookie: c, origin: APP_URL } });
    expect((await raw("/auth/me", { headers: { cookie: c } })).status).toBe(401);
  });
  it("limits password guessing, hides internals, and checks input", async () => {
    const call = caller(t.app), tries = [];
    for (let i = 0; i < 12; i++) tries.push(await call("auth.login", { body: { email: L.rahul.email, password: `wrong-${i}` } }).catch((e: { status: number }) => e.status));
    expect(tries.slice(0, 3)).toEqual([401, 401, 401]); expect(tries.at(-1)).toBe(429);
    expect((await raw("/orders/not-a-uuid", { headers: { authorization: `Bearer ${L.priya.token}` } })).status).toBe(404);
    expect((await raw("/orders", { method: "POST", body: "{", headers: { authorization: `Bearer ${L.priya.token}` } })).status).toBe(400);
    expect((await raw("/jobs", { method: "POST" })).status).toBe(404);
    expect((await raw("/jobs", { method: "POST", headers: { authorization: "Bearer cron-secret-cron-secret" } })).status).toBe(200);
  });
  it("resets a password once and signs out every device", async () => {
    const w = await person(t.app, "Forgetful", "customer"); t.pass(2);
    const { devLink } = await caller(t.app)("auth.forgot", { body: { email: w.email } }), token = new URL(devLink!).searchParams.get("token")!;
    expect((await caller(t.app)("auth.forgot", { body: { email: "nobody@example.com" } })).ok).toBe(true);
    await caller(t.app)("auth.reset", { body: { token, password: "a brand new password" } });
    await expect(w.call("auth.me")).rejects.toMatchObject({ status: 401 });
    await expect(caller(t.app)("auth.reset", { body: { token, password: "another password" } })).rejects.toThrow("already used");
    expect((await caller(t.app)("auth.login", { body: { email: w.email, password: "a brand new password", client: "mobile" } })).token).toBeTruthy();
  });
  it("streams only the events a person may see", async () => {
    const read = async (w: Four["priya"], act: () => Promise<unknown>) => {
      const ac = new AbortController(), r = await raw(`/events?laneId=${lane}`, { headers: { authorization: `Bearer ${w.token}` }, signal: ac.signal }), rd = r.body!.getReader(), dec = new TextDecoder(); let text = "";
      const pump = (async () => { for (;;) { const x = await rd.read(); if (x.done) return; text += dec.decode(x.value); } })();
      await act(); await new Promise((ok) => setTimeout(ok, 200)); ac.abort(); await pump; return text;
    };
    let id = "";
    const mine = await read(L.priya, async () => { id = (await order(L.priya, { parle_g: 1 })).id; });
    expect(mine).toContain("order.created"); expect(mine).toContain(id);
    const other = await read(L.rahul, async () => { await L.priya.call("orders.cancel", { id }); });
    expect(other).not.toContain(id);
  });
});

describe("Munshi without an AI key", () => {
  it("explains a dispatch from records and runs a change only after a tap", async () => {
    const o = await order(L.priya), ask = (message: string, w = L.sharma) => w.call("ai.chat", { body: { laneId: lane, message } });
    const why = await ask(`${o.code} ke liye rider kyun bheja?`);
    expect(why.message.provider).toBe("rules"); expect(why.message.content).toMatch(/Imran|Suresh/); expect(why.message.trace[0]).toMatchObject({ tool: "explain", ok: true });
    expect((await ask("What do I owe my neighbours?")).message.content).toMatch(/₹/);
    expect((await ask("What is running low?", L.ganesh)).message.trace[0]!.tool).toBe("get_inventory_summary");
    const sug = (await ask("optimise dispatch please")).message.trace[0]!;
    expect(sug).toMatchObject({ tool: "solve_dispatch", needsConfirmation: true, output: null });
    const plans = (await L.sharma.call("dispatch.plans", { laneId: lane, query: { limit: 100 } })).items.length;
    expect((await L.sharma.call("ai.confirm", { id: sug.id! })).message.content).toMatch(/New plan/);
    expect((await L.sharma.call("dispatch.plans", { laneId: lane, query: { limit: 100 } })).items.length).toBe(plans + 1);
    await expect(L.sharma.call("ai.confirm", { id: sug.id! })).rejects.toThrow("already done");
    await expect(L.lakshmi.call("ai.confirm", { id: sug.id! })).rejects.toMatchObject({ status: 404 });
    expect((await ask(`status ${o.code}`, L.rahul)).message.content).toMatch(/not found/);
    await finish();
  });
});

describe("numbers", () => {
  it("reports what actually happened, and money only for your own shops", async () => {
    const q = { query: { laneId: lane, days: 7 } }, a = await L.sharma.call("analytics.overview", q), real = await t.app.db.select().from(s.orders).where(eq(s.orders.laneId, lane));
    const done = real.filter((x) => x.status === "delivered");
    expect(a.completed).toBe(done.length); expect(a.revenuePaise).toBe(done.filter((x) => x.originShopId === L.shops.sharma.id).reduce((n, x) => n + x.totalPaise, 0)); expect(a.simulated).toBe(false);
    expect((await L.lakshmi.call("analytics.overview", q)).revenuePaise).toBe(0);
    const ser = await L.sharma.call("analytics.series", q); expect(ser).toHaveLength(7); expect(ser.reduce((n, x) => n + x.delivered, 0)).toBe(done.length);
    const br = await L.sharma.call("analytics.breakdown", q);
    expect(br.shops.filter((x) => x.suppliedPaise !== null).map((x) => x.name)).toEqual(["Sharma General"]); expect(br.solver.map((x) => x.strategy)).toEqual(["exact", "greedy", "kiranaq"]); expect(br.offline.conflicts).toBe(1);
    expect((await L.lakshmi.call("analytics.breakdown", q)).shops).toHaveLength(1);
    const home = await L.sharma.call("shops.home", { id: L.shops.sharma.id }); expect(home.products).toBe(2); expect(home.todayOrders).toBeGreaterThan(0);
    await t.app.db.insert(s.userRoles).values({ userId: L.anand.me.user.id, role: "platform_admin" });
    const api = await L.anand.call("analytics.api"); expect(api.find((x) => x.action === "orders.create")!.p95).toBeGreaterThan(0);
    await expect(L.anand.call("inventory.list", { shopId: L.shops.lakshmi.id })).rejects.toMatchObject({ status: 404 }); // not even a platform admin
  });
  it("bills nobody, and records what a plan costs", async () => {
    const sub = await L.ganesh.call("plans.subscription", { shopId: L.shops.ganesh.id }); expect(sub).toMatchObject({ status: "trial", plan: { code: "lane", pricePaise: 29_900 } });
    await expect(L.ganesh.call("plans.change", { shopId: L.shops.ganesh.id, body: { plan: "solo" } })).rejects.toThrow("Leave the lane first");
    t.pass(31 * 24 * 60); await runJobs(newCtx(t.app));
    const w = (await caller(t.app)("auth.login", { body: { email: L.ganesh.email, password: "correct horse battery", client: "mobile" } })).token!;
    expect(await caller(t.app, w)("plans.subscription", { shopId: L.shops.ganesh.id })).toMatchObject({ status: "active", records: [{ amountPaise: 29_900, status: "due" }] });
  });
});
