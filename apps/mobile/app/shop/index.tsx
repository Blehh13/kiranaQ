import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { router } from "expo-router";
import { MessageCircle, Mic, Plus } from "@/components/icons";
import { View } from "react-native";
import { OrderRow } from "@/components/bits";
import { Badge, Button, Empty, List, Metric, Metrics, Screen, Section } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
import { plural, rupees } from "@/lib/format";
import { owed } from "@/lib/owed";
export default function ShopHome() {
  const { data, me, shopId, laneId, online } = useApp(), shop = me!.shops.find((s) => s.id === shopId), lane = me!.lanes.find((l) => l.id === laneId), today = useApi("shops.home", { id: shopId! }, { enabled: online && !!shopId, every: 60_000 }).data;
  const open = data?.orders.filter((o) => OPEN_ORDER_STATUSES.includes(o.status)) ?? [], low = data?.inventory.filter((i) => i.active && i.low).length ?? 0, pack = data?.pickLists.filter((p) => !p.packed && !p.collected).length ?? 0, sign = data?.ledger.filter((e) => e.needsMySignature).length ?? 0;
  // Worked out from the entries on this phone, so it also counts what the lane did without internet.
  const net = -(data ? owed(data, shopId) : []).reduce((t, x) => t + x.paise, 0);
  return <Screen title={shop?.name ?? "My shop"} sub={lane?.name} tabs right={lane?.isDemo ? <Badge tone="outline">Demo</Badge> : undefined}>
    <View style={{ gap: 10, marginBottom: 20 }}><Button look="accent" icon={Plus} onPress={() => router.push("/shop/take")}>Take an order</Button><View style={{ flexDirection: "row", gap: 10 }}><Button look="outline" icon={Mic} onPress={() => router.push("/bill")} style={{ flex: 1 }}>Voice bill</Button><Button look="outline" icon={MessageCircle} onPress={() => router.push("/munshi")} style={{ flex: 1 }}>Ask Munshi</Button></View></View>
    <Metrics><Metric label="Lists to pack" value={pack} note={today ? `${plural(today.todayOrders, "order")} taken today` : undefined} onPress={() => router.push("/shop/pack")} /><Metric label="Running low" value={low} note={today?.outOfStock ? `${today.outOfStock} out of stock` : undefined} onPress={() => router.push("/shop/stock?low=1")} /><Metric label={net < 0 ? "You owe neighbours" : "Neighbours owe you"} value={rupees(Math.abs(net))} note="Not settled yet" onPress={() => router.push("/ledger")} /><Metric label="Entries to sign" value={sign} onPress={() => router.push("/ledger")} /></Metrics>
    <Section title="Open orders">{open.length ? <List>{open.slice(0, 6).map((o, i) => <OrderRow key={o.id} o={o} first={!i} />)}</List> : <Empty title="Nothing waiting">New orders appear here and on this phone&apos;s lock screen.</Empty>}{open.length > 6 && <Button small look="ghost" onPress={() => router.push("/shop/orders")}>See all {open.length}</Button>}</Section></Screen>;
}
