import { router } from "expo-router";
import { Navigation, Volume2, VolumeX } from "@/components/icons";
import { Linking, View } from "react-native";
import { tripMap } from "@/components/bits";
import { LaneMap } from "@/components/street-map";
import { toast } from "@/components/toast";
import { Button, Card, Empty, Note, Screen, T } from "@/components/ui";
import { useApp } from "@/lib/app";
import { haversineM } from "@kiranaq/shared";
import { metres, until } from "@/lib/format";
import { nextStop } from "@/lib/guide";
import { useRide } from "@/lib/ride";
/** The route, big enough to read at arm's length while standing still. Riding uses the voice. */
export default function RouteMap() {
  const { data } = useApp(), { at, voice, setVoice, repeat, blocked } = useRide(), t = data?.trips.find((x) => x.status === "started") ?? data?.trips.find((x) => x.status === "assigned"), s = t && nextStop(t);
  if (!t || !s) return <Screen title="Route" tabs>{data?.lane ? <><LaneMap height={380} label="Your lane" shops={data.lane.shops} /><Empty title="No trip right now">This is your lane. A route appears here when you get a trip.</Empty></> : <Empty title="No trip right now" />}</Screen>;
  return <Screen title="Route" sub={t.status === "started" ? "Stop before you touch the screen" : "Not started yet"} tabs><LaneMap height={400} label={`Your route. Next stop ${s.title}`} {...tripMap(t)} riders={at ? [{ id: "me", name: "You", lat: at.lat, lng: at.lng }] : []} />
    <Card style={{ marginTop: 14 }}><T size="small" muted>Next, stop {s.seq}</T><T size="h2">{s.title}</T><T muted>{s.address}</T><T weight="medium" style={{ marginTop: 4 }}>{at ? `${metres(haversineM(at, s))} away in a straight line. ` : ""}Expected {until(s.etaAt)}</T></Card>
    {blocked && t.status === "started" && <Note strong>Location is off, so the voice cannot tell how far the next stop is. Allow it in your phone&apos;s settings.</Note>}
    <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}><Button style={{ flex: 1 }} look="outline" icon={Volume2} onPress={repeat} disabled={t.status !== "started"}>Say it again</Button><Button style={{ flex: 1 }} look="outline" icon={voice ? VolumeX : Volume2} onPress={() => setVoice(!voice)}>{voice ? "Voice off" : "Voice on"}</Button></View>
    <View style={{ height: 10 }} /><Button look="outline" icon={Navigation} onPress={() => void Linking.openURL(`geo:${s.lat},${s.lng}?q=${s.lat},${s.lng}`).catch(() => toast("No maps app was found on this phone", true))}>Turn by turn in a maps app</Button><View style={{ height: 10 }} /><Button look="accent" onPress={() => router.push(`/trip/${t.id}`)}>Open the trip</Button></Screen>;
}
