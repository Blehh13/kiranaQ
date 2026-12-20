import { createClient, type Client, type View } from "@kiranaq/api-client";
import type { SolverConfig } from "@kiranaq/dispatch-engine";
import { signingMessage } from "@kiranaq/ledger";
import { AppError, newId, proofMessage, type KeyBacking, type LatLng, type ProofBundle, type Role } from "@kiranaq/shared";
import { handOver, LaneNode, offlineCode, Outbox, type QueuedCommand, type QueuedEvent, type Roster, type Transport } from "@kiranaq/sync-engine";
import { merge } from "./lane-view";
import { project } from "./project";
import { RecordNodeStore, RecordOutbox, scoped, type Records } from "./records";
import type { Data, Entry, Me, Mode, Pick, Snapshot, Stop, StoreItem, Trip } from "./types";

type Session = View<"SessionView">;
export interface Keys {
  platform: "android" | "preview"; deviceName: string;
  /** Makes the key if there is none. The private half never leaves this interface. */
  open(alias: string): Promise<{ publicKey: string; backing: Exclude<KeyBacking, "simulated" | "hardware_attested">; chain?: string[] }>;
  sign(alias: string, message: string): Promise<string>;
}
export interface Deps {
  db: Records; secrets: { get(k: string): Promise<string | null>; set(k: string, v: string | null): Promise<void> }; keys: Keys; baseUrl: string; fetch?: typeof fetch; appBuild: string;
  /** Null where the phone has no nearby radio. */
  transport(): Transport | null;
  now?: () => number; solver?: Partial<SolverConfig>; random?: () => number;
}
export type Radio = "auto" | "on" | "off";
interface Prefs { laneId: string | null; mode: Mode | null; radio: Radio }
export interface Refusal { id: string; what: string; message: string; at: string; conflict: boolean }
export interface LaneInfo { hub: string | null; iAmHub: boolean; near: { name: string; kind: string }[]; shopsNear: number; shopsNeeded: number; shops: number; openWork: number; unsent: number; error: string | null; plan: { ms: number; orders: number; trips: number; proven: boolean } | null }
export interface State {
  phase: "boot" | "out" | "in"; notice: string | null; me: Me | null; laneId: string | null; mode: Mode; modes: Mode[]; shopId: string | null; radio: Radio; radioAvailable: boolean;
  online: boolean; syncing: boolean; lastSync: string | null; data: Data | null; queued: QueuedEvent[]; waiting: string[]; refused: Refusal[]; lane: LaneInfo | null; deviceId: string | null; backing: KeyBacking | null;
}
export type Outcome = { status: "sent"; data: unknown } | { status: "saved" } | { status: "refused"; message: string };
export interface NewOrder { items: { p: StoreItem; q: number }[]; drop: LatLng & { address: string }; note?: string; customerName?: string; channel: "app" | "text" | "voice" | "counter"; envelopeId?: string; originShopId: string }
export interface Captured { gps: ProofBundle["gps"]; photoSha: string | null; motionSha: string | null }

const MODE: Partial<Record<Role, Mode>> = { shopkeeper: "shop", lane_admin: "shop", rider: "rider", customer: "customer" };
const WHAT: Record<QueuedCommand["type"], string> = { "inventory.adjust": "Stock change", "picklist.pack": "Packed list", "trip.start": "Trip start", "trip.pickup": "Pickup", "trip.deliver": "Delivery", "rider.availability": "Availability", "ledger.sign": "Ledger signature", "order.create": "Order" };
export const describe = (c: QueuedCommand) => WHAT[c.type];
const offline = () => Object.assign(new Error("You are offline"), { name: "OfflineError" });

/**
 * Everything the app knows and does, without any screen. Changes are written to the phone first and sent second, so the
 * app behaves the same with and without a signal. Without internet, shops in range keep the lane going between themselves.
 */
export class Core {
  state: State = { phase: "boot", notice: null, me: null, laneId: null, mode: "customer", modes: [], shopId: null, radio: "auto", radioAvailable: false, online: true, syncing: false, lastSync: null, data: null, queued: [], waiting: [], refused: [], lane: null, deviceId: null, backing: null };
  node: LaneNode | null = null;
  readonly call: Client;
  private token: string | null = null; private listeners = new Set<() => void>(); private db!: Records; private outbox!: Outbox; private base: Snapshot | null = null;
  /** Accepted by the server but not yet in the copy we hold. */
  private sent: QueuedEvent[] = []; private queue: QueuedEvent[] = [];
  private syncP: Promise<void> | null = null; private again = false; private gen = 0; private nodeP: Promise<void> = Promise.resolve(); private drawing = false;
  /** On opening, look once at the lane's log: work from before a restart may still be waiting. */
  private resume = false;
  private here: { available: boolean; lat: number | null; lng: number | null } = { available: false, lat: null, lng: null };
  private results = new Map<string, Outcome>(); private have = new Map<string, number>();

  constructor(private d: Deps) {
    const raw = createClient({ baseUrl: d.baseUrl, fetch: d.fetch, token: () => this.token, timeoutMs: 20_000 });
    this.call = (async (...a: Parameters<Client>) => {
      try { const r = await raw(...a); this.setOnline(true); return r; } catch (e) {
        if ((e as Error).name === "OfflineError") { this.setOnline(false); throw e; }
        this.setOnline(true);
        if (e instanceof AppError && e.code === "unauthenticated" && this.token && this.state.phase === "in") await this.leave("Your session ended. Sign in again. Nothing on this phone was lost.");
        throw e;
      }
    }) as Client;
  }
  private now = () => (this.d.now ?? Date.now)();
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.state;
  private set(p: Partial<State>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f()); }

  /* Who is using the phone */
  async boot() {
    this.token = await this.d.secrets.get("kq.token"); const userId = await this.d.secrets.get("kq.user");
    this.set({ radioAvailable: !!this.d.transport() });
    if (!this.token || !userId) return this.set({ phase: "out" });
    this.db = scoped(this.d.db, `u/${userId}/`); const me = await this.db.get<Me>("me", "now");
    if (!me) return this.set({ phase: "out" });
    await this.enter(me);
  }
  signIn = (email: string, password: string) => this.begin(this.call("auth.login", { body: { email, password, client: "mobile" } }));
  register = (b: { email: string; password: string; name: string; role: "shopkeeper" | "rider" | "customer"; language: "en" | "hi" | "kn" }) => this.begin(this.call("auth.register", { body: { ...b, client: "mobile" } }));
  demo = (sandboxId: string, key: string) => this.begin(this.call("demo.persona", { id: sandboxId, body: { key, client: "mobile" } }));
  private async begin(p: Promise<Session>) {
    const r = await p; this.token = r.token; await this.d.secrets.set("kq.token", r.token); await this.d.secrets.set("kq.user", r.me.user.id);
    this.db = scoped(this.d.db, `u/${r.me.user.id}/`); await this.db.write([{ kind: "me", id: "now", body: r.me }]); await this.enter(r.me); await this.sync();
  }
  private async enter(me: Me) {
    this.gen++;
    const prefs = (await this.db.get<Prefs>("prefs", "now")) ?? { laneId: null, mode: null, radio: "auto" as const }, dev = await this.db.get<{ id: string; backing: KeyBacking }>("device", "now");
    this.outbox = new Outbox(new RecordOutbox(this.db), dev?.id ?? "unregistered"); this.sent = []; this.base = null;
    this.set({ notice: null, radio: prefs.radio, deviceId: dev?.id ?? null, backing: dev?.backing ?? null, refused: (await this.db.all<Refusal>("refused")).map((r) => r.body).reverse(), lastSync: null, data: null, lane: null, waiting: [] });
    this.person(me, prefs.laneId, prefs.mode); await this.loadSnapshot(); this.resume = true; this.set({ phase: "in" }); await this.tune();
  }
  private person(me: Me, laneId: string | null, mode: Mode | null) {
    const lane = me.lanes.find((l) => l.id === laneId) ?? me.lanes[0] ?? null, roles = lane ? lane.roles : me.user.roles;
    const found = (["shop", "rider", "customer"] as const).filter((m) => roles.some((r) => MODE[r] === m)), modes: Mode[] = found.length ? found : ["customer"];
    this.set({ me, laneId: lane?.id ?? null, modes, mode: mode && modes.includes(mode) ? mode : modes[0]!, shopId: (me.shops.find((s) => s.laneId === lane?.id) ?? me.shops[0])?.id ?? null });
  }
  private savePrefs = () => this.db.write([{ kind: "prefs", id: "now", body: { laneId: this.state.laneId, mode: this.state.mode, radio: this.state.radio } satisfies Prefs }]);
  async choose(p: { laneId?: string; mode?: Mode; radio?: Radio }) {
    const moved = !!p.laneId && p.laneId !== this.state.laneId;
    if (moved) { await this.stopNode(); this.person(this.state.me!, p.laneId!, p.mode ?? this.state.mode); this.base = null; await this.loadSnapshot(); this.resume = true; }
    if (p.mode && this.state.modes.includes(p.mode)) this.set({ mode: p.mode });
    if (p.radio) this.set({ radio: p.radio });
    await this.savePrefs(); await this.tune(); if (moved) void this.sync();
  }
  /** After a change of roles, lanes or shops. */
  async adopt(me: Me, laneId?: string) { await this.db.write([{ kind: "me", id: "now", body: me }]); this.person(me, laneId ?? this.state.laneId, this.state.mode); await this.savePrefs(); await this.loadSnapshot(); await this.sync(); }
  unsent = () => this.queue.length + (this.node ? this.node.waitingToSend() + this.node.openWork() : 0);
  /** Signing out deletes this person's data from the phone, so anything unsent is lost. Screens must ask first. */
  async signOut() { const { db } = this; await this.call("auth.logout").catch(() => undefined); await this.leave(null); await db.wipe(); }
  private async leave(notice: string | null) { this.gen++; this.token = null; await this.d.secrets.set("kq.token", null); await this.stopNode(); this.base = null; this.set({ phase: "out", notice, me: null, data: null, queued: [], lane: null, deviceId: null }); }

  /* This phone's key */
  private alias = () => `kq.${this.state.me!.user.id}`;
  private sign = (m: string) => this.d.keys.sign(this.alias(), m);
  private async ensureDevice() {
    if (this.state.deviceId) return;
    const k = await this.d.keys.open(this.alias()), v = await this.call("devices.register", { body: { name: this.d.keys.deviceName.slice(0, 80) || "Phone", platform: this.d.keys.platform, publicKey: k.publicKey, keyBacking: k.backing, ...(k.chain?.length ? { attestationChain: k.chain.slice(0, 8) } : {}) } });
    await this.db.write([{ kind: "device", id: "now", body: { id: v.id, backing: v.keyBacking } }]); this.outbox = new Outbox(new RecordOutbox(this.db), v.id); this.set({ deviceId: v.id, backing: v.keyBacking });
  }

  /* Staying in step with the server. Always in this order: send changes, hand over the lane's work, then fetch. */
  private setOnline(v: boolean) { if (v === this.state.online) return; this.set({ online: v }); void this.tune(); }
  /** The phone's own word on whether there is a network. */
  network(connected: boolean) { if (!connected) this.setOnline(false); else if (!this.state.online || !this.state.lastSync) void this.sync(); }
  sync(): Promise<void> {
    if (this.state.phase !== "in") return Promise.resolve();
    if (this.syncP) { this.again = true; return this.syncP; }
    const gen = this.gen; this.set({ syncing: true });
    this.syncP = this.pass(gen).catch((e: unknown) => { if ((e as Error).name !== "OfflineError" && gen === this.gen) this.set({ notice: (e as Error).message }); })
      .finally(() => { this.syncP = null; if (gen === this.gen) this.set({ syncing: false }); if (this.again) { this.again = false; if (this.state.online) void this.sync(); } });
    return this.syncP;
  }
  private async pass(gen: number) {
    const stale = () => gen !== this.gen; await this.ensureDevice(); if (stale()) return;
    const node = this.node, laneId = this.state.laneId;
    if (node) for (const u of node.untaken()) if (!u.sent) await this.reroute(u.order.id); // it never left this phone, so the internet is the better way
    const f = await this.outbox.flush(this.call); if (stale()) return;
    this.sent.push(...f.done.map((x) => x.event)); for (const x of f.done) this.results.set(x.event.eventId, { status: "sent", data: x.data });
    for (const x of f.refused) {
      this.results.set(x.event.eventId, { status: "refused", message: x.message }); const r: Refusal = { id: x.event.eventId, what: describe(x.event.command), message: x.message, at: x.event.occurredAt, conflict: x.result === "conflict" };
      await this.db.write([{ kind: "refused", id: r.id, body: r }]); this.set({ refused: [r, ...this.state.refused] });
    }
    if (f.offline) { await this.refresh(); throw offline(); }
    let imported: Parameters<LaneNode["markImported"]>[0] = [];
    if (node && laneId) { const log = node.upload(0, 0).logId, r = await handOver(node, laneId, this.call, this.have.get(log) ?? 0); this.have.set(log, r.have); imported = r.imported; this.set({ waiting: r.waiting.map((w) => `${w.codes.join(", ")}: ${w.reason}`) }); }
    const s = await this.call("sync.pull", { query: { laneId: laneId ?? undefined } }); if (stale()) return;
    await this.db.write([{ kind: "me", id: "now", body: s.me }, { kind: "snapshot", id: s.lane?.id ?? "none", body: s }]);
    this.base = s; this.sent = []; if (node && imported.length) await node.markImported(imported);
    this.person(s.me, this.state.laneId, this.state.mode); this.set({ lastSync: s.serverTime });
    if (s.lane) await this.db.write([{ kind: "roster", id: `${s.lane.id}/next`, body: await this.call("sync.roster", { query: { laneId: s.lane.id } }) }]);
    await this.refresh(); await this.tune();
  }
  private async loadSnapshot() { const s = await this.db.get<Snapshot>("snapshot", this.state.laneId ?? "none"); if (s) { this.base = s; this.set({ lastSync: s.serverTime }); } await this.refresh(); }
  private async refresh() { this.queue = await this.outbox.pending(); this.show(); }
  private projected = () => project(this.base!, [...this.sent, ...this.queue], this.state.me?.shops.map((s) => s.id) ?? []);
  private show() {
    if (!this.base) return this.set({ queued: this.queue, data: null });
    const n = this.node, h = n?.hubInfo() ?? null, q = n?.quorum();
    this.set({ queued: this.queue, data: merge(this.projected(), n), lane: n && q ? { hub: h?.name ?? null, iAmHub: !!h?.me, near: n.nearby().map((x) => ({ name: x.name, kind: x.kind })), shopsNear: q.near, shopsNeeded: q.need, shops: q.shops, openWork: n.openWork(), unsent: n.waitingToSend(), error: n.error, plan: n.lastPlan } : null });
  }
  /** Redraws at most every 150 ms, however busy the lane is. */
  private touch = () => { if (this.drawing) return; this.drawing = true; setTimeout(() => { this.drawing = false; if (this.state.phase === "in") this.show(); }, 150); };

  /* The nearby lane. It runs while there is no internet, and until everything it did is on the server. */
  private wanted() { const { radio, online, phase } = this.state; return phase === "in" && (this.resume || radio === "on" || (radio === "auto" && !online) || !!this.node?.openWork() || !!this.node?.waitingToSend()); }
  private tune(): Promise<void> {
    this.nodeP = this.nodeP.then(async () => { if (!this.wanted()) return this.stopNode(); if (!this.node) await this.startNode(); if (this.resume) { this.resume = false; if (!this.wanted()) await this.stopNode(); } }).catch((e: unknown) => this.set({ notice: (e as Error).message }));
    return this.nodeP;
  }
  private async startNode() {
    const { laneId, deviceId } = this.state, transport = this.d.transport(); if (!laneId || !deviceId || !transport) return;
    const cur = await this.db.get<Roster>("roster", `${laneId}/current`), next = await this.db.get<Roster>("roster", `${laneId}/next`);
    const make = (r: Roster) => new LaneNode({ roster: r, deviceId, transport, store: new RecordNodeStore(this.db, `${laneId}/${r.version}`), sign: this.sign, now: this.d.now, random: this.d.random, solver: this.d.solver, shelf: this.shelf, onChange: this.touch, onError: (e) => console.warn("lane step failed", e) });
    let use = cur ?? next; if (!use) return;
    if (cur && next && cur.version !== next.version) { // a new list of members starts a new log, but only once the old one is finished
      if (cur.members.some((m) => m.deviceId === deviceId)) { const old = make(cur); await old.start(); if (old.openWork() + old.waitingToSend()) return this.run(old); await old.stop(); }
      use = next;
    }
    if (!use.members.some((m) => m.deviceId === deviceId)) return; // for example, this person now uses a newer phone
    if (use !== cur) await this.db.write([{ kind: "roster", id: `${laneId}/current`, body: use }]);
    const n = make(use); await n.start(); this.run(n);
  }
  private run(n: LaneNode) { this.node = n; n.setHere(this.here); this.touch(); }
  private async stopNode() { const n = this.node; if (!n) return; this.node = null; await n.stop(); this.touch(); }
  private shelf = () => (this.base ? this.projected().inventory.filter((i) => i.active).map((i) => ({ productId: i.product.id, onHandMilli: i.onHandMilli - i.heldMilli, pricePaise: i.pricePaise })) : []);
  /** Call about four times a second while the app is alive. */
  tick = () => this.node?.tick().catch(() => undefined);

  /* Doing things */
  act = async (command: QueuedCommand): Promise<Outcome> => (await this.actAll([command]))[0]!;
  /** Several changes made in one go, such as the lines of a bill. */
  async actAll(commands: QueuedCommand[]): Promise<Outcome[]> {
    const es: QueuedEvent[] = []; for (const c of commands) es.push(await this.outbox.add(c, new Date(this.now()))); await this.refresh(); if (!this.state.online) return es.map(() => ({ status: "saved" }));
    await this.sync(); if (es.some((e) => !this.results.has(e.eventId)) && this.state.online) await this.sync(); // the first may have been under way already
    return es.map((e) => { const r = this.results.get(e.eventId) ?? { status: "saved" as const }; this.results.delete(e.eventId); return r; });
  }
  /** Through the server when there is one, through the nearby lane when there is not, and otherwise kept until either is back. */
  async placeOrder(o: NewOrder): Promise<{ via: "server"; id: string } | { via: "lane"; id: string; code: string } | { via: "queue" }> {
    const n = this.node, me = this.state.me!.user, own = n?.me.kind === "customer";
    if (!this.state.online && n?.hubInfo() && (own ? n.nearby().some((x) => x.kind === "shop") : n.me.id === o.originShopId)) {
      const id = newId(this.now()), code = offlineCode(id), door = { orderId: id, name: own ? me.name : o.customerName || "Customer", address: o.drop.address, lat: o.drop.lat, lng: o.drop.lng, note: o.note ?? null, customerId: own ? me.id : null };
      const order = { id, code, originShopId: o.originShopId, lat: o.drop.lat, lng: o.drop.lng, items: o.items.map(({ p, q }) => ({ productId: p.id, name: p.name, unit: p.unit, qtyMilli: q, pricePaise: p.pricePaise })), placedAt: this.now(), promiseMin: this.base?.lane?.settings.promiseMin ?? 10, priority: 1 };
      await (own ? n.request(order, door) : n.place(order, door)); this.show(); return { via: "lane", id, code };
    }
    const r = await this.act({ type: "order.create", payload: { laneId: this.state.laneId!, originShopId: o.originShopId, items: o.items.map(({ p, q }) => ({ productId: p.id, qtyMilli: q })), drop: o.drop, channel: o.channel, ...(o.note ? { note: o.note } : {}), ...(o.envelopeId ? { envelopeId: o.envelopeId } : {}), ...(o.customerName ? { customerName: o.customerName } : {}) } });
    if (r.status === "refused") throw new Error(r.message);
    return r.status === "sent" ? { via: "server", id: (r.data as { id: string }).id } : { via: "queue" };
  }
  /** Moves an order the lane never took onto the queue for the server. */
  async reroute(orderId: string, insist = false): Promise<boolean> {
    const own = this.node?.me.kind === "customer", u = await this.node?.withdraw(orderId, insist), d = u?.door; if (!u || !d) return false;
    await this.outbox.add({ type: "order.create", payload: { laneId: this.state.laneId!, originShopId: u.order.originShopId, items: u.order.items.map((i) => ({ productId: i.productId, qtyMilli: i.qtyMilli })), drop: { lat: d.lat, lng: d.lng, address: d.address }, channel: own ? "app" : "counter", ...(d.note ? { note: d.note } : {}), ...(own ? {} : { customerName: d.name }) } }, new Date(u.order.placedAt));
    await this.refresh(); return true;
  }
  async cancelOrder(o: { id: string; source: "cloud" | "lane" }) {
    if (o.source === "cloud") { await this.call("orders.cancel", { id: o.id }); return this.sync(); }
    if (await this.node!.withdraw(o.id, this.node!.me.kind === "shop")) return this.show(); await this.node!.cancel(o.id);
  }
  async pack(p: Pick): Promise<Outcome> { if (p.source === "cloud") return this.act({ type: "picklist.pack", payload: { assignmentId: p.assignmentId, shopId: this.state.shopId! } }); await this.node!.packed(p.assignmentId); return { status: "saved" }; }
  async cannotSupply(p: Pick, orderItemId: string, name: string) { if (p.source === "cloud") { await this.call("shops.cannotSupply", { id: this.state.shopId!, orderItemId }); return this.sync(); } await this.node!.cannotSupply(p.assignmentId, `${name} is not there after all.`.slice(0, 200)); }
  async startTrip(t: Trip): Promise<Outcome> { if (t.source === "cloud") return this.act({ type: "trip.start", payload: { assignmentId: t.id } }); await this.node!.startTrip(t.id); return { status: "saved" }; }
  async pickUp(t: Trip, s: Stop): Promise<Outcome> { if (t.source === "cloud") return this.act({ type: "trip.pickup", payload: { stopId: s.id } }); await this.node!.pickUp(t.id, s.shopId!); return { status: "saved" }; }
  /** Signs the record on this phone, then sends or keeps it. In a demo lane the record itself says it is simulated. */
  async deliver(t: Trip, s: Stop, c: Captured): Promise<Outcome> {
    const deviceId = this.needDevice(), demo = this.base?.lane?.isDemo ?? false;
    const bundle: ProofBundle = { v: 1, order_id: s.orderId!, rider_id: t.riderId, timestamp: new Date(this.now()).toISOString(), gps: demo ? { latitude: s.lat, longitude: s.lng, accuracy: 8 } : c.gps, photo_sha256: c.photoSha, gyro_trace_sha256: c.motionSha, app_build: this.d.appBuild, simulated: demo }, signature = await this.sign(proofMessage(bundle));
    if (t.source === "lane") { await this.node!.deliver(t.id, { orderId: s.orderId!, bundle, signature, deviceId }); return { status: "saved" }; }
    return this.act({ type: "trip.deliver", payload: { stopId: s.id, bundle, signature, deviceId } });
  }
  private needDevice() { if (!this.state.deviceId) throw new Error("This phone has no registered key yet. Connect to the internet once."); return this.state.deviceId; }
  async setAvailable(available: boolean): Promise<Outcome> { this.setHere({ available }); return this.act({ type: "rider.availability", payload: { laneId: this.state.laneId!, available } }); }
  /** Where the rider is. Nearby shops use it to plan. The server gets it only during a trip. */
  setHere(p: Partial<Core["here"]>) { this.here = { ...this.here, ...p }; this.node?.setHere(this.here); }
  async signEntry(e: Entry): Promise<Outcome> { const deviceId = this.needDevice(); return this.act({ type: "ledger.sign", payload: { entryId: e.id, shopId: this.state.shopId!, signature: await this.sign(signingMessage(e.hash)), deviceId } }); }
  async dismiss(id: string) { const r = this.state.refused.find((x) => x.id === id); if (r?.conflict) await this.call("sync.resolve", { id }).catch(() => undefined); await this.db.write([{ kind: "refused", id, body: null }]); this.set({ refused: this.state.refused.filter((x) => x.id !== id) }); }
  clearNotice = () => this.set({ notice: null });
  say = (notice: string) => this.set({ notice });

  /* Small things screens keep on the phone */
  remember = (kind: string, id: string, body: unknown) => this.db.write([{ kind: `ui/${kind}`, id, body }]);
  recall = <T,>(kind: string, id: string) => this.db.get<T>(`ui/${kind}`, id);
  recallAll = <T,>(kind: string) => this.db.all<T>(`ui/${kind}`);
}
