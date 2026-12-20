"use client";
import { useState } from "react";
import { WifiOff } from "lucide-react";
import { InviteButton } from "@/components/invite";
import { NeedLane } from "@/components/shell";
import { LaneMap } from "@/components/street-map";
import { Button, Card, CardHead, Field, Input, Load, Metric, Metrics, Note, PageHead, Switch } from "@/components/ui";
import { useAct, useApi, useSession } from "@/lib/client";
import { ago, metres } from "@/lib/format";
import type { Lane } from "@/lib/types";
function Settings({ l }: { l: Lane }) {
  const [v, set] = useState(l.settings), save = useAct("lanes.update", { done: "Lane settings saved" }), num = (k: "promiseMin" | "maxOrdersPerTrip" | "riderSpeedMPerMin" | "proofMaxDistanceM", label: string, hint: string, min: number, max: number) => <Field label={label} hint={hint}><Input type="number" required min={min} max={max} disabled={!l.isAdmin} value={v[k]} onChange={(e) => set({ ...v, [k]: Number(e.target.value) })} /></Field>;
  return <Card><CardHead title="How this lane runs" sub={l.isAdmin ? undefined : "Only the lane admin can change these"} /><form className="space-y-4 px-5 pb-5" onSubmit={(e) => { e.preventDefault(); save.mutate({ id: l.id, body: v }); }}><div className="flex items-center justify-between gap-4"><div><p className="text-sm font-medium">Plan by itself</p><p className="text-sm text-muted">Plan again whenever an order arrives or changes</p></div><Switch label="Plan by itself" disabled={!l.isAdmin} checked={v.autoDispatch} onCheckedChange={(x) => set({ ...v, autoDispatch: x })} /></div><div className="grid gap-4 sm:grid-cols-2">{num("promiseMin", "Delivery promise, minutes", "Later than this counts as late", 5, 60)}{num("maxOrdersPerTrip", "Orders per trip", "The most one rider carries at once", 1, 3)}{num("riderSpeedMPerMin", "Rider speed, metres a minute", "250 is about 15 km/h", 50, 600)}{num("proofMaxDistanceM", "Proof distance, metres", "Further from the door than this is flagged", 20, 500)}</div>{l.isAdmin && <Button type="submit" busy={save.isPending}>Save settings</Button>}</form></Card>;
}
function Body() {
  const { lane, live } = useSession(), q = useApi("lanes.get", { id: lane!.id }, { every: 30_000 }), cf = useApi("sync.conflicts"), fix = useAct("sync.resolve", { done: "Marked as dealt with" });
  return <Load q={q} rows={8}>{(l) => { const hub = l.shops.find((s) => s.isHub), name = (id: string) => l.shops.find((s) => s.id === id)?.name ?? ""; return (
    <><PageHead title={l.name} sub={`${l.area}, ${l.city}`}>{l.isAdmin && <InviteButton laneId={l.id} role="shopkeeper" label="Invite someone" />}</PageHead>
      <div className="space-y-6"><Metrics><Metric label="Shops open" value={`${l.shops.filter((s) => s.open).length} of ${l.shops.length}`} note={hub ? `${hub.name} is the hub` : "No hub chosen"} /><Metric label="Riders ready" value={`${l.riders.filter((r) => r.available && !r.busy).length} of ${l.riders.length}`} /><Metric label="Open orders" value={l.activeOrders} /><Metric label="Offline changes to settle" value={l.openConflicts} note={live ? "This page is live" : "Reconnecting"} /></Metrics>
        <LaneMap className="h-[26rem]" label="The lane network" shops={l.shops.map((s) => ({ ...s, dim: !s.open, note: s.isHub ? "Hub" : s.open ? undefined : "Closed" }))} riders={l.riders.filter((r) => r.lat != null && r.available).map((r) => ({ id: r.id, name: r.name, lat: r.lat!, lng: r.lng! }))} />
        <div className="grid items-start gap-6 lg:grid-cols-2"><Settings key={l.version} l={l} />
          <div className="space-y-6"><Card><CardHead title="Between the shops" sub="Along the street grid, estimated from each shop's position" /><ul className="divide-y divide-line border-t border-line">{l.distances.map((d) => <li key={d.from + d.to} className="flex justify-between gap-4 px-5 py-2.5 text-sm"><span>{name(d.from)} to {name(d.to)}</span><span className="num text-muted">{metres(d.metres)}</span></li>)}</ul></Card>
            <Note icon={WifiOff}><p className="font-medium text-ink">What this web page can and cannot do offline</p><p className="mt-1">A browser reaches the lane only through the internet. Phone-to-phone links over Bluetooth or Wi-Fi need the Android app, so this page cannot act as the lane&apos;s hub or pass orders along when the connection is down.</p></Note></div></div>
        {(cf.data?.length ?? 0) > 0 && <Card><CardHead title="Offline changes that need you" sub="These were made without a connection and no longer fit. Nothing was overwritten." /><ul className="divide-y divide-line border-t border-line">{cf.data!.map((c) => <li key={c.eventId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><div><p className="font-medium">{{ "inventory.adjust": "Stock change", "trip.pickup": "Pickup", "trip.deliver": "Delivery", "order.create": "Order", "picklist.pack": "Pick list", "ledger.sign": "Ledger signature" }[c.type] ?? c.type}</p><p className="text-sm text-muted">{(c.detail as { message?: string } | null)?.message ?? "It could not be applied."} Made {ago(c.occurredAt)}.</p></div><Button size="sm" variant="outline" onClick={() => fix.mutate({ id: c.eventId })}>I have dealt with it</Button></li>)}</ul></Card>}
        </div></>); }}</Load>;
}
export default function Page() { const { lane } = useSession(); return <NeedLane><Body key={lane?.id} /></NeedLane>; }
