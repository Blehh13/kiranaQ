"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Bike, Home, Store } from "lucide-react";
import { fromLocal, toLocal, type LatLng } from "@kiranaq/shared";
import { cx } from "./ui";

type Side = "left" | "right" | "top" | "bottom";
export interface PlanShop extends LatLng { id: string; name: string; note?: string; dim?: boolean; side?: Side }
export interface PlanDrop extends LatLng { id: string; label: string; side?: Side }
export interface PlanRoute { id: string; points: LatLng[]; second?: boolean }
export interface PlanRider extends LatLng { id: string; name: string }
interface Props { shops: PlanShop[]; drops?: PlanDrop[]; routes?: PlanRoute[]; riders?: PlanRider[]; animate?: boolean; className?: string; label: string; picked?: string | null; onPick?: (id: string) => void }
const useSize = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The lane drawn to scale from real positions. Riders follow streets, not straight lines, so routes turn at corners,
 * and the planner measures them the same way. It needs no map tiles, so it works without a connection.
 */
export function LanePlan({ shops, drops = [], routes = [], riders = [], animate, className, label, picked, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null), [{ w, h }, set] = useState({ w: 640, h: 440 }), pattern = useId();
  useSize(() => { const el = box.current!, ro = new ResizeObserver(() => set({ w: el.clientWidth, h: el.clientHeight })); set({ w: el.clientWidth, h: el.clientHeight }); ro.observe(el); return () => ro.disconnect(); }, []);
  const all = [...shops, ...drops, ...riders];
  if (!all.length) return <div ref={box} className={cx("rounded-card bg-sunken", className)} />;
  const o = { lat: all.reduce((t, p) => t + p.lat, 0) / all.length, lng: all.reduce((t, p) => t + p.lng, 0) / all.length };
  const pts = all.map((p) => toLocal(o, p)), x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const padX = w < 480 ? w * 0.29 : Math.min(92, w * 0.2), padY = 52, k = Math.min((w - 2 * padX) / Math.max(60, x1 - x0), (h - 2 * padY) / Math.max(60, y1 - y0));
  const at = (p: LatLng) => { const q = toLocal(o, p); return { x: w / 2 + (q.x - (x0 + x1) / 2) * k, y: h / 2 - (q.y - (y0 + y1) / 2) * k }; };
  const path = (r: PlanRoute) => {
    const off = r.second ? 5 : 0; let d = "";
    r.points.forEach((p, i) => { const a = at(p), x = a.x + off, y = a.y + off; if (!i) { d = `M${x} ${y}`; return; } d += i % 2 ? `H${x}V${y}` : `V${y}H${x}`; });
    return d;
  };
  const street = 100 * k, size = street < 26 ? street * 2 : street, marker = w < 420 ? 30 : 36;
  const place = (s: Side | undefined, x: number, gap: number): React.CSSProperties => { const k = s ?? (x > w * 0.62 ? "left" : "right"); return k === "left" ? { right: gap, top: 0, transform: "translateY(-50%)", textAlign: "right" } : k === "right" ? { left: gap, top: 0, transform: "translateY(-50%)" } : k === "top" ? { bottom: gap, left: 0, transform: "translateX(-50%)", textAlign: "center" } : { top: gap, left: 0, transform: "translateX(-50%)", textAlign: "center" }; };
  return (
    <div ref={box} role="img" aria-label={label} className={cx("relative overflow-hidden rounded-card bg-sunken", className)}>
      <svg width={w} height={h} className="absolute inset-0" aria-hidden>
        <defs><pattern id={pattern} width={size} height={size * 0.72} patternUnits="userSpaceOnUse" x={w / 2} y={h / 2}><rect x="3.5" y="3.5" width={Math.max(1, size - 7)} height={Math.max(1, size * 0.72 - 7)} rx="3" fill="var(--kq-bg)" stroke="var(--kq-line)" /></pattern></defs>
        <rect width={w} height={h} fill={`url(#${pattern})`} />
        {routes.map((r, i) => <g key={r.id} style={{ ["--delay" as string]: `${0.35 + i * 0.5}s` }}><path pathLength={1} d={path(r)} className={cx("kq-route-case", animate && "kq-draw")} strokeWidth={8} />{r.second ? <path d={path(r)} className={cx("kq-route", animate && "kq-pop")} strokeWidth={5} strokeDasharray="1 9" /> : <path pathLength={1} d={path(r)} className={cx("kq-route", animate && "kq-draw")} strokeWidth={5} />}</g>)}
      </svg>
      {drops.map((d) => { const p = at(d); return <div key={d.id} className="absolute" style={{ left: p.x, top: p.y }}><span className="absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-ink bg-bg"><Home className="size-3.5" aria-hidden /></span><span className="absolute" style={place(d.side, p.x, 20)}><span className="rounded bg-bg px-1.5 py-0.5 text-xs font-medium whitespace-nowrap">{d.label}</span></span></div>; })}
      {shops.map((s) => { const p = at(s), on = picked === s.id, Tag = onPick ? "button" : "div"; return (
        <Tag key={s.id} {...(onPick ? { type: "button" as const, onClick: () => onPick(s.id), "aria-pressed": on } : {})} className="absolute text-left" style={{ left: p.x, top: p.y, width: 0, height: 0 }}>
          <span className={cx("absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[7px]", s.dim ? "border border-line-strong bg-bg text-muted" : "bg-inverse text-on-inverse", on && "ring-3 ring-accent")} style={{ width: marker, height: marker }}><Store className="size-4" aria-hidden /></span>
          <span className="absolute" style={place(s.side, p.x, marker / 2 + 5)}><span className="block rounded bg-bg px-1.5 py-0.5 text-[0.8125rem] leading-tight font-semibold whitespace-nowrap">{s.name}{s.note && <span className="block text-xs font-normal text-muted">{s.note}</span>}</span></span>
        </Tag>); })}
      {riders.map((r, i) => { const p = at(r); return <div key={r.id} title={r.name} className="absolute transition-[left,top] duration-500" style={{ left: p.x + 26, top: p.y + 26 + riders.slice(0, i).filter((x) => Math.abs(at(x).x - p.x) < 60 && Math.abs(at(x).y - p.y) < 24).length * 26 }}><span className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-ink bg-accent py-1 pr-2 pl-1.5 text-xs font-semibold text-on-accent"><Bike className="size-3.5" aria-hidden />{r.name.split(" ")[0]}</span></div>; })}
    </div>
  );
}
export const offset = (o: LatLng, x: number, y: number) => fromLocal(o, { x, y });
