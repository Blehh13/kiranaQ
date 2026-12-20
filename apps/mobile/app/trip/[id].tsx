import { router, useLocalSearchParams } from "expo-router";
import { Bike, Camera, Check, Map, PackageCheck, Volume2, VolumeX } from "@/components/icons";
import { View } from "react-native";
import { Stops, Where } from "@/components/bits";
import { LaneMap } from "@/components/street-map";
import { tripMap } from "@/components/bits";
import { Badge, Button, Card, confirm, Empty, IconButton, List, Note, Row, Screen, Section, Status, T } from "@/components/ui";
import { toast } from "@/components/toast";
import { useApi, useApp, useDo } from "@/lib/app";
import type { Outcome } from "@/lib/core";
import { plural, qty, until } from "@/lib/format";
import { nextStop } from "@/lib/guide";
import { useRide } from "@/lib/ride";
import { useTheme } from "@/lib/theme";
import type { Stop, Trip } from "@/lib/types";
export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), { data, online } = useApp(), here = data?.trips.find((t) => t.id === id), old = useApi("riders.trips", { query: { history: "true" } }, { enabled: online && !here }), past = old.data?.find((t) => t.id === id), t = here ?? (past ? { ...past, source: "cloud" as const } : null);
  return t ? <Body t={t} /> : <Screen title="Trip" back><Empty title={old.isFetching ? "Looking for this trip" : "This trip is not here any more"}>{old.isFetching ? undefined : "The lane may have planned it again. Your next trip is on the first screen."}</Empty></Screen>;
}
const said = (done: string) => (r: Outcome) => toast(r.status === "refused" ? r.message : r.status === "saved" ? `${done}. Saved on this phone.` : done, r.status === "refused");
function Body({ t }: { t: Trip }) {
  const { c } = useTheme(), { core } = useApp(), { voice, setVoice, repeat, blocked } = useRide(), s = nextStop(t), start = useDo(() => core.startTrip(t), { then: said("Trip started") }), pick = useDo((x: Stop) => core.pickUp(t, x), { then: said("Collected") }), riding = t.status === "started";
  const foot = t.status === "assigned" ? <Button look="accent" icon={Bike} busy={start.isPending} onPress={() => start.mutate()}>Start the trip</Button> : riding && s ? (s.kind === "pickup" ? <Button look="accent" icon={PackageCheck} busy={pick.isPending} onPress={() => { const open = s.lines.filter((l) => !l.packed).length; void (open ? confirm("Is everything in your bag?", `${plural(open, "item")} ${open === 1 ? "was" : "were"} not ticked off by the shop yet. Check them before you leave.`, "I have everything") : Promise.resolve(true)).then((y) => { if (y) pick.mutate(s); }); }}>I have everything from here</Button> : <Button look="accent" icon={Camera} onPress={() => router.push(`/deliver/${s.id}`)}>Hand over at the door</Button>) : undefined;
  return <Screen title={t.orderCodes.join(", ")} back foot={foot} right={riding ? <IconButton icon={voice ? Volume2 : VolumeX} label={voice ? "Turn the voice off" : "Turn the voice on"} onPress={() => setVoice(!voice)} /> : undefined}>
    <View style={{ flexDirection: "row", gap: 6, marginBottom: 14, flexWrap: "wrap" }}><Status s={t.status} /><Where source={t.source} /></View>
    {t.status === "assigned" && <Note>Until you start, the lane may still improve this trip. After that it stays as it is.</Note>}{t.status === "superseded" && <Note strong>The lane planned this again, so this trip no longer counts.</Note>}
    {riding && s && <Card style={{ backgroundColor: c.accentSoft }}><T size="small" muted>Stop {s.seq} of {t.stops.length}, {until(s.etaAt)}</T><T size="title" live>{s.title}</T><T>{s.address}</T><View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}><Button small look="outline" icon={Volume2} onPress={repeat} style={{ flex: 1 }}>Say it again</Button><Button small look="outline" icon={Map} onPress={() => router.push("/rider/map")} style={{ flex: 1 }}>Route</Button></View></Card>}
    {riding && blocked && <Note strong>Location is off, so the voice cannot tell when you are close, and the proof will have no position.</Note>}
    {riding && s && <Section title={s.kind === "pickup" ? "Put in your bag" : "Give to the customer"}><List>{s.lines.map((l, i) => <Row key={i} first={!i} title={l.name} sub={s.kind === "pickup" ? `For ${l.orderCode}` : undefined} right={<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{s.kind === "pickup" && l.packed && <Badge tone="outline" icon={Check}>Packed</Badge>}<T size="h3">{qty(l.qtyMilli, l.unit)}</T></View>} />)}</List></Section>}
    {!riding && t.status === "assigned" && <><LaneMap label="Your route" {...tripMap(t)} /><View style={{ height: 8 }} /></>}<Section title="All stops"><Stops trip={t} items={t.status === "assigned"} /></Section></Screen>;
}
