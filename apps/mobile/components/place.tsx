import { fromLocal, type LatLng } from "@kiranaq/shared";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LocateFixed } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { useApp, useDo } from "@/lib/app";
import { whereAmI } from "@/lib/capture";
import { PinMap } from "./pin";
import { Button, Field, IconButton } from "./ui";
/** A position, from the phone or placed by hand. Used for a shop, a customer's door, or an order taken over the phone. */
export function PlaceField({ label, value, onChange, hint }: { label: string; value: LatLng | null; onChange: (p: LatLng) => void; hint?: string }) {
  const { data } = useApp(), shops = data?.lane?.shops ?? [], [seen, setSeen] = useState(0), home = shops.find((s) => s.isHub) ?? shops[0] ?? null;
  const find = useDo(async () => { const p = await whereAmI(); if (!p) throw new Error("This phone could not find its position. Place the pin by hand."); return p; }, { then: (p) => { onChange({ lat: p.latitude, lng: p.longitude }); setSeen((n) => n + 1); } }), nudge = (x: number, y: number) => { if (value) { onChange(fromLocal(value, { x, y })); setSeen((n) => n + 1); } };
  return <Field label={label} hint={value ? (hint ?? "Move the map under the pin, or use the arrows. Each tap is 20 metres.") : hint}>{value && <View style={{ marginBottom: 10, gap: 6 }}><PinMap key={seen} value={value} onChange={onChange} shops={shops} /><View style={{ flexDirection: "row", justifyContent: "center", gap: 12 }}><IconButton icon={ArrowLeft} label="Move pin west" onPress={() => nudge(-20, 0)} /><IconButton icon={ArrowUp} label="Move pin north" onPress={() => nudge(0, 20)} /><IconButton icon={ArrowDown} label="Move pin south" onPress={() => nudge(0, -20)} /><IconButton icon={ArrowRight} label="Move pin east" onPress={() => nudge(20, 0)} /></View></View>}
    <View style={{ flexDirection: "row", gap: 8 }}><Button look="outline" small icon={LocateFixed} busy={find.isPending} onPress={() => find.mutate()} style={{ flex: 1 }}>Use where I am</Button>{!value && home && <Button look="outline" small onPress={() => onChange({ lat: home.lat, lng: home.lng })} style={{ flex: 1 }}>Place by hand</Button>}</View></Field>;
}
