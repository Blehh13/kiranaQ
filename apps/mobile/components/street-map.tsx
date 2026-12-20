import { radius } from "@kiranaq/design-system";
import { haversineM } from "@kiranaq/shared";
import { Camera, GeoJSONSource, Layer, Map, Marker, OfflineManager } from "@maplibre/maplibre-react-native";
import { useState } from "react";
import { View } from "react-native";
import { fonts, useTheme } from "@/lib/theme";
import { LanePlan, type MapProps, type Mark } from "./lane-plan";
import { Segmented, T } from "./ui";

export const TILES = "https://tiles.openfreemap.org/styles/positron";
const bounds = (p: { lat: number; lng: number }[], pad = 0): [number, number, number, number] => [Math.min(...p.map((x) => x.lng)) - pad, Math.min(...p.map((x) => x.lat)) - pad, Math.max(...p.map((x) => x.lng)) + pad, Math.max(...p.map((x) => x.lat)) + pad];
/** OpenStreetMap streets. Tiles come from the phone when the lane was saved for offline use. The line is the planner's estimate, not turn-by-turn roads. */
function Streets({ shops, drops = [], riders = [], routes = [], height = 260, label, onFail }: MapProps & { onFail: () => void }) {
  const { c } = useTheme(), all = [...shops, ...drops, ...riders].filter((p) => p.lat || p.lng); if (!all.length) return null;
  const dot = (p: Mark, kind: "shop" | "drop" | "rider") => <Marker key={p.id} lngLat={[p.lng, p.lat]}><View style={{ alignItems: "center", opacity: p.done ? 0.55 : 1 }}><View style={{ width: 28, height: 28, borderRadius: kind === "shop" ? 7 : 14, alignItems: "center", justifyContent: "center", backgroundColor: kind === "shop" ? "#0B0B0B" : kind === "rider" ? c.accent : "#FFFFFF", borderWidth: 2.5, borderColor: kind === "shop" ? "#FFFFFF" : "#0B0B0B" }}><T size="tiny" weight="semi" color={kind === "shop" ? "#FFFFFF" : "#0B0B0B"}>{p.n ?? ""}</T></View><T size="tiny" weight="medium" color="#0B0B0B" style={{ backgroundColor: "rgba(255,255,255,0.85)", paddingHorizontal: 4, borderRadius: 4, fontFamily: fonts.medium }}>{p.name}</T></View></Marker>;
  return <View accessibilityLabel={label} style={{ height, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: c.line }}><Map style={{ flex: 1 }} mapStyle={TILES} onDidFailLoadingMap={onFail} touchPitch={false} attribution logo={false}>
    <Camera initialViewState={{ bounds: bounds(all, 0.0004), padding: { top: 48, right: 48, bottom: 48, left: 48 } }} maxZoom={18} />
    {routes.map((r) => <GeoJSONSource key={r.id} id={r.id} data={{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: corners(r.points) } }}><Layer id={`${r.id}-case`} type="line" paint={{ "line-color": "#0B0B0B", "line-width": 8 }} layout={{ "line-join": "round", "line-cap": "round" }} /><Layer id={`${r.id}-line`} type="line" paint={{ "line-color": "#F5C400", "line-width": 4.5, ...(r.second ? { "line-dasharray": [0.2, 2] } : {}) }} layout={{ "line-join": "round", "line-cap": "round" }} /></GeoJSONSource>)}
    {shops.map((p) => dot(p, "shop"))}{drops.map((p) => dot(p, "drop"))}{riders.map((p) => dot(p, "rider"))}</Map></View>;
}
function corners(p: { lat: number; lng: number }[]): [number, number][] { const out: [number, number][] = []; p.filter((x) => x.lat || x.lng).forEach((x, i, a) => { if (i) { const b = a[i - 1]!; out.push(i % 2 ? [x.lng, b.lat] : [b.lng, x.lat]); } out.push([x.lng, x.lat]); }); return out; }
export function LaneMap(p: MapProps) {
  const [view, setView] = useState<"plan" | "streets">("plan"), [failed, setFailed] = useState(false);
  return <View style={{ gap: 10 }}><Segmented label="Map style" value={view} onChange={(v) => { setFailed(false); setView(v); }} options={[{ id: "plan", label: "Lane plan" }, { id: "streets", label: "Streets" }]} />{view === "streets" && !failed ? <Streets {...p} onFail={() => setFailed(true)} /> : <LanePlan {...p} />}{failed && <T size="small" muted>The street map is not saved on this phone and there is no internet. The lane plan works without either.</T>}</View>;
}
/** Saves the streets around a lane, about a kilometre each way, so riders see them without internet. */
export async function saveStreets(laneId: string, points: { lat: number; lng: number }[], onProgress: (pct: number) => void): Promise<void> {
  const packs = await OfflineManager.getPacks(); for (const p of packs) if ((p.metadata as { lane?: string } | null)?.lane === laneId) await OfflineManager.deletePack(p.id);
  const pad = Math.max(0.006, Math.min(0.02, haversineM(points[0]!, points.at(-1)!) / 111_000));
  await new Promise<void>((ok, no) => { void OfflineManager.createPack({ mapStyle: TILES, bounds: bounds(points, pad), minZoom: 13, maxZoom: 17, metadata: { lane: laneId } }, (_, s) => { onProgress(Math.round(s.percentage)); if (s.state === "complete") ok(); }, (_, e) => no(new Error(e.message))).catch(no); });
}
export const streetsSaved = async (laneId: string) => (await OfflineManager.getPacks()).some((p) => (p.metadata as { lane?: string } | null)?.lane === laneId);
