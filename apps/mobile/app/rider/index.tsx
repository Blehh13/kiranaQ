import { router } from "expo-router";
import { Bike, Volume2 } from "@/components/icons";
import { View } from "react-native";
import { Where } from "@/components/bits";
import { Badge, Button, Card, Empty, Metric, Metrics, Note, Screen, Section, Status, Switch, T } from "@/components/ui";
import { useApi, useApp, useDo } from "@/lib/app";
import { nextStop } from "@/lib/guide";
import { pct, plural, until } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { Trip } from "@/lib/types";
export default function RiderHome() {
  const { core, data, me, laneId, online } = useApp(), mine = data?.lane?.riders.find((r) => r.id === me?.riderId), trips = data?.trips ?? [], now = trips.filter((t) => t.status === "started"), next = trips.filter((t) => t.status === "assigned"), duty = useDo((v: boolean) => core.setAvailable(v), { done: (r) => (r.status === "refused" ? r.message : null) }), stats = useApi("riders.stats", { query: {} }, { enabled: online }).data, lane = me?.lanes.find((l) => l.id === laneId);
  return <Screen title={`Hello, ${me!.user.name.split(" ")[0]}`} sub={lane?.name} tabs right={lane?.isDemo ? <Badge tone="outline">Demo</Badge> : undefined}>
    <Card><Switch label={mine?.available ? "You are on duty" : "You are off duty"} sub={mine?.available ? "The lane can send you trips." : "Turn this on when you are ready to ride."} value={mine?.available ?? false} disabled={duty.isPending || !mine} onChange={(v) => duty.mutate(v)} /></Card>
    {now.length > 0 && <Section title="Now">{now.map((t) => <TripCard key={t.id} t={t} now />)}</Section>}
    <Section title={now.length ? "After this" : "Your next trip"}>{next.length ? <View style={{ gap: 12 }}>{next.map((t) => <TripCard key={t.id} t={t} />)}</View> : <Empty title={mine?.available ? "Nothing for you yet" : "You are off duty"}>{mine?.available ? "A trip appears here as soon as the lane needs you. Your phone will tell you." : undefined}</Empty>}</Section>
    {stats && <Section title="Your record"><Metrics><Metric label="Deliveries" value={stats.deliveries} note={plural(stats.trips, "trip")} /><Metric label="On time" value={pct(stats.onTimePct)} /></Metrics></Section>}
    <Note icon={Volume2}>Directions are spoken, so you can ride with the phone in your pocket. Stop before you touch the screen.</Note></Screen>;
}
function TripCard({ t, now }: { t: Trip; now?: boolean }) {
  const { c } = useTheme(), s = nextStop(t), shops = t.stops.filter((x) => x.kind === "pickup"), last = t.stops.at(-1);
  return <Card style={now ? { backgroundColor: c.accentSoft } : undefined}><View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}><View style={{ flex: 1 }}><T size="h3">{plural(t.orderCodes.length, "order")}, {plural(shops.length, "shop")}</T><T size="small" muted>{shops.map((x) => x.title).join(", ")}</T></View><Status s={t.status} /></View>{s && <T style={{ marginTop: 10 }}>{now ? `Next: ${s.title}, ${until(s.etaAt)}` : `First stop ${s.title}. Finished ${last ? until(last.etaAt) : "soon"}.`}</T>}<View style={{ marginTop: 6 }}><Where source={t.source} /></View><View style={{ height: 12 }} /><Button look="accent" icon={Bike} onPress={() => router.push(`/trip/${t.id}`)}>{now ? "Continue" : "See the trip"}</Button></Card>;
}
