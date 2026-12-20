/**
 * How phones in a lane reach each other. Android uses Nearby Connections (Bluetooth and Wi-Fi Direct). Anything that can
 * carry short strings between devices can implement this. Links are not trusted: the node proves who is on the other end.
 */
export interface TransportEvents { up(link: string): void; down(link: string): void; data(link: string, text: string): void }
export interface Transport {
  readonly name: string;
  /** Largest message the link carries, in bytes. */
  readonly maxBytes: number;
  start(laneId: string, deviceId: string, on: TransportEvents): Promise<void>;
  stop(): Promise<void>;
  send(link: string, text: string): Promise<void>;
}

/** Phones in one process, joined by links that can be cut, slowed or made to lose messages. For tests and the load test. */
export class LoopbackNetwork {
  private ends = new Map<string, TransportEvents>();
  private cut = new Set<string>();
  private queue: { at: number; from: string; to: string; text: string }[] = [];
  now = 0; sent = 0; bytes = 0;
  constructor(private o: { delayMs?: [number, number]; loss?: number; random?: () => number } = {}) {}
  private key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  private rand = () => (this.o.random ?? Math.random)();
  private linked = (a: string, b: string) => this.ends.has(a) && this.ends.has(b) && !this.cut.has(this.key(a, b));
  transport(id: string): Transport {
    return {
      name: "loopback", maxBytes: 32_000,
      start: async (_lane, _device, on) => { const others = [...this.ends.keys()].filter((x) => x !== id); this.ends.set(id, on); for (const x of others) if (this.linked(id, x)) { on.up(x); this.ends.get(x)!.up(id); } },
      stop: async () => { this.ends.delete(id); for (const [x, e] of this.ends) if (!this.cut.has(this.key(id, x))) e.down(id); },
      send: async (to, text) => {
        if (!this.linked(id, to)) return;
        this.sent++; this.bytes += text.length;
        if (this.rand() < (this.o.loss ?? 0)) return;
        const [a, b] = this.o.delayMs ?? [5, 40]; this.queue.push({ at: this.now + a + (b - a) * this.rand(), from: id, to, text });
      },
    };
  }
  /** Moves a phone out of range of some others, or back. */
  setLink(a: string, b: string, up: boolean) {
    const was = this.linked(a, b); if (up) this.cut.delete(this.key(a, b)); else this.cut.add(this.key(a, b));
    const is = this.linked(a, b); if (was === is) return;
    for (const [x, y] of [[a, b], [b, a]] as const) { const e = this.ends.get(x); if (is) e?.up(y); else e?.down(y); }
  }
  isolate(id: string, away: boolean, from = [...this.ends.keys()]) { for (const x of from) if (x !== id) this.setLink(id, x, !away); }
  deliver(now: number) {
    this.now = now; const due = this.queue.filter((m) => m.at <= now).sort((a, b) => a.at - b.at); this.queue = this.queue.filter((m) => m.at > now);
    for (const m of due) if (this.linked(m.from, m.to)) this.ends.get(m.to)!.data(m.from, m.text);
  }
}
