"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { OrdersTable } from "@/components/orders-table";
import { usePager } from "@/components/pager";
import { ButtonLink, Card, Load, PageHead, SearchInput, Select } from "@/components/ui";
import { useApi, useSession } from "@/lib/client";
import { ORDER_STATUSES, type OrderStatus } from "@kiranaq/shared";
const LABEL: Record<string, string> = { needs_action: "Needs a decision", held: "Stock held", planned: "Rider assigned", picking: "Collecting", on_the_way: "On the way", delivered: "Delivered", cancelled: "Cancelled" };
export default function Orders() {
  const { lane, has } = useSession(), shop = has("shopkeeper") || has("lane_admin"), [f, setF] = useState<"open" | "all" | OrderStatus>(shop ? "open" : "all"), [q, setQ] = useState(""), p = usePager();
  const rows = useApi("orders.list", { query: { ...(shop && lane ? { laneId: lane.id } : { mine: "true" }), ...(f === "open" ? { open: "true" } : f === "all" ? {} : { status: f }), q: q || undefined, cursor: p.cursor, limit: 30 } });
  return (
    <><PageHead title={shop ? "Orders" : "My orders"} sub={shop ? "Orders your shop took or helps to fill. Other shops' customers stay private." : undefined}>{shop ? <ButtonLink href="/app/orders/new" icon={Plus}>Take an order</ButtonLink> : <ButtonLink href="/app/store" icon={Plus}>New order</ButtonLink>}</PageHead>
      <div className="mb-4 flex flex-wrap gap-2"><SearchInput placeholder="Order code" aria-label="Order code" value={q} onChange={(e) => { setQ(e.target.value); p.reset(); }} className="w-full sm:w-64" /><Select aria-label="Status" value={f} onChange={(e) => { setF(e.target.value as typeof f); p.reset(); }} className="w-full sm:w-52"><option value="open">Open orders</option><option value="all">All orders</option>{ORDER_STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</Select></div>
      <Card><Load q={rows} rows={8}>{(d) => <><OrdersTable customer={!shop} rows={d.items} empty={q ? "No order has that code." : f === "open" ? "Nothing is waiting. New orders appear here by themselves." : "Orders will be listed here."} />{p.bar(d.nextCursor)}</>}</Load></Card></>
  );
}
