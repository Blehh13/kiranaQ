import { useCallback, useEffect, useState } from "react";
import { useApp } from "./app";
import type { StoreItem } from "./types";
export type Kind = "mine" | "counter"; export interface Basket { lines: Record<string, number>; channel: "app" | "text" | "voice" | "counter"; envelopeId: string | null }
const none: Basket = { lines: {}, channel: "app", envelopeId: null }, live = new Map<string, Basket>(), hear = new Set<() => void>();
/** Kept on the phone, so a half-made order survives a restart. Prices come fresh from the lane each time. */
export function useBasket(kind: Kind) {
  const { core, laneId, me, data } = useApp(), key = `${me?.user.id}:${laneId}:${kind}`, [, draw] = useState(0);
  useEffect(() => { const f = () => draw((n) => n + 1); hear.add(f); if (!live.has(key)) void core.recall<Basket>("basket", key).then((b) => { live.set(key, b ?? none); hear.forEach((h) => h()); }); return () => { hear.delete(f); }; }, [core, key]);
  const b = live.get(key) ?? none, save = useCallback((v: Basket) => { live.set(key, v); hear.forEach((h) => h()); void core.remember("basket", key, v); }, [core, key]);
  const rows = Object.entries(b.lines).flatMap(([id, q]) => { const p = data?.catalogue.find((x) => x.id === id); return p ? [{ p, q, gone: !p.pricePaise }] : []; });
  return { rows, channel: b.channel, envelopeId: b.envelopeId, of: (id: string) => b.lines[id] ?? 0, set: (id: string, q: number) => { const lines = { ...b.lines }; if (q > 0) lines[id] = q; else delete lines[id]; save({ ...b, lines }); }, add: (more: { p: StoreItem; q: number }[], channel: Basket["channel"], envelopeId: string | null) => { const lines = { ...b.lines }; for (const x of more) lines[x.p.id] = (lines[x.p.id] ?? 0) + x.q; save({ lines, channel, envelopeId }); }, clear: () => save(none) };
}
