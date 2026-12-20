"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import type { LatLng } from "@kiranaq/shared";
import { LocateFixed } from "lucide-react";
import { toast } from "sonner";
import { locate } from "@/lib/device";
import { LanePlan, type PlanDrop, type PlanRider, type PlanRoute, type PlanShop } from "./lane-plan";
import { Button, cx, Segmented } from "./ui";

const loadMap = () => import("maplibre-gl").then((m) => { m.setWorkerUrl("/maplibre-gl-worker.mjs"); return m; });
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const el = (cls: string, text: string) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; };

/** OpenStreetMap streets. Routes are drawn as the street-grid estimate the planner uses, not as turn-by-turn roads. */
function Streets({ shops, drops, routes, riders, className, onFail }: { shops: PlanShop[]; drops: PlanDrop[]; routes: PlanRoute[]; riders: PlanRider[]; className?: string; onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<MlMap | null>(null), marks = useRef<Marker[]>([]), lib = useRef<typeof import("maplibre-gl") | null>(null), [ready, setReady] = useState(false), [, redraw] = useState(0);
  useEffect(() => {
    let dead = false; const slow = setTimeout(() => { if (!dead && !map.current?.isStyleLoaded()) onFail(); }, 12_000);
    void loadMap().then((m) => {
      if (dead || !box.current) return;
      lib.current = m; const pts = [...shops, ...drops, ...riders], b = new m.LngLatBounds(); pts.forEach((p) => b.extend([p.lng, p.lat]));
      try { map.current = new m.Map({ container: box.current, style: STYLE, bounds: b, fitBoundsOptions: { padding: 70, maxZoom: 17 }, attributionControl: { compact: false } }); } catch { onFail(); return; } // no WebGL
      map.current.on("load", () => { if (!dead) setReady(true); }); map.current.on("move", () => redraw((n) => n + 1));
    }, onFail);
    return () => { dead = true; clearTimeout(slow); map.current?.remove(); map.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  }, []); // the map is created once; markers below follow the data
  useEffect(() => {
    const m = lib.current, mp = map.current; if (!ready || !m || !mp) return;
    marks.current.forEach((x) => x.remove());
    const add = (p: LatLng, e: HTMLElement) => marks.current.push(new m.Marker({ element: e }).setLngLat([p.lng, p.lat]).addTo(mp));
    shops.forEach((s) => add(s, el("z-1 rounded-[6px] bg-inverse px-2 py-1 text-xs font-semibold text-on-inverse", s.name))); drops.forEach((d) => add(d, el("z-1 rounded-full border-2 border-ink bg-bg px-2 py-0.5 text-xs font-medium", d.label))); riders.forEach((r) => add(r, el("z-1 rounded-full border border-ink bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent", r.name.split(" ")[0]!)));
  }, [ready, shops, drops, riders]);
  const mp = map.current, path = (r: PlanRoute) => { let d = "", q: LatLng | null = null; r.points.forEach((p, i) => { const b = mp!.project([p.lng, p.lat]); if (!q) d = `M${b.x} ${b.y}`; else { const c = i % 2 ? mp!.project([p.lng, q.lat]) : mp!.project([q.lng, p.lat]); d += `L${c.x} ${c.y}L${b.x} ${b.y}`; } q = p; }); return d; };
  return <div className={cx("relative overflow-hidden rounded-card border border-line", className)}><div ref={box} className="size-full" />{ready && mp && <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>{routes.map((r) => <g key={r.id}><path d={path(r)} className="kq-route-case" strokeWidth={8} /><path d={path(r)} className="kq-route" strokeWidth={5} strokeDasharray={r.second ? "1 9" : undefined} /></g>)}</svg>}</div>;
}

/** The lane as a schematic, or on real streets when there is a connection. */
export function LaneMap({ shops, drops = [], routes = [], riders = [], className, label }: { shops: PlanShop[]; drops?: PlanDrop[]; routes?: PlanRoute[]; riders?: PlanRider[]; className?: string; label: string }) {
  const [view, set] = useState<"plan" | "map">("plan");
  return <div className="relative">{view === "plan" ? <LanePlan label={label} className={className} shops={shops} drops={drops} routes={routes} riders={riders} /> : <Streets className={className} shops={shops} drops={drops} routes={routes} riders={riders} onFail={() => { toast("The street map could not load, so here is the lane plan."); set("plan"); }} />}<div className="absolute top-2 right-2 bg-bg rounded-control"><Segmented label="Map style" value={view} onChange={set} options={[{ id: "plan", label: "Plan" }, { id: "map", label: "Streets" }]} /></div></div>;
}

/** Pick a point: the device's location, a tap on the map, or typed coordinates. */
export function PlaceField({ value, onChange, label }: { value: LatLng | null; onChange: (p: LatLng) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<MlMap | null>(null), mark = useRef<Marker | null>(null), cb = useRef(onChange), [busy, setBusy] = useState(false), [bad, setBad] = useState(false);
  useEffect(() => { cb.current = onChange; });
  useEffect(() => {
    let dead = false;
    void loadMap().then((m) => {
      if (dead || !box.current) return;
      const at: [number, number] = value ? [value.lng, value.lat] : [77.5703, 13.0031];
      try { map.current = new m.Map({ container: box.current, style: STYLE, center: at, zoom: value ? 16 : 13, attributionControl: { compact: false } }); } catch { setBad(true); return; }
      mark.current = new m.Marker({ element: el("size-5 rounded-full border-[3px] border-ink bg-accent", "") });
      if (value) mark.current.setLngLat(at).addTo(map.current);
      map.current.on("click", (e) => { mark.current!.setLngLat(e.lngLat).addTo(map.current!); cb.current({ lat: round(e.lngLat.lat), lng: round(e.lngLat.lng) }); });
    }, () => setBad(true));
    return () => { dead = true; map.current?.remove(); map.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  }, []); // created once; later changes move the marker
  useEffect(() => { if (value && map.current && mark.current) { mark.current.setLngLat([value.lng, value.lat]).addTo(map.current); if (!map.current.getBounds().contains([value.lng, value.lat])) map.current.jumpTo({ center: [value.lng, value.lat], zoom: 16 }); } }, [value]);
  const here = async () => { setBusy(true); const p = await locate(); setBusy(false); if (p) onChange({ lat: round(p.coords.latitude), lng: round(p.coords.longitude) }); else toast.error("Your location is blocked or unavailable. Tap the map or type it."); };
  const part = (k: "lat" | "lng") => <input aria-label={k === "lat" ? "Latitude" : "Longitude"} inputMode="decimal" placeholder={k === "lat" ? "Latitude" : "Longitude"} key={`${k}${value?.[k] ?? ""}`} defaultValue={value?.[k] ?? ""} onBlur={(e) => { const v = Number(e.target.value); if (e.target.value && Number.isFinite(v)) onChange({ lat: value?.lat ?? 0, lng: value?.lng ?? 0, [k]: round(v) }); }} className="num h-11 w-full rounded-control border border-line-strong/60 bg-card px-3 text-sm" />;
  return <fieldset><legend className="mb-1.5 text-sm font-medium">{label}</legend>{!bad && <div className="relative h-56 overflow-hidden rounded-control border border-line"><div ref={box} className="size-full" /></div>}<div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[auto_1fr_1fr]"><Button variant="outline" icon={LocateFixed} busy={busy} onClick={() => void here()} className="col-span-2 sm:col-span-1">Use my location</Button>{part("lat")}{part("lng")}</div><p className="mt-1.5 text-sm text-muted">{value ? "Tap the map to move the pin." : "Tap the map, or use your location."}</p></fieldset>;
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;
