import { parseOrder } from "@kiranaq/ai-core";
import { lineTotalPaise } from "@kiranaq/shared";
import { router, useLocalSearchParams } from "expo-router";
import { AlertTriangle, ScanBarcode, X } from "@/components/icons";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { toast } from "@/components/toast";
import { SpeakBox } from "@/components/speak";
import { Button, Card, Empty, IconButton, Note, Screen, Section, Stepper, stepOf, T, tap } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { plural, qty, rupees } from "@/lib/format";
import { shelfCatalogue } from "@/lib/munshi-local";
import { useTheme } from "@/lib/theme";
import type { Item, Parsed } from "@/lib/types";
import { REVIEW } from "./talk";
interface Line { key: string; said: string; itemId: string; q: number; options: string[]; review: string | null }
let n = 0;
/** A counter sale, spoken, typed or scanned. Nothing leaves the shelf until the shopkeeper has checked the list. */
export default function Bill() {
  const { c } = useTheme(), { core, data, shopId, online } = useApp(), code = useLocalSearchParams<{ code?: string }>().code, [text, setText] = useState(""), [voice, setVoice] = useState(false), [lines, setLines] = useState<Line[]>([]), [round, setRound] = useState(0), shelf = (data?.inventory ?? []).filter((i) => i.active), item = (id: string) => shelf.find((i) => i.id === id), free = (i: Item) => Math.max(0, i.onHandMilli - i.heldMilli);
  const put = (i: Item) => setLines((ls) => (ls.some((l) => l.itemId === i.id) ? ls.map((l) => (l.itemId === i.id ? { ...l, q: l.q + stepOf(i.product.unit) } : l)) : [...ls, { key: `${++n}`, said: "", itemId: i.id, q: stepOf(i.product.unit), options: [], review: null }]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  useEffect(() => { if (!code) return; const i = shelf.find((x) => x.barcode === code.replace(/\D/g, "")); router.setParams({ code: undefined }); if (i) put(i); else toast("That barcode is not on your shelf. Add the product first.", true); }, [code]); // a scanned code arrives as a parameter
  const read = useDo(async (): Promise<Parsed> => {
    const local = (): Parsed => ({ ...parseOrder(text, shelfCatalogue(shelf)), envelopeId: null }); if (!online) return local();
    try { return (await core.call("billing.parse", { shopId: shopId!, body: { text: text.trim(), channel: voice ? "voice" : "counter" } })).parsed; } catch (e) { if ((e as Error).name === "OfflineError") return local(); throw e; }
  }, { then: (p) => { const of = (productId?: string) => shelf.find((i) => i.product.id === productId)?.id; if (!p.lines.length) return toast("I found no items in that. Try naming them one after another.", true);
    setLines([...lines, ...p.lines.map((l) => ({ key: `${++n}`, said: l.text, itemId: of(l.match?.productId) ?? "", q: l.qtyMilli ?? 1000, options: [...new Set([l.match, ...l.alternatives].flatMap((m) => of(m?.productId) ?? []))], review: l.review }))]); setText(""); setRound(round + 1); } });
  const ready = lines.filter((l) => item(l.itemId)), open = lines.length - ready.length, need = new Map<string, number>(); for (const l of ready) need.set(l.itemId, (need.get(l.itemId) ?? 0) + l.q); const short = [...need].filter(([id, q]) => q > free(item(id)!)), total = ready.reduce((t, l) => t + lineTotalPaise(item(l.itemId)!.pricePaise, l.q), 0), spoken = lines.some((l) => l.said) && voice;
  const take = useDo(() => core.actAll([...need].map(([itemId, q]) => ({ type: "inventory.adjust" as const, payload: { itemId, deltaMilli: -q, reason: spoken ? ("voice_bill" as const) : ("sale" as const) } }))), { then: (rs) => { const bad = rs.filter((r) => r.status === "refused").length; toast(bad ? `${plural(bad, "item")} could not be taken off your shelf. See Sync.` : rs.some((r) => r.status === "saved") ? `${rupees(total)}. Saved on this phone, and sent later.` : `${rupees(total)} billed, and your stock is updated`, bad > 0); if (bad < rs.length) { setLines([]); router.back(); } } }), set = (k: string, p: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...p } : l)));
  return <Screen title="Voice bill" back refresh={false} right={<IconButton icon={ScanBarcode} label="Scan a barcode" onPress={() => router.push("/scan?for=bill")} />} foot={lines.length ? <><View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}><T muted>{plural(ready.length, "item")}</T><T size="h2">{rupees(total)}</T></View><Button look="accent" busy={take.isPending} disabled={!ready.length || open > 0 || short.length > 0} onPress={() => take.mutate()}>{open ? `Settle ${plural(open, "line")} first` : short.length ? "Not enough on the shelf" : "Sold"}</Button></> : undefined}>
    <SpeakBox key={round} label="What was sold" value={text} onChange={(t, s) => { setText(t); if (s) setVoice(true); }} placeholder="do Maggi, ek doodh aur aadha kilo pyaaz" /><View style={{ height: 12 }} /><Button look={lines.length ? "outline" : "accent"} busy={read.isPending} disabled={!text.trim()} onPress={() => read.mutate()}>{lines.length ? "Add these too" : "Read the bill"}</Button>
    <Section title="On this bill">{lines.length ? <View style={{ gap: 10 }}>{lines.map((l) => { const i = item(l.itemId); return <Card key={l.key}><View style={{ flexDirection: "row" }}><View style={{ flex: 1 }}>{!!l.said && <T size="small" muted>“{l.said}”</T>}<T weight="medium">{i?.product.name ?? (l.options.length ? "Which one?" : "Not on your shelf")}</T></View><IconButton icon={X} label="Take off the bill" onPress={() => setLines(lines.filter((x) => x.key !== l.key))} /></View>
      {l.review && (i || l.review !== "unknown_product") && <View style={{ flexDirection: "row", gap: 6, alignItems: "center", marginTop: 2 }}><AlertTriangle size={14} color={c.ink} /><T size="small">{REVIEW[l.review] ?? l.review}</T></View>}
      {l.options.length > 1 && <View style={{ gap: 6, marginTop: 10 }}>{l.options.map((o) => <Pressable key={o} accessibilityRole="radio" accessibilityState={{ checked: o === l.itemId }} onPress={() => { tap(); set(l.key, { itemId: o }); }} style={{ minHeight: 44, justifyContent: "center", borderWidth: o === l.itemId ? 2 : 1, borderColor: o === l.itemId ? c.ink : c.line, borderRadius: 8, paddingHorizontal: 12 }}><T size="small" weight="medium">{item(o)!.product.name}</T></Pressable>)}</View>}
      {i && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}><Stepper name={i.product.name} q={l.q} unit={i.product.unit} min={stepOf(i.product.unit)} onChange={(q) => set(l.key, { q })} /><View style={{ alignItems: "flex-end" }}><T weight="semi">{rupees(lineTotalPaise(i.pricePaise, l.q))}</T>{need.get(i.id)! > free(i) && <T size="tiny" weight="medium">Only {qty(free(i), i.product.unit)} left</T>}</View></View>}</Card>; })}</View> : <Empty title="Nothing yet">Say what you sold, or scan packets one after another.</Empty>}</Section>{!online && <Note>No internet. The bill is read and saved on this phone.</Note>}</Screen>;
}
