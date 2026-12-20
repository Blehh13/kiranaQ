import { router } from "expo-router";
import { ShieldCheck } from "@/components/icons";
import { Empty, List, Load, Metric, Metrics, Row, Screen, Section, Status } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
import { dayTime, mins, pct, plural } from "@/lib/format";
export default function History() {
  const { data } = useApp(), old = useApi("riders.trips", { query: { history: "true" } }), stats = useApi("riders.stats", { query: {} }).data, proofs = useApi("proofs.list", { query: { limit: 20 } }), here = (data?.trips ?? []).filter((t) => t.status === "completed"), all = [...here, ...(old.data ?? []).filter((t) => !here.some((h) => h.id === t.id))];
  return <Screen title="History" tabs>{stats && <Metrics><Metric label="Deliveries" value={stats.deliveries} note={plural(stats.trips, "trip")} /><Metric label="On time" value={pct(stats.onTimePct)} /><Metric label="Usual time to the door" value={mins(stats.avgMin)} /><Metric label="Proofs verified" value={stats.proofsVerified} /></Metrics>}
    <Section title="Trips">{all.length ? <List>{all.map((t, i) => <Row key={t.id} first={!i} title={t.orderCodes.join(", ")} sub={`${t.stops.filter((s) => s.kind === "pickup").map((s) => s.title).join(", ")}. ${dayTime(t.completedAt ?? t.createdAt)}`} onPress={() => router.push(`/trip/${t.id}`)} />)}</List> : <Load q={old}>{() => <Empty title="No finished trips yet" />}</Load>}</Section>
    <Section title="Delivery proofs"><Load q={proofs}>{(d) => (d.items.length ? <List>{d.items.map((p, i) => <Row key={p.id} first={!i} icon={ShieldCheck} title={p.orderCode} sub={`${dayTime(p.capturedAt)}${p.simulated ? ". Simulated" : ""}`} right={<Status s={p.status} />} onPress={() => router.push(`/proof/${p.id}`)} />)}</List> : <Empty title="No proofs yet">One is signed on your phone at every door.</Empty>)}</Load></Section></Screen>;
}
