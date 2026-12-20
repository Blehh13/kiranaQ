import type { Caller, Me } from "@/lib/client";

/** One moment of the recorded evening: who is looking, and what the API told them. Made by packages/core/scripts/record-tour.ts. */
export interface Scene { at: string; me: Me; answers: Record<string, unknown> }
export type Recording = Record<string, Scene>;

const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/, DATE = /^\d{4}-\d\d-\d\d$/, HOUR = 3_600_000, DAY = 24 * HOUR, IST = 5.5 * HOUR;
/**
 * Moves recorded times to now, so "in 8 min" and "this week" stay true. Recent times move by the exact gap, and older
 * ones by whole days, which keeps their time of day. A signed record is left alone, or its signature would stop matching.
 */
export function shift(v: unknown, at: number, now: number): unknown {
  const days = Math.floor((now + IST) / DAY) - Math.floor((at + IST) / DAY);
  const go = (x: unknown): unknown => {
    if (typeof x === "string") {
      if (DATE.test(x)) return new Date(Date.parse(x) + days * DAY).toISOString().slice(0, 10);
      if (!MOMENT.test(x)) return x;
      const t = Date.parse(x), whole = t + days * DAY; // late at night, whole days could land in the future
      return new Date(t > at - 3 * HOUR || whole > now ? t + now - at : whole).toISOString();
    }
    if (Array.isArray(x)) return x.map(go);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, k === "bundle" ? y : go(y)]));
    return x;
  };
  return go(v);
}

/** Answers API calls from one scene. `name?key=value` is the answer for one filter, and the plain name is for everything else. */
export function answerFrom(scene: Scene): Caller {
  return async (name, args) => {
    const query = (args as { query?: Record<string, unknown> } | undefined)?.query ?? {}, key = Object.entries(query).map(([k, v]) => `${name}?${k}=${String(v)}`).find((k) => k in scene.answers) ?? name;
    if (!(key in scene.answers)) throw new Error(`The tour has no recorded answer for ${name}`);
    return shift(scene.answers[key], Date.parse(scene.at), Date.now());
  };
}
