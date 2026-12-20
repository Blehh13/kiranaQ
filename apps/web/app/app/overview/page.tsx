"use client";
import { useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { ChartFrame, Bars } from "@/components/charts";
import { LaneMap } from "@/components/street-map";
import { OrdersTable } from "@/components/orders-table";
import { NeedLane } from "@/components/shell";
import { Button, ButtonLink, Card, CardHead, Load, Metric, Metrics, PageHead, Segmented } from "@/components/ui";
import { useAct, useApi, useSession } from "@/lib/client";
import { day, mins, pct, plural, rupees } from "@/lib/format";
import { tripRoute } from "@/lib/routes";

const PERIODS = [{ id: 1, label: "Today" }, { id: 7, label: "7 days" }, { id: 30, label: "30 days" }];
function Body() {
  const { lane, has } = useSession(), laneId = lane!.id, [days, setDays] = useState(7), q = useApi("analytics.overview", { query: { laneId, days } }), series = useApi("analytics.series", { query: { laneId, days: Math.max(7, days), bucket: "day" } }), full = useApi("lanes.get", { id: laneId }), trips = useApi("dispatch.current", { laneId }), open = useApi("orders.list", { query: { laneId, open: "true", limit: 8 } }), run = useAct("dispatch.run", { done: (r) => r.message });
  return (
    <>
      <PageHead title="Overview" sub={`${lane!.name}, ${lane!.area}`}><Segmented label="Period" options={PERIODS} value={days} onChange={setDays} />{has("lane_admin") && <Button variant="outline" icon={RefreshCw} busy={run.isPending} onClick={() => run.mutate({ laneId })}>Plan now</Button>}<ButtonLink href="/app/orders/new" icon={Plus}>Take an order</ButtonLink></PageHead>
      <div className="space-y-6">
        <Load q={q} rows={3}>{(o) => <>
          <Metrics><Metric href="/app/orders" label="Open orders" value={o.activeOrders} note={o.awaiting ? `${o.awaiting} waiting for a rider` : "None waiting for a rider"} /><Metric label="Delivered" value={o.completed} note={o.cancelled ? `${o.cancelled} cancelled` : "None cancelled"} /><Metric label="On time" value={pct(o.onTimePct)} note={o.avgFulfilmentMin == null ? "No deliveries yet" : `${mins(o.avgFulfilmentMin)} on average`} /><Metric label="Orders no one shop could fill" value={o.recoveredOrders} note={`${rupees(o.recoveredPaise)} of it taken by your shop`} />
            <Metric href="/app/riders" label="Riders on duty" value={o.availableRiders} note={`${plural(o.activeShops, "shop")} open`} /><Metric href="/app/dispatch" label="Trips saved by planning together" value={o.tripsSaved} note={`${o.trips} trips ridden`} /><Metric href="/app/ledger" label="Waiting to be signed" value={rupees(o.pendingIouPaise)} note={plural(o.pendingIouCount, "entry", "entries")} /><Metric href="/app/settlements" label="Settled between shops" value={rupees(o.settledPaise)} note="Confirmed by the receiver" /></Metrics>
          <p className="-mt-3 text-xs text-faint">From this lane&apos;s orders, {days === 1 ? "today" : `${day(o.from)} to ${day(o.to)}`}. Money covers your own shops only.{o.simulated && " All activity here is simulated."}</p></>}</Load>
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <Card><CardHead title="The lane now" sub={trips.data?.length ? `${plural(trips.data.length, "trip")} under way or waiting` : "No trips right now"} /><div className="px-5 pb-5"><Load q={full} rows={4}>{(l) => <LaneMap className="h-80" label="Shops, riders and trips in this lane" shops={l.shops.map((s) => ({ ...s, dim: !s.open, note: !s.open ? "Closed" : s.isHub ? "Hub" : undefined }))} riders={l.riders.filter((r) => r.available && r.lat != null).map((r) => ({ id: r.id, name: r.name, lat: r.lat!, lng: r.lng! }))} routes={(trips.data ?? []).map(tripRoute)} />}</Load></div></Card>
          <ChartFrame title="Orders each day" source={`Orders placed in ${lane!.name}, last ${Math.max(7, days)} days${lane!.isDemo ? ". Simulated." : "."}`} data={series.data ?? []} x={(r) => day(r.bucket)} xLabel="Day" series={[{ key: "orders", label: "Orders", ink: "accent" }]} fmt={(v) => String(v)}><Bars whole height={288} data={series.data ?? []} x={(r) => day(r.bucket)} series={[{ key: "orders", label: "Orders", ink: "accent" }]} fmt={(v) => String(v)} /></ChartFrame>
        </div>
        <Card><CardHead title="Open orders"><ButtonLink href="/app/orders" size="sm" variant="ghost">All orders</ButtonLink></CardHead><Load q={open}>{(d) => <OrdersTable rows={d.items} empty="Every order is finished. New ones appear here by themselves." />}</Load></Card>
      </div>
    </>
  );
}
export default function Page() { return <NeedLane><Body /></NeedLane>; }
