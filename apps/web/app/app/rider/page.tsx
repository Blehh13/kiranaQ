"use client";
import { useEffect, useRef, useState } from "react";
import { Bike, Navigation, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { DeliverDialog } from "@/components/deliver";
import { NeedLane } from "@/components/shell";
import { say } from "@/components/speech";
import { LaneMap } from "@/components/street-map";
import { StopList, TripHead } from "@/components/trip-card";
import { Button, Card, Empty, Load, Metric, Metrics, Note, PageHead, Switch, Table, Tabs } from "@/components/ui";
import { api, useAct, useApi, useSession } from "@/lib/client";
import { dayTime, mins, pct, plural, qty, time, until } from "@/lib/format";
import { tripRoute } from "@/lib/routes";
import type { Stop, Trip } from "@/lib/types";
const words = (s: Stop) => `${s.kind === "pickup" ? "Collect at" : "Deliver to"} ${s.title}, ${s.address}. ${s.kind === "pickup" ? s.lines.map((l) => `${qty(l.qtyMilli, l.unit)} of ${l.name}`).join(", ") : ""}`;

function Active({ t, demo }: { t: Trip; demo: boolean }) {
  const [deliver, setDeliver] = useState<Stop | null>(null), start = useAct("delivery.start", { then: (x) => { const s = x.stops.find((y) => !y.doneAt); if (s) say(words(s)); } }), pick = useAct("delivery.pickup", { then: (x) => { const s = x.stops.find((y) => !y.doneAt); if (s) say(words(s)); } }), next = t.stops.find((s) => !s.doneAt), last = useRef(0);
  const riding = t.status === "started";
  useEffect(() => { // Location is shared only while a real trip is under way, at most every 15 seconds.
    if (!riding || demo || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition((p) => { if (Date.now() - last.current < 15_000) return; last.current = Date.now(); void api("riders.location", { body: { lat: p.coords.latitude, lng: p.coords.longitude } }).catch(() => undefined); }, undefined, { enableHighAccuracy: true, maximumAge: 10_000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [riding, demo]);
  if (!next) return null;
  const n = t.stops.indexOf(next) + 1, ready = next.lines.every((l) => l.packed);
  return <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
    <Card className="overflow-hidden"><div className="bg-accent px-5 py-5 text-on-accent"><p className="text-sm font-medium">Stop {n} of {t.stops.length}, {until(next.etaAt)}</p><p className="mt-1 text-3xl font-semibold tracking-tight">{next.title}</p><p className="mt-1">{next.address}</p></div>
      {next.lines.length > 0 && <ul className="divide-y divide-line">{next.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 px-5 py-3"><span className="font-medium">{qty(l.qtyMilli, l.unit)} {l.name}</span><span className="text-sm text-muted">{l.orderCode}{next.kind === "pickup" && (l.packed ? ", packed" : ", not packed yet")}</span></li>)}</ul>}
      <div className="grid gap-2 border-t border-line p-4">{!riding ? <Button size="lg" variant="accent" busy={start.isPending} onClick={() => start.mutate({ assignmentId: t.id })}>Start the trip</Button> : next.kind === "pickup" ? <Button size="lg" variant="accent" busy={pick.isPending} onClick={() => pick.mutate({ stopId: next.id })}>I have everything{!ready && " (not marked packed)"}</Button> : <Button size="lg" variant="accent" onClick={() => setDeliver(next)}>Deliver and sign</Button>}<div className="grid grid-cols-2 gap-2"><a href={`https://www.openstreetmap.org/directions?route=%3B${next.lat}%2C${next.lng}`} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-line-strong/60 font-medium hover:border-ink"><Navigation className="size-4" aria-hidden />Directions</a><Button variant="outline" icon={Volume2} onClick={() => { if (!say(words(next))) toast.error("This browser cannot read aloud."); }}>Read aloud</Button></div></div></Card>
    <Card className="p-5"><TripHead trip={t} /><StopList trip={t} /></Card>
    <div className="lg:col-span-2"><LaneMap className="h-80" label="Your trip" shops={t.stops.filter((s) => s.kind === "pickup").map((s) => ({ id: s.id, name: s.title, lat: s.lat, lng: s.lng, dim: !!s.doneAt }))} drops={t.stops.filter((s) => s.kind === "drop").map((s) => ({ id: s.id, label: s.title, lat: s.lat, lng: s.lng }))} routes={[tripRoute(t, 0)]} /></div>
    <DeliverDialog trip={t} stop={deliver} demo={demo} onClose={() => setDeliver(null)} />
  </div>;
}
function Body() {
  const { lane, me } = useSession(), [tab, setTab] = useState("now"), trips = useApi("riders.trips", {}, { every: 20_000 }), past = useApi("riders.trips", { query: { history: "true" } }, { enabled: tab === "past" }), full = useApi("lanes.get", { id: lane!.id }), stats = useApi("riders.stats", { query: { days: 30 } }), duty = useAct("riders.availability"), on = !!full.data?.riders.find((r) => r.id === me.riderId)?.available;
  return <><PageHead title="My trips" sub="Stop before you tap. Every instruction can be read aloud."><label className="flex items-center gap-3 rounded-control border border-line px-4 py-2"><span className="text-sm font-medium">{on ? "On duty" : "Off duty"}</span><Switch label="On duty" checked={on} disabled={duty.isPending || !full.data} onCheckedChange={(available) => duty.mutate({ body: { laneId: lane!.id, available } })} /></label></PageHead>
    <Tabs value={tab} onChange={setTab} tabs={[{ id: "now", label: "Now" }, { id: "past", label: "History" }]} />
    {tab === "now" ? <div className="mt-5 space-y-8"><Load q={trips} rows={5}>{(ts) => !ts.length ? <Card><Empty title={on ? "Waiting for the next trip" : "You are off duty"}>{on ? "Stay near the lane. The next trip appears here, and you will get a notification." : "Go on duty when you are ready to ride."}</Empty></Card> : <>{ts.map((t) => <Active key={t.id} t={t} demo={me.lanes.find((l) => l.id === t.laneId)?.isDemo ?? false} />)}</>}</Load>{trips.data?.length ? <Note icon={Bike}>The web page needs a connection to confirm a stop. The Android app keeps working without one and sends your updates later.</Note> : null}</div>
      : <div className="mt-5 space-y-6"><Load q={stats} rows={2}>{(s) => <Metrics><Metric label="Trips, 30 days" value={s.trips} /><Metric label="Deliveries" value={s.deliveries} /><Metric label="On time" value={pct(s.onTimePct)} note={s.avgMin == null ? undefined : `${mins(s.avgMin)} on average`} /><Metric label="Verified proofs" value={s.proofsVerified} /></Metrics>}</Load><Card><Load q={past}>{(ts) => <Table rows={ts} rowKey={(t) => t.id} empty={<Empty title="No finished trips yet" />} cols={[{ head: "Finished", main: true, cell: (t) => dayTime(t.completedAt ?? t.createdAt) }, { head: "Orders", cell: (t) => t.orderCodes.join(", ") }, { head: "Stops", right: true, cell: (t) => plural(t.stops.length, "stop") }, { head: "Started", right: true, hideSm: true, cell: (t) => (t.startedAt ? time(t.startedAt) : "") }]} />}</Load></Card></div>}</>;
}
export default function Page() { return <NeedLane><Body /></NeedLane>; }
