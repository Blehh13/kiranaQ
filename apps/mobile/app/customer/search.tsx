import { useMemo, useState } from "react";
import { View } from "react-native";
import { storeCatalogue } from "@/lib/munshi-local";
import { ProductList } from "@/components/products";
import { Screen, SearchInput } from "@/components/ui";
import { useApp } from "@/lib/app";
/** Looks through names, brands and the words people really use, such as doodh or tamatar. Works without internet. */
export default function Search() {
  const { data } = useApp(), [q, setQ] = useState(""), all = useMemo(() => (data?.catalogue ?? []).filter((p) => p.pricePaise > 0), [data?.catalogue]), cat = useMemo(() => storeCatalogue({ catalogue: all }), [all]);
  const items = useMemo(() => { const n = q.trim().toLowerCase(); if (!n) return all; const plain = all.filter((p) => [p.name, p.brand, p.categoryName, ...p.aliases].some((x) => x?.toLowerCase().includes(n))), close = cat.match(n).map((m) => m.productId); return [...plain, ...all.filter((p) => !plain.includes(p) && close.includes(p.id))]; }, [q, all, cat]);
  return <Screen title="Search" scroll={false} tabs><View style={{ paddingHorizontal: 20, paddingBottom: 12 }}><SearchInput label="Search the lane" value={q} onChange={setQ} /></View><ProductList kind="mine" items={items} empty={q ? `Nothing matches “${q}”` : "No shop on this lane is open right now"} /></Screen>;
}
