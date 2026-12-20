import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { router } from "expo-router";
import { Plus } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { OrderRow } from "@/components/bits";
import { Button, Empty, IconButton, List, Screen, SearchInput, Segmented } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
export default function Orders() {
  const { data, laneId, online } = useApp(), [tab, setTab] = useState<"open" | "done">("open"), [q, setQ] = useState(""), n = q.trim().toLowerCase(), found = useApi("orders.list", { query: { laneId: laneId!, q: q.trim(), limit: 50 } }, { enabled: online && !!laneId && n.length > 1 });
  const here = (data?.orders ?? []).filter((o) => !n || `${o.code} ${o.customerName ?? ""}`.toLowerCase().includes(n)), all = [...here, ...(n.length > 1 ? (found.data?.items ?? []) : []).filter((o) => !here.some((h) => h.id === o.id)).map((o) => ({ ...o, source: "cloud" as const }))], rows = all.filter((o) => OPEN_ORDER_STATUSES.includes(o.status) === (tab === "open"));
  return <Screen title="Orders" tabs right={<IconButton icon={Plus} label="Take an order" onPress={() => router.push("/shop/take")} />}><View style={{ gap: 10, marginBottom: 14 }}><SearchInput label="Code or customer" value={q} onChange={setQ} /><Segmented label="Which orders" value={tab} onChange={setTab} options={[{ id: "open", label: "Open" }, { id: "done", label: "Finished" }]} /></View>{rows.length ? <List>{rows.map((o, i) => <OrderRow key={o.id} o={o} first={!i} />)}</List> : <Empty title={n ? `Nothing matches “${q.trim()}”` : tab === "open" ? "No open orders" : "Nothing finished in the last three days"} action={tab === "open" && !n ? <Button small look="outline" onPress={() => router.push("/shop/take")}>Take an order</Button> : undefined}>{tab === "done" && !n ? "Search by code or name for older ones." : undefined}</Empty>}</Screen>;
}
