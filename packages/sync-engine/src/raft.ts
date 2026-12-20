/**
 * The lane's shared log, kept by a majority of shop phones (Raft, with pre-vote and leader leases).
 * A phone is the hub only while a majority has answered it within LEASE_MS, and no phone votes for a new hub until
 * ELECTION_MIN_MS after it last heard the old one. Because the lease is shorter, two hubs are never active together.
 * This class is pure: it returns what to store and what to send, and the caller stores before it sends.
 */
export const HEARTBEAT_MS = 1000, LEASE_MS = 3500, ELECTION_MIN_MS = 5000;
export interface LogItem<T> { term: number; data: T }
export type RaftMsg<T> =
  | { k: "vote"; pre: boolean; term: number; lastIndex: number; lastTerm: number }
  | { k: "voted"; pre: boolean; term: number; ok: boolean }
  | { k: "append"; term: number; prevIndex: number; prevTerm: number; items: LogItem<T>[]; commit: number; at: number }
  | { k: "appended"; term: number; ok: boolean; match: number; at: number };
export interface Out<T> { send: { to: string; msg: RaftMsg<T> }[]; vote?: boolean; logFrom?: number }
type Role = "follower" | "asking" | "candidate" | "leader";

export class Raft<T> {
  role: Role = "follower"; leader: string | null = null; commit = 0;
  private heard: number; private deadline = 0; private votes = new Set<string>(); private next = new Map<string, number>(); private match = new Map<string, number>(); private ack = new Map<string, number>();
  private lastBeat = 0; private since = 0; private firstOwn = 0; private out: Out<T> = { send: [] };
  readonly others: string[]; readonly majority: number;
  constructor(readonly self: string, voters: string[], private noop: T, now: number, private o: { preferred?: boolean; random?: () => number; maxItemBytes?: number } = {}, public term = 0, public votedFor: string | null = null, public log: LogItem<T>[] = [], commit = 0) {
    this.others = voters.filter((v) => v !== self); this.majority = Math.floor(voters.length / 2) + 1; this.commit = Math.min(commit, log.length);
    this.heard = now; this.wait(now); // a restarted phone also waits, since it may have just promised a hub its support
  }
  get last() { return this.log.length; }
  private termAt = (i: number) => (i ? (this.log[i - 1]?.term ?? -1) : 0);
  private wait(now: number, retry = false) { const r = (this.o.random ?? Math.random)(); this.deadline = now + (retry ? 800 + 1200 * r : ELECTION_MIN_MS + (this.o.preferred ? 100 + 200 * r : 1200 + 3000 * r)); }
  private flush() { const o = this.out; this.out = { send: [] }; return o; }
  private follow(term: number, now: number) { if (term > this.term) { this.term = term; this.votedFor = null; this.out.vote = true; } if (this.role !== "follower") { this.role = "follower"; this.leader = null; this.wait(now, true); } }
  private majorityAck(now: number) { return [now, ...this.others.map((x) => this.ack.get(x) ?? -Infinity)].sort((a, b) => b - a)[this.majority - 1]!; }
  /** True only while this phone may act as the hub. */
  active(now: number) { return this.role === "leader" && this.commit >= this.firstOwn && now - this.majorityAck(now) <= LEASE_MS; }
  private loyal(now: number) { return this.role === "leader" ? now - this.majorityAck(now) <= LEASE_MS : now - this.heard < ELECTION_MIN_MS; }

  tick(now: number): Out<T> {
    if (this.role === "leader") {
      if (now - Math.max(this.majorityAck(now), this.since) > LEASE_MS) { this.role = "follower"; this.leader = null; this.wait(now, true); }
      else if (now - this.lastBeat >= HEARTBEAT_MS) this.beat(now);
    } else if (now >= this.deadline) {
      this.role = "asking"; this.leader = null; this.votes = new Set([this.self]); this.wait(now, true);
      if (this.majority === 1) this.stand(now); else for (const to of this.others) this.out.send.push({ to, msg: { k: "vote", pre: true, term: this.term + 1, lastIndex: this.last, lastTerm: this.termAt(this.last) } });
    }
    return this.flush();
  }
  private stand(now: number) {
    this.role = "candidate"; this.term++; this.votedFor = this.self; this.out.vote = true; this.votes = new Set([this.self]); this.wait(now, true);
    if (this.majority === 1) this.lead(now); else for (const to of this.others) this.out.send.push({ to, msg: { k: "vote", pre: false, term: this.term, lastIndex: this.last, lastTerm: this.termAt(this.last) } });
  }
  private lead(now: number) {
    this.role = "leader"; this.leader = this.self; this.since = now; this.ack.clear(); this.next.clear(); this.match.clear();
    this.log.push({ term: this.term, data: this.noop }); this.firstOwn = this.last; this.out.logFrom = this.last; this.advance(); this.beat(now);
  }
  private beat(now: number) { this.lastBeat = now; for (const to of this.others) this.feed(to, now); }
  private feed(to: string, now: number) {
    const next = this.next.get(to) ?? this.last, prev = Math.max(0, next - 1), items: LogItem<T>[] = []; let size = 0;
    for (let i = prev; i < this.last; i++) { const n = JSON.stringify(this.log[i]).length; if (items.length && size + n > (this.o.maxItemBytes ?? 20_000)) break; size += n; items.push(this.log[i]!); }
    this.out.send.push({ to, msg: { k: "append", term: this.term, prevIndex: prev, prevTerm: this.termAt(prev), items, commit: this.commit, at: now } });
  }
  private advance() { const n = [this.last, ...this.others.map((x) => this.match.get(x) ?? 0)].sort((a, b) => b - a)[this.majority - 1]!; if (n > this.commit && this.termAt(n) === this.term) { this.commit = n; return true; } return false; }
  propose(data: T, now: number): Out<T> | null {
    if (!this.active(now)) return null;
    this.log.push({ term: this.term, data }); this.out.logFrom = Math.min(this.out.logFrom ?? Infinity, this.last); this.advance(); this.beat(now); return this.flush();
  }

  step(from: string, m: RaftMsg<T>, now: number): Out<T> {
    if (!this.others.includes(from)) return { send: [] };
    const reply = (msg: RaftMsg<T>) => void this.out.send.push({ to: from, msg });
    const current = () => { const a = m as { lastIndex: number; lastTerm: number }, t = this.termAt(this.last); return a.lastTerm > t || (a.lastTerm === t && a.lastIndex >= this.last); };
    if (m.k === "vote") {
      if (this.loyal(now)) return this.flush(); // the hub is alive, so nobody gets a vote
      if (m.pre) { reply({ k: "voted", pre: true, term: m.term, ok: m.term > this.term && current() }); return this.flush(); }
      if (m.term > this.term) this.follow(m.term, now);
      const ok = m.term === this.term && (this.votedFor === null || this.votedFor === from) && current();
      if (ok && this.votedFor !== from) { this.votedFor = from; this.out.vote = true; }
      if (ok) this.wait(now);
      reply({ k: "voted", pre: false, term: this.term, ok });
    } else if (m.k === "voted") {
      if (!m.pre && m.term > this.term) this.follow(m.term, now);
      else if (m.ok && m.pre && this.role === "asking" && m.term === this.term + 1) { this.votes.add(from); if (this.votes.size >= this.majority) this.stand(now); }
      else if (m.ok && !m.pre && this.role === "candidate" && m.term === this.term) { this.votes.add(from); if (this.votes.size >= this.majority) this.lead(now); }
    } else if (m.k === "append") {
      if (m.term < this.term) { reply({ k: "appended", term: this.term, ok: false, match: 0, at: m.at }); return this.flush(); }
      this.follow(m.term, now); this.leader = from; this.heard = now; this.wait(now);
      if (m.prevIndex > this.last || this.termAt(m.prevIndex) !== m.prevTerm) { reply({ k: "appended", term: this.term, ok: false, match: Math.max(0, Math.min(this.last, m.prevIndex - 1)), at: m.at }); return this.flush(); }
      m.items.forEach((x, k) => { const i = m.prevIndex + k + 1; if (this.termAt(i) === x.term && i <= this.last) return; this.log.length = i - 1; this.log.push(x); this.out.logFrom = Math.min(this.out.logFrom ?? Infinity, i); });
      const match = m.prevIndex + m.items.length; this.commit = Math.max(this.commit, Math.min(m.commit, match));
      reply({ k: "appended", term: this.term, ok: true, match, at: m.at });
    } else {
      if (m.term > this.term) { this.follow(m.term, now); return this.flush(); }
      if (this.role !== "leader" || m.term !== this.term) return this.flush();
      this.ack.set(from, Math.max(this.ack.get(from) ?? -Infinity, m.at));
      if (m.ok) { this.match.set(from, Math.max(this.match.get(from) ?? 0, m.match)); this.next.set(from, this.match.get(from)! + 1); if (this.advance()) this.beat(now); else if (this.match.get(from)! < this.last) this.feed(from, now); }
      else { this.next.set(from, Math.max(1, Math.min((this.next.get(from) ?? this.last) - 1, m.match + 1))); this.feed(from, now); }
    }
    return this.flush();
  }
}
