import { router, useLocalSearchParams } from "expo-router";
import { ScanBarcode, Plus } from "@/components/icons";
import { useEffect, useMemo, useState } from "react";
import { FlatList, View } from "react-native";
import { Badge, Button, Empty, Row, Screen, SearchInput, Segmented, T } from "@/components/ui";
import { useApp } from "@/lib/app";
import { qty, rupees } from "@/lib/format";
export default function Stock() {
  const { data } = useApp(), p = useLocalSearchParams<{ low?: string }>(), [q, setQ] = useState(""), [tab, setTab] = useState<"all" | "low">("all"); useEffect(() => { if (p.low) setTab("low"); }, [p.low]);
  const items = useMemo(() => { const n = q.trim().toLowerCase(); return (data?.inventory ?? []).filter((i) => i.active && (tab === "all" || i.low) && (!n || [i.product.name, i.product.brand, i.barcode, ...i.aliases].some((x) => x?.toLowerCase().includes(n)))).sort((a, b) => a.product.name.localeCompare(b.product.name)); }, [data?.inventory, q, tab]);
  return <Screen title="Stock" sub="Only you can see this." tabs scroll={false}><View style={{ paddingHorizontal: 20, gap: 10, paddingBottom: 10 }}><View style={{ flexDirection: "row", gap: 10 }}><Button look="accent" small icon={ScanBarcode} onPress={() => router.push("/scan?for=barcode")} style={{ flex: 1 }}>Scan a barcode</Button><Button look="outline" small icon={Plus} onPress={() => router.push("/item/new")} style={{ flex: 1 }}>Add a product</Button></View><SearchInput label="Name, brand or barcode" value={q} onChange={setQ} /><Segmented label="Which products" value={tab} onChange={setTab} options={[{ id: "all", label: "Everything" }, { id: "low", label: "Running low" }]} /></View>
    <FlatList data={items} keyExtractor={(i) => i.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }} ListEmptyComponent={<Empty title={q ? `Nothing matches “${q}”` : tab === "low" ? "Nothing is running low" : "Your shelf is empty"}>{!q && tab === "all" ? "Scan a barcode to add your first product." : undefined}</Empty>} renderItem={({ item: i, index }) => { const free = Math.max(0, i.onHandMilli - i.heldMilli); return <Row first={!index} title={i.product.name} sub={`${rupees(i.pricePaise)}${i.product.size ? `, ${i.product.size}` : ""}${i.heldMilli > 0 ? `. ${qty(i.heldMilli, i.product.unit)} promised to orders` : ""}`} onPress={() => router.push(`/item/${i.id}`)} right={<View style={{ alignItems: "flex-end", gap: 3 }}><T weight="semi">{qty(free, i.product.unit)}</T>{i.low && <Badge tone="accent">{free ? "Low" : "Out"}</Badge>}</View>} />; }} /></Screen>;
}
