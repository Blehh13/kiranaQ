import { parseOrder } from "@kiranaq/ai-core";
import { router, useLocalSearchParams } from "expo-router";
import { AlertTriangle } from "@/components/icons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SpeakBox } from "@/components/speak";
import { Button, Card, Note, Screen, Section, Stepper, stepOf, T, tap } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { useBasket, type Kind } from "@/lib/basket";
import { plural } from "@/lib/format";
import { storeCatalogue } from "@/lib/munshi-local";
import { useTheme } from "@/lib/theme";
import type { Parsed } from "@/lib/types";
export const REVIEW: Record<string, string> = { unknown_product: "Check that this is the right product.", ambiguous_product: "More than one product fits.", quantity_unclear: "Check the quantity.", unit_mismatch: "That unit does not fit this product." };
/** Say or type an order. What comes back is a draft. Every line is shown, and unclear ones must be settled by the person. */
export default function Talk() {
  const { c } = useTheme(), { core, data, laneId, online } = useApp(), kind = (useLocalSearchParams<{ kind?: Kind }>().kind ?? "mine") as Kind, b = useBasket(kind), [text, setText] = useState(""), [voice, setVoice] = useState(false), [r, setR] = useState<Parsed | null>(null), [pick, setPick] = useState<Record<number, { id: string; q: number; off: boolean }>>({});
  const store = (data?.catalogue ?? []).filter((p) => p.pricePaise > 0), read = useDo(async (): Promise<Parsed> => {
    const local = (): Parsed => ({ ...parseOrder(text, storeCatalogue({ catalogue: store })), envelopeId: null }); if (!online) return local();
    try { return await core.call("orders.parse", { body: { laneId: laneId!, text: text.trim(), channel: voice ? "voice" : "text" } }); } catch (e) { if ((e as Error).name === "OfflineError") return local(); throw e; }
  }, { then: (x) => { setR(x); setPick(Object.fromEntries(x.lines.map((l, i) => [i, { id: l.match && store.some((p) => p.id === l.match!.productId) ? l.match.productId : "", q: l.qtyMilli ?? 1000, off: false }]))); } });
  const lines = r ? r.lines.flatMap((_, i) => { const k = pick[i]!, p = store.find((x) => x.id === k.id); return k.off || !p ? [] : [{ p, q: k.q }]; }) : [], open = r?.lines.filter((_, i) => !pick[i]!.off && !pick[i]!.id).length ?? 0;
  return <Screen title={kind === "counter" ? "Say the order" : "What do you need?"} back refresh={false} foot={r?.lines.length ? <Button look="accent" disabled={!lines.length || open > 0} onPress={() => { b.add(lines, voice ? "voice" : "text", r.envelopeId); router.replace(`/basket?kind=${kind}`); }}>{open ? `Settle ${plural(open, "line")} first` : `Add ${plural(lines.length, "item")} to the basket`}</Button> : <Button look="accent" busy={read.isPending} disabled={!text.trim()} onPress={() => read.mutate()}>Read my order</Button>}>
    <SpeakBox label="Your order" value={text} onChange={(t, spoken) => { setText(t); setVoice(spoken); setR(null); }} placeholder="do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar" />
    {r && <Section title={r.lines.length ? "Check each line" : "I found no items in that"}>{!r.lines.length && <T muted>Try naming the things you need, one after another.</T>}<View style={{ gap: 10 }}>{r.lines.map((l, i) => {
      const k = pick[i]!, p = store.find((x) => x.id === k.id), opts = [...(l.match ? [l.match] : []), ...l.alternatives].filter((o, n, a) => store.some((x) => x.id === o.productId) && a.findIndex((x) => x.productId === o.productId) === n), set = (v: Partial<typeof k>) => setPick({ ...pick, [i]: { ...k, ...v } });
      return <Card key={i} style={{ opacity: k.off ? 0.5 : 1 }}><T size="small" muted>“{l.text}”</T>{p ? <T weight="medium">{p.name}</T> : <T weight="medium">{opts.length ? "Which one?" : "Not sold on this lane right now"}</T>}{l.review && (p || l.review !== "unknown_product") && !k.off && <View style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: 4 }}><AlertTriangle size={14} color={c.ink} /><T size="small">{REVIEW[l.review] ?? l.review}</T></View>}
        {!k.off && opts.length > 1 && <View style={{ gap: 6, marginTop: 10 }}>{opts.map((o) => <Pressable key={o.productId} accessibilityRole="radio" accessibilityState={{ checked: o.productId === k.id }} onPress={() => { tap(); set({ id: o.productId }); }} style={{ minHeight: 44, justifyContent: "center", borderWidth: o.productId === k.id ? 2 : 1, borderColor: o.productId === k.id ? c.ink : c.line, borderRadius: 8, paddingHorizontal: 12 }}><T size="small" weight="medium">{o.name}</T></Pressable>)}</View>}
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, flexWrap: "wrap", gap: 8 }}>{p && !k.off ? <Stepper name={p.name} q={k.q} unit={p.unit} min={stepOf(p.unit)} onChange={(q) => set({ q })} /> : <View />}<Button small look="ghost" onPress={() => set({ off: !k.off })}>{k.off ? "Put back" : "Leave out"}</Button></View></Card>; })}</View>{!online && <Note>Read on this phone, with its saved list of products.</Note>}</Section>}</Screen>;
}
