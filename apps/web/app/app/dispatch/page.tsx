"use client";
import { RefreshCw } from "lucide-react";
import { usePager } from "@/components/pager";
import { NeedLane } from "@/components/shell";
import { LaneMap } from "@/components/street-map";
import { StopList, TripHead } from "@/components/trip-card";
import { Button, ButtonLink, Card, CardHead, Empty, Load, PageHead, Table } from "@/components/ui";
import { useAct, useApi, useSession } from "@/lib/client";
import { dayTime, ms, plural } from "@/lib/format";
import { tripRoute } from "@/lib/routes";
const WHY: Record<string, string> = { new_order: "New order", manual: "Asked by hand", munshi: "Asked through Munshi", demo: "Walkthrough", retry: "Tried again", rider_available: "A rider came on duty", rider_off_duty: "A rider went off duty", shop_cannot_supply: "A shop ran out", order_changed: "An order changed", priority_changed: "Priority changed", order_cancelled: "Order cancelled", stock_released: "Stock came free" };
function Body() {
  const { lane, has } = useSession(), laneId = lane!.id, cur = useApi("dispatch.current", { laneId }), full = useApi("lanes.get", { id: laneId }), p = usePager(), plans = useApi("dispatch.plans", { laneId, query: { cursor: p.cursor, limit: 15 } }), run = useAct("dispatch.run", { done: (r) => r.message });
  return (
    <><PageHead title="Dispatch" sub="Waiting orders are planned together: which shops, which rider, in which order."><ButtonLink href="/app/dispatch/benchmark" variant="outline">Benchmark the planner</ButtonLink>{has("lane_admin") && <Button icon={RefreshCw} busy={run.isPending} onClick={() => run.mutate({ laneId })}>Plan waiting orders</Button>}</PageHead>
      <div className="space-y-6"><Load q={cur} rows={5}>{(ts) => <><Load q={full} rows={4}>{(l) => <LaneMap className="h-[26rem]" label={`${ts.length} trips on the lane`} shops={l.shops.map((s) => ({ ...s, dim: !s.open, note: s.open ? undefined : "Closed" }))} routes={ts.map(tripRoute)} drops={ts.flatMap((t) => t.stops.filter((s) => s.kind === "drop").map((s) => ({ id: s.id, label: s.title, lat: s.lat, lng: s.lng })))} riders={l.riders.filter((r) => r.available && r.lat != null).map((r) => ({ id: r.id, name: r.name, lat: r.lat!, lng: r.lng! }))} />}</Load>{!ts.length ? <Card><Empty title="No trips right now">When orders arrive, the lane plans them and the trips appear here.</Empty></Card> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{ts.map((t) => <Card key={t.id} className="p-5"><TripHead trip={t} /><StopList trip={t} /></Card>)}</div>}</>}</Load>
        <Card><CardHead title="Plan history" sub="Open a plan to see how it compared with the alternatives" /><Load q={plans}>{(d) => <><Table rows={d.items} rowKey={(x) => x.id} href={(x) => `/app/dispatch/${x.id}`} empty={<Empty title="No plans yet">Each plan is kept with the solver comparison that produced it.</Empty>} cols={[{ head: "Planned", main: true, cell: (x) => dayTime(x.createdAt) }, { head: "Why", cell: (x) => <span className="text-muted">{WHY[x.trigger] ?? x.trigger.replace(/_/g, " ")}</span> }, { head: "Result", cell: (x) => `${plural(x.orders - x.deferred, "order")} in ${plural(x.trips, "trip")}${x.deferred ? `, ${x.deferred} left for later` : ""}` }, { head: "Trips saved", right: true, hideSm: true, cell: (x) => x.tripsSaved }, { head: "Solved in", right: true, hideSm: true, cell: (x) => ms(x.runtimeMs) }]} />{p.bar(d.nextCursor)}</>}</Load></Card></div></>
  );
}
export default function Page() { return <NeedLane><Body /></NeedLane>; }
