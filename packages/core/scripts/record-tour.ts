/**
 * Records the sample data behind /tryme. The tour shows the real web screens, so it needs real answers for them.
 * This seeds a throwaway lane, plays one evening through the real services, and at each moment saves what the API
 * told each person. Run it again when a screen starts to need something new.
 *   pnpm record:tour
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client, type View } from "@kiranaq/api-client";
import { actAs, createApp, handle, newCtx, simulatedDelivery, simulatedLedgerSign } from "../src/index";

const core = join(import.meta.dirname, ".."), out = join(core, "../../apps/web/components/tryme/recording"), dataDir = mkdtempSync(join(tmpdir(), "kiranaq-tour-")), password = "tour-recording-only", appUrl = "https://kiranaq.example";
/* Everything that could reach a real database or service is switched off before the app starts. */
for (const k of ["DATABASE_URL", "REDIS_URL", "GROK_API_KEY", "RESEND_API_KEY", "STORAGE_ENDPOINT"]) process.env[k] = "";
Object.assign(process.env, { DATA_DIR: dataDir, AUTH_SECRET: "tour-recording-only-tour-recording-only", SEED_PASSWORD: password, NEXT_PUBLIC_APP_URL: appUrl });
const seeded = spawnSync(process.execPath, ["--import", "tsx", join(core, "scripts/seed.ts")], { cwd: core, env: process.env, stdio: ["ignore", "ignore", "inherit"] });
if (seeded.status !== 0) throw new Error("the lane could not be seeded");

const clock = { at: Date.now() }, app = await createApp({ now: () => new Date(clock.at), settings: { ai: null, mail: null, push: null }, migrate: true }), ctx = newCtx(app);
const pass = (seconds: number) => { clock.at += seconds * 1000; };
const caller = (token?: string): Client => createClient({ baseUrl: appUrl, token: () => token, fetch: ((u: string, i?: RequestInit) => handle(app, new Request(u, i))) as typeof fetch });
interface Person { call: Client; id: string; shopId: string; me: () => Promise<View<"MeView">> }
const people = new Map<string, Person>();
for (const key of ["sharma", "lakshmi", "ganesh", "anand", "imran", "suresh", "priya", "rahul", "neha"]) {
  const r = await caller()("auth.login", { body: { email: `${key}@demo.kiranaq.local`, password, client: "mobile" } }), call = caller(r.token!);
  people.set(key, { call, id: r.me.user.id, shopId: r.me.shops[0]?.id ?? "", me: () => call("auth.me") });
}
const who = (k: string) => people.get(k)!, sharma = who("sharma"), priya = who("priya"), SHOPS = ["sharma", "lakshmi", "ganesh", "anand"];
const laneId = (await sharma.me()).lanes[0]!.id;

type Answers = Record<string, unknown>;
const scenes: Record<string, Record<string, { at: string; me: unknown; answers: Answers }>> = { shop: {}, customer: {}, rider: {} };
/** `name?key=value` marks the answer for one filter. The plain name is the answer for everything else. */
async function scene(side: "shop" | "customer" | "rider", name: string, p: Person, ask: Record<string, Promise<unknown> | (() => Promise<unknown>)>) {
  const answers: Answers = {};
  for (const [k, v] of Object.entries(ask)) answers[k] = await (typeof v === "function" ? v() : v);
  scenes[side]![name] = { at: new Date(clock.at).toISOString(), me: await p.me(), answers };
}
const lane = (p: Person) => () => p.call("lanes.get", { id: laneId }), current = () => sharma.call("dispatch.current", { laneId }), overview = (days: number) => () => sharma.call("analytics.overview", { query: { laneId, days } });
const shopHome = { "shops.home": () => sharma.call("shops.home", { id: sharma.shopId }), "shops.pickLists": () => sharma.call("shops.pickLists", { id: sharma.shopId, query: {} }), "shops.offers": () => sharma.call("shops.offers", { id: sharma.shopId }) };
const ledger = { "ledger.entries": () => sharma.call("ledger.entries", { query: { laneId, limit: 8 } }), "ledger.entries?status=pending": () => sharma.call("ledger.entries", { query: { laneId, status: "pending", limit: 100 } }), "ledger.balances": () => sharma.call("ledger.balances", { query: { laneId } }), "ledger.verify": () => sharma.call("ledger.verify", { query: { laneId } }) };
const settlements = () => sharma.call("settlements.list", { query: { laneId, limit: 5 } });

/* Before the evening: yesterday's leftovers are signed and settled, so tonight's numbers are only tonight's. */
async function signAll() {
  for (const e of (await Promise.all(SHOPS.map((k) => who(k).call("ledger.entries", { query: { laneId, status: "pending", limit: 100 } })))).flatMap((r) => r.items).filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i))
    for (const id of [e.fromShopId, e.toShopId]) await simulatedLedgerSign(await actAs(ctx, who(SHOPS.find((k) => who(k).shopId === id)!).id), id, e);
}
async function settleAll() {
  for (const k of SHOPS) for (const x of (await who(k).call("settlements.list", { query: { laneId, limit: 100 } })).items) if (x.iAmPayer && x.status !== "settled") {
    await who(k).call("settlements.markPaid", { id: x.id, body: { reference: "SIMULATED" } });
    await who(SHOPS.find((s) => who(s).shopId === x.toShopId)!).call("settlements.confirm", { id: x.id, body: { received: true } });
  }
}
await signAll(); await sharma.call("settlements.run", { body: { laneId } }); await settleAll();
for (const k of ["imran", "suresh"]) await who(k).call("riders.location", { body: { lat: 13.0031, lng: 77.5703 } });
pass(60);

/* 1. The lane is open and nobody has ordered yet */
await scene("shop", "open", sharma, {
  "analytics.overview": overview(7), "analytics.series": () => sharma.call("analytics.series", { query: { laneId, days: 7, bucket: "day" } }), "lanes.get": lane(sharma), "dispatch.current": current, "orders.list": () => sharma.call("orders.list", { query: { laneId, open: "true", limit: 8 } }),
  "inventory.list": () => sharma.call("inventory.list", { shopId: sharma.shopId, query: {} }), "billing.parse": () => sharma.call("billing.parse", { shopId: sharma.shopId, body: { text: "do Maggi 4-pack, ek kilo cheeni aur teen Parle-G", channel: "counter" } }),
  "lanes.invite": () => sharma.call("lanes.invite", { id: laneId, body: { role: "shopkeeper", maxUses: 1 } }), "sync.conflicts": () => sharma.call("sync.conflicts"),
});
const SAID = "Bhaiya do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar bhej do";
const order = async (key: string, from: string, text: string, channel: "voice" | "text" | "share") => {
  const p = who(key), me = (await p.me()).user, read = await p.call("orders.parse", { body: { laneId, text, channel } });
  const o = await p.call("orders.create", { body: { laneId, originShopId: who(from).shopId, items: read.lines.flatMap((l) => (l.match && l.qtyMilli ? [{ productId: l.match.productId, qtyMilli: l.qtyMilli }] : [])), drop: { lat: me.lat!, lng: me.lng!, address: me.address! }, channel, envelopeId: read.envelopeId ?? undefined } });
  return { o, read };
};
const store = { "products.store": await priya.call("products.store", { query: { laneId, q: "" } }), "lanes.get": await priya.call("lanes.get", { id: laneId }) };
const opened = { at: new Date(clock.at).toISOString(), me: await priya.me() };

/* 2. Three orders inside a minute, planned together */
const mine = await order("priya", "sharma", SAID, "voice"); scenes.customer!.store = { ...opened, answers: { ...store, "orders.parse": mine.read } };
pass(20); await order("rahul", "lakshmi", "1 bread, 1 parle g and 6 eggs", "text");
pass(20); await order("neha", "sharma", "onderadu haalu, ondu bread mattu ardha kg eerulli", "share");
pass(10);
const orderId = mine.o.id, trips = await current(), trip = trips.find((t) => t.orderCodes.includes(mine.o.code))!, riderKey = trip.riderName.startsWith("Imran") ? "imran" : "suresh", rider = who(riderKey), plans = () => sharma.call("dispatch.plans", { laneId, query: { limit: 6 } });
const chat = await sharma.call("ai.chat", { body: { laneId, message: "Why did the last rider get that trip?" } });
await scene("shop", "planned", sharma, {
  ...shopHome, "dispatch.current": current, "dispatch.plans": plans, "lanes.get": lane(sharma), "dispatch.plan": async () => sharma.call("dispatch.plan", { id: (await plans()).items[0]!.id }),
  "orders.list": () => sharma.call("orders.list", { query: { laneId, open: "true", limit: 30 } }), "ai.chat": async () => chat, "ai.conversation": () => sharma.call("ai.conversation", { id: chat.conversationId }), "ai.conversations": () => sharma.call("ai.conversations"), health: () => sharma.call("health"),
});
await scene("customer", "planned", priya, { "orders.get": () => priya.call("orders.get", { id: orderId }) });

/* 3. Packed, collected, delivered. The first stop is the hub itself, so the rider must leave at once to be on time. */
const ride = { "riders.trips": () => rider.call("riders.trips"), "lanes.get": lane(rider), "riders.stats": () => rider.call("riders.stats", { query: { days: 30 } }) };
pass(8);
for (const k of SHOPS) for (const l of await who(k).call("shops.pickLists", { id: who(k).shopId, query: {} })) await who(k).call("shops.pack", { id: who(k).shopId, assignmentId: l.assignmentId });
await scene("rider", "ready", rider, ride);
pass(4);
for (const t of trips) await who(t.riderName.startsWith("Imran") ? "imran" : "suresh").call("delivery.start", { assignmentId: t.id });
await scene("rider", "started", rider, ride);
const wait = (iso: string) => { clock.at = Math.max(clock.at + 5_000, Date.parse(iso)); };
for (const s of trip.stops) if (s.kind === "pickup") { wait(s.etaAt); await rider.call("delivery.pickup", { stopId: s.id }); await rider.call("riders.location", { body: { lat: s.lat, lng: s.lng } }); }
// The rider may carry someone else's order too. The tour picks up again when Priya's door is next.
for (const s of trip.stops) if (s.kind === "drop" && s.orderId !== orderId) { wait(s.etaAt); await simulatedDelivery(await actAs(ctx, rider.id), s.id); await rider.call("riders.location", { body: { lat: s.lat, lng: s.lng } }); }
await scene("rider", "collected", rider, ride);
await scene("customer", "coming", priya, { "orders.get": () => priya.call("orders.get", { id: orderId }) });
for (const t of trips) for (const s of t.stops) if (s.orderId === orderId || t !== trip) {
  const k = t.riderName.startsWith("Imran") ? "imran" : "suresh"; if (t === trip) wait(s.etaAt);
  if (s.kind === "pickup") await who(k).call("delivery.pickup", { stopId: s.id }); else await simulatedDelivery(await actAs(ctx, who(k).id), s.id);
}
pass(20);
/* The database stamps each check with the real time, which this clock has left behind. */
const proof = async (p: Person) => { const v = await p.call("proofs.get", { id: proofId }); return { ...v, history: v.history.slice(-1).map((h) => ({ ...h, at: v.receivedAt })) }; };
const proofId = (await priya.call("orders.get", { id: orderId })).proofId!;
await scene("customer", "delivered", priya, { "orders.get": () => priya.call("orders.get", { id: orderId }), "orders.pay": () => priya.call("orders.pay", { id: orderId }), "proofs.get": () => proof(priya), "proofs.verify": () => caller()("proofs.verify", { id: proofId }) });
await scene("rider", "delivered", rider, { ...ride, "riders.trips?history=true": () => rider.call("riders.trips", { query: { history: "true" } }), "proofs.get": () => proof(rider) });

/* 4. Who owes whom */
pass(300);
await scene("shop", "owed", sharma, ledger);
await signAll(); pass(60); await sharma.call("settlements.run", { body: { laneId } });
await scene("shop", "netted", sharma, { "settlements.list": settlements, "settlements.intent": async () => { const x = (await settlements()).items.find((i) => i.iAmPayer && i.status !== "settled" && i.toShop === "Lakshmi Provisions")!; return sharma.call("settlements.intent", { id: x.id }); } });
await settleAll(); pass(60);
await scene("shop", "settled", sharma, { "settlements.list": settlements });

mkdirSync(out, { recursive: true });
for (const [side, s] of Object.entries(scenes)) { const json = JSON.stringify(s); writeFileSync(join(out, `${side}.json`), `${json}\n`); console.log(`${side}: ${Object.keys(s).join(", ")} (${Math.round(json.length / 1024)} KB)`); }
console.log(`Priya's order ${mine.o.code} went with ${trip.riderName}: ${trip.stops.map((s) => s.title).join(", ")}`);
await app.close(); rmSync(dataDir, { recursive: true, force: true });
