import { isLoose } from "@kiranaq/shared";
import { ShoppingBasket } from "@/components/icons";
import { router } from "expo-router";
import { lineTotalPaise } from "@kiranaq/shared";
import { FlatList, Pressable, ScrollView, View } from "react-native";
import { radius } from "@kiranaq/design-system";
import type { ReactElement } from "react";
import { useBasket, type Kind } from "@/lib/basket";
import { plural, rupees } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { StoreItem } from "@/lib/types";
import { Button, Empty, Stepper, T, tap } from "./ui";
export const price = (p: StoreItem) => `${rupees(p.pricePaise)}${isLoose(p.unit) ? ` a ${p.unit}` : p.size ? `, ${p.size}` : ""}`;
export function Chips({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }) { const { c } = useTheme(); return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 12 }} style={{ flexGrow: 0 }}>{options.map((o) => { const on = o.id === value; return <Pressable key={o.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tap(); onChange(o.id); }} style={{ height: 44, paddingHorizontal: 16, borderRadius: radius.pill, justifyContent: "center", backgroundColor: on ? c.inverse : c.bg, borderWidth: 1, borderColor: on ? c.inverse : c.line }}><T size="small" weight="medium" color={on ? c.onInverse : c.ink}>{o.label}</T></Pressable>; })}</ScrollView>; }
export function ProductList({ items, kind, head, empty }: { items: StoreItem[]; kind: Kind; head?: ReactElement; empty: string }) {
  const { c } = useTheme(), b = useBasket(kind);
  return <View style={{ flex: 1 }}><FlatList data={items} keyExtractor={(p) => p.id} ListHeaderComponent={head} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 100 }} initialNumToRender={14} ListEmptyComponent={<Empty title={empty} />} renderItem={({ item: p }) => { const n = b.of(p.id); return <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 10, minHeight: 66, borderBottomWidth: 1, borderBottomColor: c.line }}><View style={{ flex: 1 }}><T weight="medium" lines={2}>{p.name}</T><T size="small" muted>{price(p)}</T></View>{n ? <Stepper name={p.name} q={n} unit={p.unit} onChange={(q) => b.set(p.id, q)} /> : <Button small look="outline" label={`Add ${p.name}`} onPress={() => b.set(p.id, isLoose(p.unit) ? 500 : 1000)}>Add</Button>}</View>; }} /><BasketBar kind={kind} /></View>;
}
export function BasketBar({ kind }: { kind: Kind }) { const { c } = useTheme(), b = useBasket(kind), ok = b.rows.filter((r) => !r.gone); if (!b.rows.length) return null; return <Pressable accessibilityRole="button" onPress={() => { tap(); router.push(`/basket?kind=${kind}`); }} style={({ pressed }) => ({ position: "absolute", left: 16, right: 16, bottom: 16, height: 56, borderRadius: radius.control, backgroundColor: c.accent, opacity: pressed ? 0.9 : 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18 })}><View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><ShoppingBasket size={20} color={c.onAccent} /><T weight="medium" color={c.onAccent}>{plural(b.rows.length, "item")}</T></View><T weight="semi" color={c.onAccent}>Check out, {rupees(ok.reduce((t, r) => t + lineTotalPaise(r.p.pricePaise, r.q), 0))}</T></Pressable>; }
