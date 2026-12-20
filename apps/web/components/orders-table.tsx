import { AlertTriangle, Users } from "lucide-react";
import { CHANNEL_LABEL, dayTime, plural, rupees, until } from "@/lib/format";
import type { OrderRow } from "@/lib/types";
import { Badge, Empty, Status, Table } from "./ui";
export const OrdersTable = ({ rows, empty, customer }: { rows: OrderRow[]; empty: string; customer?: boolean }) => <Table rows={rows} rowKey={(o) => o.id} href={(o) => `/app/orders/${o.id}`} empty={<Empty title="No orders">{empty}</Empty>} cols={[
  { head: "Order", main: true, cell: (o) => <>{o.code}<span className="ml-2 font-normal text-muted">{customer ? o.originShop : (o.customerName ?? "Customer")}</span></> },
  { head: "Status", cell: (o) => <span className="inline-flex flex-wrap items-center gap-1.5"><Status s={o.status} />{o.atRisk && <Badge tone="accent" icon={AlertTriangle}>May be late</Badge>}</span> },
  { head: "Items", cell: (o) => <span className="inline-flex items-center gap-1.5 text-muted">{plural(o.itemCount, "item")}{o.needsPooling && <Users className="size-3.5" aria-label="From several shops" />}</span> },
  { head: "Placed", hideSm: true, cell: (o) => <span className="text-muted">{dayTime(o.placedAt)}{!customer && `, ${CHANNEL_LABEL[o.channel]?.toLowerCase()}`}</span> },
  { head: "Arrives", cell: (o) => <span className="text-muted">{o.deliveredAt ? `Delivered ${dayTime(o.deliveredAt)}` : o.etaAt && o.status !== "cancelled" ? `${until(o.etaAt)}${o.riderName ? `, ${o.riderName.split(" ")[0]}` : ""}` : ""}</span> },
  { head: "Total", right: true, cell: (o) => rupees(o.totalPaise) },
]} />;
