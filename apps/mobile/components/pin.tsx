import { radius } from "@kiranaq/design-system";
import type { LatLng } from "@kiranaq/shared";
import { Camera, Map, Marker, type CameraRef } from "@maplibre/maplibre-react-native";
import { useRef } from "react";
import { View } from "react-native";
import { useTheme } from "@/lib/theme";
import { TILES } from "./street-map";
import { T } from "./ui";
/** Move the map under the pin. Known shops are marked, so it still helps where the streets are not saved. */
export function PinMap({ value, onChange, shops }: { value: LatLng; onChange: (p: LatLng) => void; shops: (LatLng & { id: string; name: string })[] }) {
  const { c } = useTheme(), cam = useRef<CameraRef>(null), start = useRef(value).current;
  return <View style={{ height: 260, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: c.line }}><Map style={{ flex: 1 }} mapStyle={TILES} touchPitch={false} touchRotate={false} logo={false} onRegionDidChange={(e) => { if (e.nativeEvent.userInteraction) onChange({ lat: e.nativeEvent.center[1], lng: e.nativeEvent.center[0] }); }}><Camera ref={cam} initialViewState={{ center: [start.lng, start.lat], zoom: 16.5 }} maxZoom={19} />{shops.map((s) => <Marker key={s.id} lngLat={[s.lng, s.lat]}><View style={{ backgroundColor: "#0B0B0B", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}><T size="tiny" weight="medium" color="#FFFFFF">{s.name}</T></View></Marker>)}</Map>
    <View pointerEvents="none" style={{ position: "absolute", left: "50%", top: "50%", marginLeft: -14, marginTop: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: c.accent, borderWidth: 4, borderColor: "#0B0B0B" }} /></View>;
}
