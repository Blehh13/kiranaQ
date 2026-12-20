import { radius } from "@kiranaq/design-system";
import { toLocal, type LatLng } from "@kiranaq/shared";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Defs, G, Path, Pattern, Rect, Text as SvgText } from "react-native-svg";
import { fonts, useTheme } from "@/lib/theme";

export interface Mark extends LatLng { id: string; name: string; done?: boolean; n?: number }
export interface Route { id: string; points: LatLng[]; second?: boolean }
export interface MapProps { shops: Mark[]; drops?: Mark[]; riders?: Mark[]; routes?: Route[]; height?: number; label: string }
/** The lane drawn to scale from real positions. Routes turn at corners, as the planner measures them. It needs no map tiles and no internet. */
export function LanePlan({ shops, drops = [], riders = [], routes = [], height = 260, label }: MapProps) {
  const { c } = useTheme(), [w, setW] = useState(0), h = height, all = [...shops, ...drops, ...riders].filter((p) => p.lat || p.lng);
  const o = { lat: all.reduce((t, p) => t + p.lat, 0) / (all.length || 1), lng: all.reduce((t, p) => t + p.lng, 0) / (all.length || 1) }, pts = all.map((p) => toLocal(o, p)), lo = (f: (p: { x: number; y: number }) => number) => Math.min(...pts.map(f)), hi = (f: (p: { x: number; y: number }) => number) => Math.max(...pts.map(f));
  const x0 = lo((p) => p.x), x1 = hi((p) => p.x), y0 = lo((p) => p.y), y1 = hi((p) => p.y), k = Math.min((w - 2 * Math.min(96, w * 0.27)) / Math.max(60, x1 - x0), (h - 84) / Math.max(60, y1 - y0)), at = (p: LatLng) => { const q = toLocal(o, p); return { x: w / 2 + (q.x - (x0 + x1) / 2) * k, y: h / 2 - (q.y - (y0 + y1) / 2) * k }; };
  const path = (r: Route) => { let d = ""; const off = r.second ? 5 : 0; r.points.filter((p) => p.lat || p.lng).forEach((p, i) => { const a = at(p), x = a.x + off, y = a.y + off; d += !i ? `M${x} ${y}` : i % 2 ? `H${x}V${y}` : `V${y}H${x}`; }); return d; };
  const cell = Math.max(22, Math.min(64, 60 * k)), name = (p: Mark) => (p.name.length > 20 ? `${p.name.slice(0, 19)}…` : p.name), style = { fontSize: 12, fontFamily: fonts.medium, textAnchor: "middle" as const };
  const text = (p: Mark, y: number, x: number) => <><SvgText x={x} y={y} stroke={c.bg} strokeWidth={4} strokeLinejoin="round" {...style}>{name(p)}</SvgText><SvgText x={x} y={y} fill={c.ink} {...style}>{name(p)}</SvgText></>;
  return <View accessible accessibilityRole="image" accessibilityLabel={label} onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: h, borderRadius: radius.card, overflow: "hidden", backgroundColor: c.sunken, borderWidth: 1, borderColor: c.line }}>{w > 0 && all.length > 0 && <Svg width={w} height={h}>
    <Defs><Pattern id="blocks" width={cell} height={cell * 0.72} patternUnits="userSpaceOnUse" x={w / 2} y={h / 2}><Rect x={3} y={3} width={cell - 6} height={cell * 0.72 - 6} rx={3} fill={c.bg} stroke={c.line} /></Pattern></Defs><Rect width={w} height={h} fill="url(#blocks)" />
    {routes.map((r) => <G key={r.id}><Path d={path(r)} fill="none" stroke={c.ink} strokeWidth={8} strokeLinejoin="round" strokeLinecap="round" /><Path d={path(r)} fill="none" stroke={c.accent} strokeWidth={4.5} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={r.second ? "1 9" : undefined} /></G>)}
    {shops.filter((p) => p.lat || p.lng).map((p) => { const a = at(p); return <G key={p.id} opacity={p.done ? 0.5 : 1}><Rect x={a.x - 13} y={a.y - 13} width={26} height={26} rx={7} fill={c.inverse} stroke={c.bg} strokeWidth={2} />{p.n ? <SvgText x={a.x} y={a.y + 4.5} fill={c.onInverse} fontSize={13} fontFamily={fonts.semi} textAnchor="middle">{p.n}</SvgText> : <Path d={`M${a.x - 5} ${a.y - 1}h10M${a.x - 4} ${a.y - 5}h8l1.5 4h-11zM${a.x - 4} ${a.y - 1}v6h8v-6`} fill="none" stroke={c.onInverse} strokeWidth={1.4} />}{text(p, a.y + 29, a.x)}</G>; })}
    {drops.map((p) => { const a = at(p); return <G key={p.id} opacity={p.done ? 0.5 : 1}><Circle cx={a.x} cy={a.y} r={13} fill={c.bg} stroke={c.ink} strokeWidth={2.5} />{p.n && <SvgText x={a.x} y={a.y + 4.5} fill={c.ink} fontSize={13} fontFamily={fonts.semi} textAnchor="middle">{p.n}</SvgText>}{text(p, a.y - 20, a.x)}</G>; })}
    {riders.map((p, i) => { const b = at(p), on = [...shops, ...drops].some((s) => { const q = at(s); return Math.hypot(q.x - b.x, q.y - b.y) < 24; }), a = on ? { x: b.x + 20 + 14 * i, y: b.y - 20 } : b; return <G key={p.id}><Circle cx={a.x} cy={a.y} r={9} fill={c.accent} stroke={c.ink} strokeWidth={2.5} />{text(p, on ? a.y - 14 - 15 * i : a.y + 24, a.x)}</G>; })}
  </Svg>}</View>;
}
