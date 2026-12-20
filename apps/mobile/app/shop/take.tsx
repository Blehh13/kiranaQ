import { Mic } from "@/components/icons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { ProductList } from "@/components/products";
import { Button, Screen, SearchInput } from "@/components/ui";
import { useApp } from "@/lib/app";
/** For a customer at the counter or on the phone. This shop takes the order, and the lane fills what it does not have. */
export default function Take() {
  const { data } = useApp(), [q, setQ] = useState(""), items = useMemo(() => { const n = q.trim().toLowerCase(); return (data?.catalogue ?? []).filter((p) => p.pricePaise > 0 && (!n || [p.name, p.brand, ...p.aliases].some((x) => x?.toLowerCase().includes(n)))); }, [data?.catalogue, q]);
  return <Screen title="Take an order" back tabs scroll={false}><View style={{ paddingHorizontal: 20, gap: 10, paddingBottom: 10 }}><Button look="accent" icon={Mic} onPress={() => router.push("/talk?kind=counter")}>Say the order</Button><SearchInput label="Search the lane" value={q} onChange={setQ} /></View><ProductList kind="counter" items={items} empty={q ? `Nothing matches “${q}”` : "No shop on this lane is open right now"} /></Screen>;
}
