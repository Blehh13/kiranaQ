"use client";
import { useState } from "react";
import { usePager } from "@/components/pager";
import { Badge, Card, Empty, Load, PageHead, Segmented, Status, Table } from "@/components/ui";
import { useApi, useSession } from "@/lib/client";
import { dayTime, KEY_LABEL } from "@/lib/format";
export default function Proofs() {
  const { lane, has } = useSession(), [f, setF] = useState<"all" | "verified" | "flagged" | "invalid">("all"), p = usePager(), scoped = has("shopkeeper") || has("lane_admin") || has("rider"), q = useApi("proofs.list", { query: { laneId: scoped ? lane?.id : undefined, status: f === "all" ? undefined : f, cursor: p.cursor, limit: 25 } });
  return <><PageHead title="Delivery proof" sub="Each delivery is signed on the rider's device at the door. Opening a proof checks it again from the start."><Segmented label="Show" value={f} onChange={(v) => { setF(v); p.reset(); }} options={[{ id: "all", label: "All" }, { id: "verified", label: "Verified" }, { id: "flagged", label: "Needs a look" }]} /></PageHead>
    <Card><Load q={q} rows={8}>{(d) => <><Table rows={d.items} rowKey={(x) => x.id} href={(x) => `/app/proofs/${x.id}`} empty={<Empty title={f === "all" ? "No proofs yet" : "None here"}>{f === "all" ? "They appear as soon as a rider makes a delivery." : undefined}</Empty>} cols={[{ head: "Order", main: true, cell: (x) => x.orderCode }, { head: "Result", cell: (x) => <span className="inline-flex flex-wrap gap-1.5"><Status s={x.status} />{x.disputeStatus === "open" && <Status s="disputed" />}{x.simulated && <Badge>Simulated</Badge>}</span> }, { head: "Rider", cell: (x) => x.riderName }, { head: "Captured", cell: (x) => <span className="text-muted">{dayTime(x.capturedAt)}</span> }, { head: "Key", hideSm: true, cell: (x) => <span className="text-muted">{KEY_LABEL[x.keyBacking]}</span> }, { head: "From the door", right: true, cell: (x) => (x.distanceM == null ? "No position" : `${Math.round(x.distanceM)} m`) }]} />{p.bar(d.nextCursor)}</>}</Load></Card></>;
}
