import type { Client } from "@kiranaq/api-client";
import { planDispatch, DEFAULT_CONFIG, type Lane, type SolverConfig } from "@kiranaq/dispatch-engine";
import { capOffer, HOLD_TTL_MS, newId, proofHash, randomToken, sha256Hex, toLocal } from "@kiranaq/shared";
import { authentic, LaneState, type LaneOrder, type LaneTrip } from "./lane-state";
import { checkSigned, Envelope, messageOf, type Door, type Entry, type LaneOrderIn, type Member, type Offer, type Roster, type Signed, type SignedEntry, type SignedProof, type Wire } from "@kiranaq/shared/lane";
import { Raft, type LogItem, type Out } from "./raft";
import type { Transport } from "./transport";

export type SavedKind = "door" | "proof" | "pending" | "imported" | "watch" | "mine" | "request";
/** `acked`: the shop has it. */
export interface Request { order: LaneOrderIn; door: Door; acked?: boolean }
export interface Saved { term: number; votedFor: string | null; log: LogItem<SignedEntry>[]; doors: Door[]; proofs: SignedProof[]; pending: SignedEntry[]; imported: string[]; watch: { orderId: string; deviceId: string }[]; mine: TripsMsg[]; requests: Request[] }
/** One phone's disk. Every write must be durable before its promise settles, since votes and log lines are promises to others. */
export interface NodeStore {
  load(): Promise<Saved>;
  vote(term: number, votedFor: string | null): Promise<void>;
  /** Drops everything from line `from` (counted from 1) and writes these lines there. */
  append(from: number, items: LogItem<SignedEntry>[]): Promise<void>;
  /** Null removes the row. */
  put(kind: SavedKind, id: string, value: unknown): Promise<void>;
}
export class MemoryStore implements NodeStore {
  term = 0; votedFor: string | null = null; log: LogItem<SignedEntry>[] = []; rows = new Map<string, unknown>();
  private of = <T>(kind: SavedKind) => [...this.rows].filter(([k]) => k.startsWith(`${kind}/`)).map(([, v]) => v as T);
  load = async (): Promise<Saved> => JSON.parse(JSON.stringify({ term: this.term, votedFor: this.votedFor, log: this.log, doors: this.of("door"), proofs: this.of("proof"), pending: this.of("pending"), imported: this.of("imported"), watch: this.of("watch"), mine: this.of("mine"), requests: this.of("request") })) as Saved;
  vote = async (term: number, votedFor: string | null) => { this.term = term; this.votedFor = votedFor; };
  append = async (from: number, items: LogItem<SignedEntry>[]) => { this.log.length = from - 1; this.log.push(...items); };
  put = async (kind: SavedKind, id: string, v: unknown) => { if (v === null) this.rows.delete(`${kind}/${id}`); else this.rows.set(`${kind}/${id}`, v); };
}

export interface ShelfItem { productId: string; onHandMilli: number; pricePaise: number }
export interface NodeOptions {
  roster: Roster; deviceId: string; transport: Transport; store: NodeStore;
  /** Signs with this device's key. The key itself never reaches this code. */
  sign: (message: string) => string | Promise<string>;
  now?: () => number; random?: () => number;
  /** A shop's own count, as last agreed with the server plus sales made here. The node takes off what it promised the lane. */
  shelf?: () => ShelfItem[];
  solver?: Partial<SolverConfig>; onChange?: () => void; onError?: (e: unknown) => void;
}
export interface LinkInfo { deviceId: string; name: string; kind: Member["kind"] }
export interface RiderTrip { trip: LaneTrip; orders: LaneOrder[]; doors: (Door | null)[] }
export interface ImportedTrip { tripId: string; orderIds: string[]; done: boolean }
type TripsMsg = Extract<Wire, { type: "trips" }>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
const OFFER_WAIT_MS = 1200, RESEND_MS = 3000, DEBOUNCE_MS = 1200, RETRY_PLAN_MS = 20_000, RIDER_SEEN_MS = 10 * 60_000, HUB_GONE_MS = 6000;
const round = (n: number) => Math.round(n * 1000) / 1000;
const plain = ({ id, code, originShopId, lat, lng, items, placedAt, promiseMin, priority }: LaneOrderIn): LaneOrderIn => ({ id, code, originShopId, lat, lng, items, placedAt, promiseMin, priority });
const coarse = (o: LaneOrderIn): LaneOrderIn => ({ ...plain(o), lat: round(o.lat), lng: round(o.lng) });

/** A lighter search than the server's, sized for a phone. The exact check still runs, so small batches are still proven. */
export const PHONE_SOLVER: SolverConfig = { ...DEFAULT_CONFIG, params: { ...DEFAULT_CONFIG.params, perRider: 60 }, sb: { ...DEFAULT_CONFIG.sb, replicas: Math.min(DEFAULT_CONFIG.sb.replicas, 8), steps: Math.min(DEFAULT_CONFIG.sb.steps, 120) }, exactMaxOrders: 12, exactLimitMs: 400, polishMs: 60 };
/** A short code made without a server. It always holds a letter, so it cannot clash with the server's numbered codes. */
export function offlineCode(orderId: string) { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ", h = parseInt(sha256Hex(orderId).slice(0, 10), 16); return `KQ-${A[h % 24]}${String(Math.floor(h / 24) % 1000).padStart(3, "0")}`; }

/** One phone in an offline lane: shop, rider or customer. Work runs one step at a time, and is stored before it is sent. */
export class LaneNode {
  readonly me: Member; readonly voter: boolean; state: LaneState; error: string | null = null;
  /** Orders the lane cannot supply right now. */
  short = new Set<string>();
  /** For customers: what their shop last said about each order. */
  statuses = new Map<string, { status: string; code: string; rider: string | null; at: number }>();
  refusals: { entry: Entry; reason: string }[] = [];
  lastPlan: { ms: number; variables: number; proven: boolean; orders: number; trips: number } | null = null;
  private tentative: LaneState; private raft: Raft<SignedEntry> | null = null; private applied = 0; private verified = new Map<string, boolean>();
  private links = new Map<string, { nonce: string; device: string | null; told: boolean; floor: number; seen: Set<number> }>(); private n = 0;
  private doors = new Map<string, Door>(); private proofs = new Map<string, SignedProof>(); private pending = new Map<string, SignedEntry>(); private imported = new Set<string>(); private watch = new Map<string, string>();
  private holds = new Map<string, { items: Offer["items"]; expires: number }>();
  private riders = new Map<string, { available: boolean; lat: number | null; lng: number | null; seen: number }>(); private here: { available: boolean; lat: number | null; lng: number | null } = { available: false, lat: null, lng: null };
  private ask: { qid: string; until: number; replaces: string[]; orders: string[]; offers: Signed<Offer>[]; waiting: Set<string> } | null = null;
  private dirtyAt = 0; private triedAt = 0; private resentAt = -Infinity; private beatAt = 0; private mine: TripsMsg = { type: "trips", items: [], done: [] };
  private requests = new Map<string, Request>(); private acked = new Set<string>(); private sent = new Set<string>(); private hub: string | null = null; private hubSeen = -Infinity; private doorAcks = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve(); private stopped = false;

  constructor(private o: NodeOptions) {
    const me = o.roster.members.find((m) => m.deviceId === o.deviceId);
    if (!me) throw new Error("This phone is not in the lane's list yet. Connect to the internet once.");
    this.me = me; this.voter = me.kind === "shop"; this.state = new LaneState(o.roster.members); this.tentative = this.state.clone();
  }
  private now = () => (this.o.now ?? Date.now)();
  private member = (d: string) => this.o.roster.members.find((m) => m.deviceId === d);
  private shops = () => this.o.roster.members.filter((m) => m.kind === "shop");
  private changed = () => this.o.onChange?.();
  /** Runs one step after the last has finished. A failed step is reported and does not stop the next. */
  private run<T>(f: () => Promise<T>): Promise<T> { const p = this.queue.then(f); this.queue = p.catch((e: unknown) => { this.error = String(e); this.o.onError?.(e); }); return p; }
  idle = () => this.queue;

  async start() {
    const s = await this.o.store.load();
    s.doors.forEach((d) => this.doors.set(d.orderId, d)); s.proofs.forEach((p) => this.proofs.set(p.orderId, p)); s.pending.forEach((e) => this.pending.set(e.body.id, e)); s.imported.forEach((x) => this.imported.add(x)); s.watch.forEach((w) => this.watch.set(w.orderId, w.deviceId)); if (s.mine[0]) this.mine = s.mine[0];
    s.pending.forEach((e) => this.sent.add(e.body.id)); // after a restart there is no telling, so assume each was sent
    s.requests.forEach((q) => { this.requests.set(q.order.id, q); this.sent.add(q.order.id); if (q.acked) this.acked.add(q.order.id); this.statuses.set(q.order.id, { status: q.acked ? "waiting" : "sending", code: q.order.code, rider: null, at: this.now() }); });
    if (this.voter) {
      const noop = await this.seal<Entry>({ type: "noop", id: newId(this.now()), at: this.now() });
      this.raft = new Raft(this.me.deviceId, this.shops().map((m) => m.deviceId), noop, this.now(), { preferred: this.me.id === this.o.roster.hubShopId, random: this.o.random, maxItemBytes: Math.floor(this.o.transport.maxBytes * 0.6) }, s.term, s.votedFor, s.log);
    }
    await this.o.transport.start(this.o.roster.laneId, this.me.deviceId, {
      up: (l) => void this.run(async () => { const nonce = randomToken(12); this.links.set(l, { nonce, device: null, told: false, floor: 0, seen: new Set() }); await this.o.transport.send(l, JSON.stringify({ hi: nonce })); }),
      down: (l) => { this.links.delete(l); this.changed(); },
      data: (l, t) => void this.run(() => this.receive(l, t)).catch(() => undefined),
    });
  }
  async stop() { this.stopped = true; await this.queue; await this.o.transport.stop(); this.links.clear(); }

  /* Links. Each side sends a random number and the other signs it. Only then is the link tied to a device in the lane. */
  private seal = async <T>(body: T): Promise<Signed<T>> => ({ by: this.me.deviceId, body, sig: await this.o.sign(messageOf(this.o.roster.laneId, this.me.deviceId, body)) });
  private async post(link: string, to: string, msg: Wire) { this.n = Math.max(this.n + 1, this.now() * 1000); await this.o.transport.send(link, JSON.stringify(await this.seal({ to, n: this.n, msg }))); }
  private linkTo = (device: string) => [...this.links].find(([, v]) => v.device === device && v.told)?.[0];
  private async tell(device: string, msg: Wire): Promise<void> { if (device === this.me.deviceId) return this.handle(device, msg); const l = this.linkTo(device); if (l) await this.post(l, device, msg); }
  private async receive(link: string, text: string) {
    const l = this.links.get(link); if (!l || this.stopped) return;
    let raw: unknown; try { raw = JSON.parse(text); } catch { return; }
    const hi = (raw as { hi?: unknown } | null)?.hi;
    if (typeof hi === "string") { if (hi.length < 40) { l.told = true; await this.post(link, this.me.deviceId, { type: "hello", nonce: hi, version: this.o.roster.version }); } return; }
    const e = Envelope.safeParse(raw); if (!e.success) return;
    const { by, body } = e.data, who = this.member(by);
    if (body.msg.type === "hello") {
      if (body.msg.version !== this.o.roster.version) { this.error = "A nearby phone has a different list of lane members. Connect both phones to the internet once."; this.changed(); return; }
      if (who && by !== this.me.deviceId && body.msg.nonce === l.nonce && checkSigned(this.o.roster.laneId, e.data, who.publicKey)) { l.device = by; l.floor = body.n; l.seen.clear(); this.resentAt = -Infinity; this.changed(); }
      return;
    }
    // A phone may speak only for itself, over the link it proved, once, and to us.
    if (!who || l.device !== by || body.to !== this.me.deviceId || body.n <= l.floor || l.seen.has(body.n) || !checkSigned(this.o.roster.laneId, e.data, who.publicKey)) return;
    l.seen.add(body.n); if (l.seen.size > 256) { const old = [...l.seen].sort((a, b) => a - b).slice(0, 128); old.forEach((n) => l.seen.delete(n)); l.floor = old.at(-1)!; } // late is fine, twice is not
    await this.handle(by, body.msg);
  }

  /* Raft plumbing: store, then send. */
  private async effect(out: Out<SignedEntry> | null) {
    if (!out || !this.raft) return;
    if (out.vote) await this.o.store.vote(this.raft.term, this.raft.votedFor);
    if (out.logFrom) await this.o.store.append(out.logFrom, this.raft.log.slice(out.logFrom - 1));
    this.catchUp(!!out.logFrom);
    for (const { to, msg } of out.send) { const l = this.linkTo(to); if (l) await this.post(l, to, { type: "raft", m: msg }); }
  }
  private ok(e: SignedEntry) { let v = this.verified.get(e.sig); if (v === undefined) { v = authentic(this.o.roster, e); this.verified.set(e.sig, v); } return v; }
  private catchUp(logChanged: boolean) {
    const r = this.raft!; let moved = false;
    for (; this.applied < r.commit; this.applied++) {
      const e = r.log[this.applied]!.data; moved = true; if (!this.ok(e)) continue;
      const why = this.state.apply(e);
      if (e.body.type === "plan") { this.holds.delete(e.body.qid); if (!why) this.checkShelf(e.body.trips.map((t) => t.id)); }
      if (this.pending.has(e.body.id)) void this.run(() => this.drop(e.body.id, why ?? "repeat"));
      if (!why && (e.body.type === "order.placed" || e.body.type === "trip.failed" || e.body.type === "order.cancelled")) this.dirtyAt = this.now();
    }
    if (moved || logChanged) { this.tentative = this.state.clone(); for (const x of r.log.slice(r.commit)) if (this.ok(x.data)) this.tentative.apply(x.data); }
    if (moved) this.changed();
  }
  /** A hold can lapse, or a sale at the counter can beat a plan. If this shelf cannot cover what was just planned, say so at once. */
  private checkShelf(ids: string[]) {
    if (!this.o.shelf) return;
    const { promised, gone } = this.taken(new Set()), shelf = new Map(this.o.shelf().map((i) => [i.productId, i.onHandMilli]));
    for (const id of ids) if (this.state.trips.get(id)!.uses.some((u) => u.shopId === this.me.id && (promised.get(u.productId) ?? 0) + (gone.get(u.productId) ?? 0) > (shelf.get(u.productId) ?? 0))) void this.submit({ type: "trip.failed", tripId: id, reason: `${this.me.name} no longer has enough.` });
  }

  /* Submitting: kept on disk, and sent again until the log shows it or the hub refuses it. */
  private async submitNow(body: Entry) { const e = await this.seal(body); this.pending.set(body.id, e); await this.o.store.put("pending", body.id, e); this.resentAt = -Infinity; this.changed(); }
  private submit(b: DistributiveOmit<Entry, "id" | "at">) { return this.run(() => this.submitNow({ ...b, id: newId(this.now()), at: this.now() } as Entry)); }
  private async drop(id: string, reason: string) { const p = this.pending.get(id); if (!p) return; this.pending.delete(id); await this.o.store.put("pending", id, null); if (reason !== "repeat") this.refusals.push({ entry: p.body, reason }); this.changed(); }
  private async accept(from: string, entries: SignedEntry[]) {
    const r = this.raft; if (!r) return;
    if (!r.active(this.now())) { if (r.leader && r.leader !== this.me.deviceId && from !== r.leader) await this.tell(r.leader, { type: "submit", entries }); return; }
    for (const e of entries) {
      if (e.body.type === "plan" || e.body.type === "noop" || !this.ok(e)) continue; // only the hub itself writes those two
      if (this.state.has(e.body.id)) { await this.refuse(e, "repeat"); continue; }
      if (this.tentative.has(e.body.id)) continue;
      const why = this.tentative.refusal(e);
      if (!why) await this.effect(r.propose(e, this.now()));
      else if (why === "repeat" || this.hopeless(e.body)) await this.refuse(e, why); // anything else may become valid once an earlier step arrives
    }
  }
  private hopeless(b: Entry) { const t = "tripId" in b ? this.state.trips.get(b.tripId) : undefined; return b.type === "order.cancelled" ? this.state.orders.has(b.orderId) : t?.status === "void" || (b.type === "trip.failed" && !!t && t.status !== "assigned"); }
  private refuse(e: SignedEntry, reason: string) { return e.by === this.me.deviceId ? this.drop(e.body.id, reason) : this.tell(e.by, { type: "refused", entryId: e.body.id, reason }); }

  /* FIND, answered by each shop for itself. */
  private taken(skip: Set<string>) { return this.state.taken(this.me.id, new Set([...skip, ...this.imported])); }
  private free(skip: Set<string>) {
    const now = this.now(), { promised, gone } = this.taken(skip), held = new Map<string, number>();
    for (const [q, h] of this.holds) if (h.expires <= now) this.holds.delete(q); else for (const i of h.items) held.set(i.productId, (held.get(i.productId) ?? 0) + i.qtyMilli);
    return (this.o.shelf?.() ?? []).map((i) => ({ ...i, freeMilli: i.onHandMilli - (promised.get(i.productId) ?? 0) - (gone.get(i.productId) ?? 0) - (held.get(i.productId) ?? 0), promisedMilli: promised.get(i.productId) ?? 0, goneMilli: gone.get(i.productId) ?? 0 }));
  }
  private async offer(q: Extract<Wire, { type: "query" }>): Promise<Signed<Offer>> {
    const shelf = this.free(new Set(q.replaces)), expires = this.now() + HOLD_TTL_MS;
    const items = q.items.flatMap((i) => { const s = shelf.find((x) => x.productId === i.productId), n = capOffer(i.qtyMilli, s?.freeMilli ?? 0); return s && n > 0 ? [{ productId: i.productId, qtyMilli: n, pricePaise: s.pricePaise }] : []; });
    this.holds.set(q.qid, { items, expires }); return this.seal({ qid: q.qid, shopId: this.me.id, expires, items });
  }

  private async handle(from: string, m: Wire): Promise<void> {
    const who = this.member(from)!, shop = who.kind === "shop";
    switch (m.type) {
      case "raft": if (this.raft && shop) await this.effect(this.raft.step(from, m.m, this.now())); break;
      case "submit": await this.accept(from, m.entries); break;
      case "refused": if (shop) await this.drop(m.entryId, m.reason); break;
      case "query": if (this.voter && shop) await this.tell(from, { type: "offer", offer: await this.offer(m) }); break;
      case "offer": { const a = this.ask, o = m.offer; if (a && o.body.qid === a.qid && who.id === o.body.shopId && o.by === from && a.waiting.has(from) && (from === this.me.deviceId || checkSigned(this.o.roster.laneId, o, who.publicKey))) { a.waiting.delete(from); a.offers.push(o); if (!a.waiting.size) await this.solve(); } break; }
      case "release": if (shop) this.holds.delete(m.qid); break;
      case "beat": if (shop && !this.raft) { this.hub = from; this.hubSeen = this.now(); } if (shop) this.short = new Set(m.short); this.changed(); break;
      case "here": if (who.kind === "rider") { const was = this.riders.get(who.id)?.available; this.riders.set(who.id, { available: m.available, lat: m.lat, lng: m.lng, seen: this.now() }); if (m.available && !was) this.dirtyAt = this.now(); } break;
      case "trips": if (shop && this.me.kind === "rider") { if (JSON.stringify(m.items) !== JSON.stringify(this.mine.items)) await this.o.store.put("mine", "now", m); this.mine = m; for (const id of m.done) await this.drop(id, "repeat"); this.changed(); } break;
      case "door": if (shop && this.me.kind === "rider" && this.mine.items.some((t) => t.orders.some((o) => o.id === m.door.orderId && o.originShopId === who.id))) { await this.keepDoor(m.door); await this.tell(from, { type: "got", what: "door", id: m.door.orderId }); this.changed(); } break;
      case "got": if (m.what === "door") this.doorAcks.add(`${m.id}|${from}`); else { const q = this.requests.get(m.id); if (q && !this.acked.has(m.id)) { this.acked.add(m.id); await this.o.store.put("request", m.id, { ...q, acked: true }); } } break;
      case "request":
        if (!this.voter || m.order.originShopId !== this.me.id || m.order.id !== m.door.orderId) break;
        if (!this.watch.has(m.order.id)) { await this.keepDoor(m.door); this.watch.set(m.order.id, from); await this.o.store.put("watch", m.order.id, { orderId: m.order.id, deviceId: from }); await this.submitNow({ type: "order.placed", id: newId(this.now()), at: this.now(), order: coarse(m.order) }); }
        await this.tell(from, { type: "got", what: "request", id: m.order.id }); break;
      case "status": if (shop) { this.statuses.set(m.orderId, { status: m.status, code: m.code, rider: m.rider, at: m.at }); this.changed(); } break;
    }
  }
  private async keepDoor(d: Door) { this.doors.set(d.orderId, d); await this.o.store.put("door", d.orderId, d); }

  /** Call about four times a second. */
  tick() { return this.run(() => this.step()); }
  private async step() {
    if (this.stopped) return; const now = this.now(), r = this.raft;
    if (r) await this.effect(r.tick(now));
    if (r?.active(now)) { this.hub = this.me.deviceId; await this.lead(now); } else { this.ask = null; if (r) this.hub = r.leader === this.me.deviceId ? null : r.leader; }
    if (now - this.resentAt < RESEND_MS) return;
    this.resentAt = now;
    for (const [link, l] of this.links) if (!l.device) await this.o.transport.send(link, JSON.stringify({ hi: l.nonce })); // the greeting may have been lost
    const entries = [...this.pending.values()].slice(0, 20), near = [...this.links.values()].flatMap((l) => (l.told && l.device && this.member(l.device)?.kind === "shop" ? [l.device] : []));
    if (entries.length && (this.hub || near.length)) { for (const e of entries) this.sent.add(e.body.id); const to = this.hub && (this.hub === this.me.deviceId || near.includes(this.hub)) ? this.hub : near[0]; if (to === this.me.deviceId) await this.accept(to, entries); else if (to) await this.tell(to, { type: "submit", entries }); }
    if (this.me.kind === "rider") for (const d of near) await this.tell(d, { type: "here", ...this.here });
    for (const q of this.requests.values()) { const s = this.shops().find((m) => m.id === q.order.originShopId); if (s && !this.acked.has(q.order.id) && near.includes(s.deviceId)) { this.sent.add(q.order.id); await this.tell(s.deviceId, { type: "request", order: q.order, door: q.door }); } }
    if (this.voter) await this.sendDoors();
  }
  /** The shop that took an order gives its address to that order's rider, and to nobody else. */
  private async sendDoors() {
    for (const o of this.state.orders.values()) {
      if (o.originShopId !== this.me.id) continue;
      const t = o.tripId ? this.state.trips.get(o.tripId) : null, d = this.doors.get(o.id), open = o.status === "planned" || o.status === "picking" || o.status === "on_the_way";
      if (t && d && open) for (const m of this.o.roster.members) if (m.kind === "rider" && m.id === t.riderId && !this.doorAcks.has(`${o.id}|${m.deviceId}`)) await this.tell(m.deviceId, { type: "door", door: d });
      const to = this.watch.get(o.id); if (to) await this.tell(to, { type: "status", orderId: o.id, code: o.code, status: o.status, rider: t ? (this.riderName(t.riderId) ?? null) : null, at: this.now() });
    }
  }
  riderName = (id: string) => this.o.roster.members.find((m) => m.kind === "rider" && m.id === id)?.name;
  shopName = (id: string) => this.shops().find((m) => m.id === id)?.name ?? "A former member";

  /* The hub: PLAN */
  private async lead(now: number) {
    if (now - this.beatAt >= 1000) {
      this.beatAt = now;
      for (const l of [...this.links.values()]) {
        const m = l.device ? this.member(l.device) : null; if (!m) continue;
        await this.tell(m.deviceId, { type: "beat", short: [...this.short] });
        if (m.kind === "rider") await this.tell(m.deviceId, { type: "trips", done: this.recentFrom(m.deviceId), items: [...this.state.trips.values()].filter((t) => t.riderId === m.id && (t.status === "assigned" || t.status === "started")).map((t) => ({ orders: t.orderIds.map((id) => plain(this.state.orders.get(id)!)), trip: { id: t.id, riderId: t.riderId, orderIds: t.orderIds, stops: t.stops, uses: t.uses, costMin: t.costMin, endMin: t.endMin }, planId: t.planId, at: t.plannedAt, status: t.status as "assigned", packed: t.packed, picked: t.picked, delivered: t.delivered })) });
      }
    }
    if (this.ask) { if (now >= this.ask.until) await this.solve(); return; }
    const waiting = [...this.state.orders.values()].filter((o) => o.status === "waiting"); if (!waiting.length) { this.short.clear(); return; }
    if (this.raft!.last > this.raft!.commit || now - this.dirtyAt < DEBOUNCE_MS || (this.triedAt >= this.dirtyAt && now - this.triedAt < RETRY_PLAN_MS) || !this.ready(now).length) return;
    this.triedAt = now;
    const movable = [...this.state.trips.values()].filter(this.state.movable), pool = [...waiting, ...movable.flatMap((t) => t.orderIds.map((id) => this.state.orders.get(id)!))].sort((x, y) => y.priority - x.priority || x.placedAt - y.placedAt).slice(0, 16);
    const replaces = movable.filter((t) => t.orderIds.every((id) => pool.some((o) => o.id === id))).map((t) => t.id), orders = pool.filter((o) => o.status === "waiting" || replaces.includes(o.tripId!)), need = new Map<string, number>();
    for (const o of orders) for (const i of o.items) need.set(i.productId, (need.get(i.productId) ?? 0) + i.qtyMilli);
    const asked = this.shops().map((m) => m.deviceId).filter((d) => d === this.me.deviceId || this.linkTo(d)), qid = newId(now);
    this.ask = { qid, until: now + OFFER_WAIT_MS, replaces, orders: orders.map((o) => o.id), offers: [], waiting: new Set(asked) };
    for (const d of asked) await this.tell(d, { type: "query", qid, items: [...need].map(([productId, qtyMilli]) => ({ productId, qtyMilli })), replaces });
  }
  private recentFrom(device: string) { const r = this.raft!; return r.log.slice(Math.max(0, r.commit - 200), r.commit).filter((x) => x.data.by === device).map((x) => x.data.body.id); }
  private ready(now: number) {
    const busy = new Map([...this.state.trips.values()].filter((t) => t.status === "started").map((t) => [t.riderId, Math.max(1, t.endMin - (now - t.startedAt!) / 60_000)]));
    return [...this.riders].filter(([, r]) => r.available && now - r.seen < RIDER_SEEN_MS).map(([id, r]) => ({ id, ...r, ready: busy.get(id) ?? 0 }));
  }
  private async solve() {
    const a = this.ask!, now = this.now(), P = this.o.roster.settings; this.ask = null;
    const placed = a.offers.filter((o) => o.body.items.length).map((o) => ({ m: this.member(o.by)!, items: o.body.items })).filter((x) => x.m.lat !== null && x.m.lng !== null);
    const shops = [...placed.filter((x) => x.m.id === this.me.id), ...placed.filter((x) => x.m.id !== this.me.id)].slice(0, 8), orders = a.orders.map((id) => this.state.orders.get(id)!), riders = this.ready(now);
    const release = async (keep: Set<string>) => { for (const o of a.offers) if (!keep.has(o.body.shopId)) await this.tell(o.by, { type: "release", qid: a.qid }); };
    if (!shops.length || !riders.length) { if (!shops.length) for (const o of orders) if (o.status === "waiting") this.short.add(o.id); return release(new Set()); }
    const hub = shops[0]!.m, origin = { lat: this.me.lat ?? hub.lat!, lng: this.me.lng ?? hub.lng! }, products = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
    const problem: Lane = {
      shops: shops.map((s) => toLocal(origin, { lat: s.m.lat!, lng: s.m.lng! })), stock: shops.map((s) => products.map((p) => s.items.find((i) => i.productId === p)?.qtyMilli ?? 0)),
      riders: riders.map((x) => ({ at: x.ready || x.lat === null || x.lng === null ? { x: 0, y: 0 } : toLocal(origin, { lat: x.lat, lng: x.lng }), ready: x.ready })),
      orders: orders.map((o) => { const n = new Map<number, number>(); for (const i of o.items) { const k = products.indexOf(i.productId); n.set(k, (n.get(k) ?? 0) + i.qtyMilli); } return { at: toLocal(origin, o), items: [...n] as [number, number][], waited: Math.max(0, (now - o.placedAt) / 60_000), priority: o.priority }; }),
    };
    const base = { ...PHONE_SOLVER, ...this.o.solver }, res = planDispatch(problem, { ...base, params: { ...base.params, speed: P.riderSpeedMPerMin, promise: P.promiseMin, maxBundle: P.maxOrdersPerTrip } }, { compare: false });
    const chosen = res.chosen.map((i) => res.trips[i]!), done = new Set(chosen.flatMap((t) => t.dropSeq));
    orders.forEach((o, i) => { if (!done.has(i) && o.status === "waiting" && !res.trips.some((t) => t.orders & (1 << i))) this.short.add(o.id); else this.short.delete(o.id); });
    this.lastPlan = { ms: res.tripGenMs + res.solveMs, variables: res.qubo.variables, proven: res.proven, orders: orders.length, trips: chosen.length };
    if (!chosen.length) return release(new Set());
    const trips = chosen.map((t) => ({
      id: newId(now), riderId: riders[t.rider]!.id, orderIds: t.dropSeq.map((i) => orders[i]!.id), costMin: t.cost, endMin: t.end,
      stops: [...t.shopSeq.map((s, k) => ({ id: newId(now), kind: "pickup" as const, shopId: shops[s]!.m.id, orderId: null, etaMin: t.shopEta[k]! })), ...t.dropSeq.map((i, k) => ({ id: newId(now), kind: "drop" as const, shopId: null, orderId: orders[i]!.id, etaMin: t.eta[k]! }))],
      uses: t.dropSeq.flatMap((i) => orders[i]!.items.map((l) => { const s = shops[t.uses.find((u) => products[u.sku] === l.productId)!.shop]!; return { orderId: orders[i]!.id, shopId: s.m.id, productId: l.productId, qtyMilli: l.qtyMilli, pricePaise: Math.min(l.pricePaise, s.items.find((x) => x.productId === l.productId)!.pricePaise) }; })),
    })), keep = new Set(trips.flatMap((t) => t.uses.map((u) => u.shopId)));
    const plan = await this.seal<Entry>({ type: "plan", id: newId(now), at: now, qid: a.qid, replaces: a.replaces, trips, offers: a.offers.filter((o) => keep.has(o.body.shopId)), solver: { variables: res.qubo.variables, ms: Math.round(this.lastPlan.ms), proven: res.proven } });
    if (this.tentative.refusal(plan)) { this.triedAt = 0; return release(new Set()); } // something moved while asking, so ask again
    await this.effect(this.raft!.propose(plan, this.now())); await release(keep);
  }

  /* What the app calls */
  hubInfo() { const alive = this.hub && (this.raft ? this.hub !== this.me.deviceId || this.raft.active(this.now()) : this.now() - this.hubSeen < HUB_GONE_MS), m = alive ? this.member(this.hub!) : undefined; return m ? { deviceId: m.deviceId, name: m.name, me: m.deviceId === this.me.deviceId } : null; }
  nearby(): LinkInfo[] { return [...this.links.values()].flatMap((l) => { const m = l.device ? this.member(l.device) : undefined; return m ? [{ deviceId: m.deviceId, name: m.name, kind: m.kind }] : []; }); }
  quorum() { const shops = this.shops().length; return { shops, near: this.nearby().filter((x) => x.kind === "shop").length + (this.voter ? 1 : 0), need: Math.floor(shops / 2) + 1 }; }
  waitingToSend = () => this.pending.size + [...this.requests.keys()].filter((id) => !this.acked.has(id)).length;
  /** Orders from this phone that the lane has not taken yet. `sent` means another phone may already have a copy. */
  untaken(): { order: LaneOrderIn; door: Door | null; sent: boolean }[] {
    const own = [...this.pending.values()].flatMap((e) => (e.body.type === "order.placed" && !this.tentative.orders.has(e.body.order.id) ? [{ order: e.body.order, door: this.doors.get(e.body.order.id) ?? null, sent: this.sent.has(e.body.id) }] : []));
    return [...own, ...[...this.requests.values()].filter((q) => !this.acked.has(q.order.id)).map((q) => ({ order: q.order, door: q.door, sent: this.sent.has(q.order.id) }))];
  }
  /** Takes an order back so it can go another way. Once it was sent, another phone could still act on it, so a person must insist. */
  withdraw(orderId: string, insist = false) {
    return this.run(async () => {
      const u = this.untaken().find((x) => x.order.id === orderId); if (!u || (u.sent && !insist)) return null;
      for (const e of [...this.pending.values()]) if (e.body.type === "order.placed" && e.body.order.id === orderId) { this.pending.delete(e.body.id); await this.o.store.put("pending", e.body.id, null); }
      if (this.requests.delete(orderId)) await this.o.store.put("request", orderId, null);
      if (this.doors.delete(orderId)) await this.o.store.put("door", orderId, null);
      this.statuses.delete(orderId); this.changed(); return u;
    });
  }
  openRequests = () => [...this.requests.values()];
  door = (orderId: string) => this.doors.get(orderId) ?? null;
  /** A shop takes an order. The name and address stay on this phone until a rider is chosen. */
  place(order: LaneOrderIn, door: Door) { return this.run(async () => { await this.keepDoor(door); await this.submitNow({ type: "order.placed", id: newId(this.now()), at: this.now(), order: coarse(order) }); }); }
  /** A customer nearby asks a shop to take their order. */
  request(order: LaneOrderIn, door: Door) { return this.run(async () => { await this.o.store.put("request", order.id, { order, door }); this.requests.set(order.id, { order, door }); this.statuses.set(order.id, { status: "sending", code: order.code, rider: null, at: this.now() }); this.resentAt = -Infinity; this.changed(); }); }
  cancel(orderId: string) { return this.submit({ type: "order.cancelled", orderId }); }
  packed(tripId: string) { return this.submit({ type: "trip.packed", tripId }); }
  cannotSupply(tripId: string, reason: string) { return this.submit({ type: "trip.failed", tripId, reason }); }
  setHere(h: { available: boolean; lat: number | null; lng: number | null }) { this.here = h; this.resentAt = -Infinity; }
  startTrip(tripId: string) { return this.submit({ type: "trip.started", tripId }); }
  pickUp(tripId: string, shopId: string) { return this.submit({ type: "trip.picked", tripId, shopId }); }
  deliver(tripId: string, proof: SignedProof) { return this.run(async () => { this.proofs.set(proof.orderId, proof); await this.o.store.put("proof", proof.orderId, proof); await this.submitNow({ type: "order.delivered", id: newId(this.now()), at: this.now(), tripId, orderId: proof.orderId, proofSha256: proofHash(proof.bundle) }); }); }
  /** A rider's trips as the hub last described them, plus the steps taken since, so the screen is right even out of range. */
  riderTrips(): RiderTrip[] {
    const s = new LaneState(this.o.roster.members);
    for (const { orders, trip, ...x } of this.mine.items) {
      const all = trip.stops.every((p) => p.kind === "drop" || x.picked.includes(p.shopId!));
      for (const o of orders) s.orders.set(o.id, { ...o, tripId: trip.id, deliveredAt: null, status: x.delivered.includes(o.id) ? "delivered" : x.status === "assigned" ? "planned" : all ? "on_the_way" : "picking" });
      s.trips.set(trip.id, { ...trip, planId: x.planId, plannedAt: x.at, offers: [], status: x.status, startedAt: null, packed: x.packed, picked: [...x.picked], delivered: [...x.delivered], pickedAt: {}, voidReason: null });
    }
    for (const e of this.pending.values()) s.apply(e);
    return [...s.trips.values()].map((trip) => ({ trip, orders: trip.orderIds.map((id) => s.orders.get(id)!), doors: trip.orderIds.map((id) => this.doors.get(id) ?? null) }));
  }
  /** What this phone can give the server: the committed log, and the private parts only it holds. */
  upload(have = 0, max = 300) { const r = this.raft; return { logId: this.o.roster.version, entries: r ? r.log.slice(have, Math.min(r.commit, have + max)).map((x, i) => ({ index: have + i + 1, term: x.term, entry: x.data })) : [], doors: this.voter ? [...this.doors.values()] : [], proofs: [...this.proofs.values()] }; }
  /**
   * The server now counts these trips itself, so they stop coming off this shelf. Call it with the freshly pulled stock in
   * place. Once a trip is finished and safely on the server, its addresses are deleted from this phone.
   */
  markImported(trips: ImportedTrip[]) {
    return this.run(async () => {
      for (const t of trips) {
        if (!this.imported.has(t.tripId)) { this.imported.add(t.tripId); await this.o.store.put("imported", t.tripId, t.tripId); }
        if (t.done) for (const id of t.orderIds) for (const [kind, map] of [["door", this.doors], ["proof", this.proofs], ["watch", this.watch], ["request", this.requests]] as const) if (map.delete(id)) await this.o.store.put(kind, id, null);
      }
      this.changed();
    });
  }
  /** Orders and trips the lane still has to finish or hand to the server. */
  openWork() { if (!this.raft) return this.riderTrips().filter((t) => t.trip.status === "started").length + this.proofs.size; return [...this.state.trips.values()].filter((t) => t.status === "started" || (t.status === "completed" && !this.imported.has(t.id))).length + [...this.state.orders.values()].filter((o) => o.status === "waiting" || o.status === "planned").length; }
  isImported = (tripId: string) => this.imported.has(tripId);
  myShelf() { return this.free(new Set()); }
}
/** Hands a lane's offline work to the server, a few hundred lines at a time. Safe to repeat. `from` is how much the server had last time. Returns what the server has and what it still waits for. */
export async function handOver(node: LaneNode, laneId: string, call: Client, from = 0) {
  for (let have = from, guard = 0; ; guard++) {
    const part = node.upload(have), r = await call("sync.lane", { body: { laneId, ...part } });
    if (r.have < have && guard < 100) { have = r.have; continue; } // it has less than we thought, so fill the gap
    if (!part.entries.length || r.have === have || guard > 100) return { imported: r.imported, waiting: r.waiting, have: r.have };
    have = r.have;
  }
}
