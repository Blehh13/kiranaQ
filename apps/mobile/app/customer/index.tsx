import { router } from "expo-router";
import { Mic, UserPlus } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { OrderRow } from "@/components/bits";
import { Chips, ProductList } from "@/components/products";
import { Badge, Button, Empty, List, Screen, Section, T } from "@/components/ui";
import { useApp } from "@/lib/app";
import { ago } from "@/lib/format";
import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
export default function Home() {
  const { data, me, laneId, lastSync, online } = useApp(), [cat, setCat] = useState("all"), lane = me?.lanes.find((l) => l.id === laneId);
  if (!lane) return <Screen title="Order" tabs><Empty title="Choose a lane to start" action={<Button icon={UserPlus} onPress={() => router.push("/join")}>Find my lane</Button>}>Then you can order from all its shops in one basket.</Empty></Screen>;
  const all = (data?.catalogue ?? []).filter((p) => p.pricePaise > 0), cats = [...new Map(all.flatMap((p) => (p.category ? [[p.category, p.categoryName ?? p.category] as const] : []))).entries()], open = data?.orders.filter((o) => OPEN_ORDER_STATUSES.includes(o.status)) ?? [];
  return <Screen title={lane.name} sub={`${data?.lane?.shops.filter((s) => s.open).length ?? 0} shops open${online || !lastSync ? "" : `, prices from ${ago(lastSync)}`}`} scroll={false} tabs right={lane.isDemo ? <Badge tone="outline">Demo</Badge> : undefined}>
    <ProductList kind="mine" items={all.filter((p) => cat === "all" || p.category === cat)} empty="No shop on this lane is open right now" head={<View><View style={{ paddingHorizontal: 20 }}><Button look="accent" icon={Mic} onPress={() => router.push("/talk?kind=mine")}>Say what you need</Button><T size="small" muted center style={{ marginTop: 8 }}>“Do Amul Taaza aur aadha kilo tamatar”</T>{open.length > 0 && <Section title="On its way to you"><List>{open.map((o, i) => <OrderRow key={o.id} o={o} first={!i} customer />)}</List></Section>}</View><Chips value={cat} onChange={setCat} options={[{ id: "all", label: "Everything" }, ...cats.map(([id, label]) => ({ id, label }))]} /></View>} /></Screen>;
}
