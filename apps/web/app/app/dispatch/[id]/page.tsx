"use client";
import { use } from "react";
import Link from "next/link";
import { LaneMap } from "@/components/street-map";
import { SolverTable } from "@/components/solver-table";
import { StopList, TripHead } from "@/components/trip-card";
import { Badge, Card, CardHead, Empty, Load, Metric, Metrics, PageHead, Table } from "@/components/ui";
import { useApi } from "@/lib/client";
import { dayTime, memory, ms, plural } from "@/lib/format";
import { tripRoute } from "@/lib/routes";
export default function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params), q = useApi("dispatch.plan", { id });
  return <><p className="mb-4 text-sm"><Link href="/app/dispatch" className="text-muted hover:text-ink">Dispatch</Link></p><Load q={q} rows={8}>{(p) => { const kq = p.strategies.find((s) => s.strategy === "kiranaq"), shops = new Map(p.assignments.flatMap((a) => a.stops.filter((s) => s.kind === "pickup").map((s) => [s.shopId!, { id: s.shopId!, name: s.title, lat: s.lat, lng: s.lng }] as const))); return (
    <><PageHead title={`${plural(p.orders - p.deferred, "order")} in ${plural(p.trips, "trip")}`} sub={`Planned ${dayTime(p.createdAt)}`}>{p.proven && <Badge tone="solid">Proven best plan</Badge>}</PageHead>
      <div className="space-y-6"><Metrics><Metric label="Trips saved" value={p.tripsSaved} note="Compared with one rider per order" /><Metric label="Possible trips weighed" value={kq?.variables ?? p.candidates.length} note={kq ? `${plural(kq.stockConflicts, "stock clash", "stock clashes")} ruled out` : undefined} /><Metric label="Average delivery" value={kq?.avgDeliveryMin == null ? "No data" : `${kq.avgDeliveryMin.toFixed(1)} min`} note={kq ? `${kq.late} planned late` : undefined} /><Metric label="Solved in" value={ms(kq?.runtimeMs)} note={kq ? `${ms(kq.tripGenMs)} to list trips, ${memory(kq.memoryBytes)}` : undefined} /></Metrics>
        {shops.size > 0 && <LaneMap className="h-[24rem]" label="The trips in this plan" shops={[...shops.values()]} drops={p.drops.map((d) => ({ id: d.code, label: d.code, lat: d.lat, lng: d.lng }))} routes={p.assignments.map(tripRoute)} />}
        <Card className="p-5"><h2 className="text-base">How it compared</h2><p className="mt-0.5 mb-3 text-sm text-muted">All three solved the same orders, stock and riders on this server.</p>{p.strategies.length ? <SolverTable rows={p.strategies} /> : <p className="text-muted">No comparison was recorded for this plan.</p>}</Card>
        {p.assignments.length > 0 && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{p.assignments.map((a) => <Card key={a.id} className="p-5"><TripHead trip={a} /><StopList trip={a} /></Card>)}</div>}
        {p.deferredOrders.length > 0 && <Card className="p-5"><h2 className="text-base">Left for the next plan</h2><p className="mt-1 text-muted">{p.deferredOrders.join(", ")}. No free rider could take these in time.</p></Card>}
        <Card><CardHead title="Trips the planner weighed" sub="Net benefit is what a trip is worth after its time, lateness and effort, in minutes" /><Table rows={p.candidates} rowKey={(c) => `${c.rider}${c.orders.join()}${c.shops.join()}${c.gain}`} empty={<Empty title="Not recorded" />} cols={[{ head: "Trip", main: true, cell: (c) => <>{c.rider}: {c.orders.join(", ")}</> }, { head: "Collects from", cell: (c) => <span className="text-muted">{c.shops.join(", ")}</span> }, { head: "Cost", right: true, cell: (c) => `${c.costMin.toFixed(1)} min` }, { head: "Net benefit", right: true, cell: (c) => c.gain.toFixed(1) }, { head: "Chosen", cell: (c) => (c.chosen ? <Badge tone="accent">Chosen</Badge> : null) }]} /></Card></div></>); }}</Load></>;
}
