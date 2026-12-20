import { formatQty } from "@kiranaq/shared";
import { router, useLocalSearchParams } from "expo-router";
import { Bike, Check, Flag, MapPin, ShieldCheck } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { Where } from "@/components/bits";
import { PaySheet } from "@/components/pay";
import { LaneMap } from "@/components/street-map";
import { Badge, Button, Card, confirm, Field, Input, List, Load, Note, Row, Screen, Section, Sheet, Status, T } from "@/components/ui";
import { useApi, useApp, useDo } from "@/lib/app";
import { dayTime, rupees, time, until } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { Intent, Order, OrderFull } from "@/lib/types";
const STEPS = [["held", "Order received"], ["planned", "Rider assigned"], ["picking", "Collecting from the shops"], ["on_the_way", "On the way"], ["delivered", "Delivered"]] as const;
function Progress({ status, eta, delivered }: { status: string; eta: string | null; delivered: string | null }) {
  const { c } = useTheme(), at = STEPS.findIndex(([s]) => s === status); if (at < 0) return null;
  return <Card style={{ backgroundColor: status === "delivered" ? c.card : c.accentSoft }}><T size="h2" live>{status === "delivered" ? `Delivered${delivered ? ` at ${time(delivered)}` : ""}` : eta ? `Arriving ${until(eta)}` : "Finding the best way to you"}</T><View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 5, now: at + 1 }} style={{ flexDirection: "row", gap: 5, marginVertical: 14 }}>{STEPS.map(([s], i) => <View key={s} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= at ? c.ink : c.line }} />)}</View><T weight="medium">{STEPS[at]![1]}</T></Card>;
}
export default function OrderScreen() {
  const p = useLocalSearchParams<{ id: string; new?: string }>(), { data } = useApp(), row = data?.orders.find((o) => o.id === p.id);
  return row?.source === "lane" ? <LaneOrder o={row} /> : <CloudOrder id={p.id} row={row ?? null} />;
}
/** An order that only the lane's phones know. The details shown here are the ones this phone holds. */
function LaneOrder({ o }: { o: Order }) {
  const { core, mode, online } = useApp(), n = core.node, own = n?.openRequests().find((r) => r.order.id === o.id), stuck = n?.untaken().find((x) => x.order.id === o.id), full = n?.state.orders.get(o.id) ?? own?.order ?? stuck?.order, door = n?.door(o.id) ?? own?.door ?? stuck?.door;
  const cancel = useDo(() => core.cancelOrder(o), { done: "Asked the lane to cancel it" }), move = useDo(() => core.reroute(o.id, true), { done: "Sent through the internet instead", then: () => { void core.sync(); router.back(); } });
  return <Screen title={o.code} back right={<Where source="lane" />}><Progress status={o.status === "needs_action" ? "held" : o.status} eta={o.etaAt} delivered={o.deliveredAt} />
    {o.status === "needs_action" && <Note strong>The shops in range do not have everything for this order. The lane keeps trying as shops and stock come back. You can also cancel it.</Note>}
    {stuck && <Note strong>No shop has confirmed this order yet. It is sent again every few seconds while someone is in range.</Note>}
    <Section title="Items"><List>{full?.items.map((i, k) => <Row key={i.productId} first={!k} title={i.name} sub={formatQty(i.qtyMilli, i.unit)} />)}<Row title="Total" right={rupees(o.totalPaise)} /></List></Section>{door && <Section title="Deliver to"><T weight="medium">{door.name}</T><T muted>{door.address}</T></Section>}{o.riderName && <Section title="Rider"><T>{o.riderName}</T></Section>}
    <Note>This order was taken without internet. The shops&apos; phones hold it and will save it to the server. Payment and the delivery proof appear here after that.</Note>
    {stuck && online && <Button look="accent" busy={move.isPending} onPress={() => void confirm("Send it through the internet?", "If a shop nearby did receive it, it could be filled twice. Check with them first.", "Send it").then((y) => { if (y) move.mutate(); })}>Send through the internet instead</Button>}
    {mode === "shop" && ["held", "needs_action", "planned"].includes(o.status) && <View style={{ marginTop: 10 }}><Button look="outline" busy={cancel.isPending} onPress={() => void confirm("Cancel this order?", "The lane stops preparing it.", "Cancel the order").then((y) => { if (y) cancel.mutate(); })}>Cancel the order</Button></View>}</Screen>;
}
function CloudOrder({ id, row }: { id: string; row: Order | null }) {
  const q = useApi("orders.get", { id }, { every: 15_000 });
  return <Screen title={row?.code ?? q.data?.code ?? "Order"} back><Load q={q} empty={row ? <><Progress status={row.status} eta={row.etaAt} delivered={row.deliveredAt} /><View style={{ height: 16 }} /><List><Row first title={`From ${row.originShop}`} sub={`${row.itemCount} items, placed ${dayTime(row.placedAt)}`} right={rupees(row.totalPaise)} /></List><Note>The rest of this order is on the server. It appears when you are connected.</Note></> : undefined}>{(o) => <Full o={o} again={() => void q.refetch()} />}</Load></Screen>;
}
function Full({ o, again }: { o: OrderFull; again: () => void }) {
  const { core, data } = useApp(), [intent, setIntent] = useState<Intent | null>(null), [why, setWhy] = useState<string | null>(null), [fix, setFix] = useState<Record<string, number>>({}), demo = data?.lane?.isDemo, then = () => { again(); void core.sync(); };
  const pay = useDo(() => core.call("orders.pay", { id: o.id }), { then: setIntent }), paid = useDo((reference: string) => core.call("orders.reportPaid", { id: o.id, body: { reference: reference || undefined } }), { done: "Thank you. The shop will confirm when the money arrives.", then: () => { setIntent(null); then(); } }), got = useDo(() => core.call("orders.confirmPaid", { id: o.id }), { done: "Marked as paid", then });
  const cancel = useDo(() => core.call("orders.cancel", { id: o.id }), { done: "Cancelled", then }), dispute = useDo(() => core.call("orders.dispute", { id: o.id, body: { reason: why!.trim() } }), { done: "Your shop will look into it", then: () => { setWhy(null); then(); } }), settle = useDo(() => core.call("orders.resolve", { id: o.id, body: { items: short.map((i) => ({ orderItemId: i.id, qtyMilli: fix[i.id] ?? i.availableMilli ?? 0 })) } }), { done: "Updated. The lane is planning it again.", then });
  const short = o.items.filter((i) => i.availableMilli !== null && i.availableMilli < i.qtyMilli);
  return <><Progress status={o.status} eta={o.etaAt} delivered={o.deliveredAt} />{o.status === "cancelled" && <Status s="cancelled" />}
    {o.status === "needs_action" && o.can.resolve && short.length > 0 && <Section title="The lane cannot fill everything"><List>{short.map((i, k) => <Row key={i.id} first={!k} title={i.name} sub={`You asked for ${formatQty(i.qtyMilli, i.unit)}. ${i.availableMilli ? `${formatQty(i.availableMilli, i.unit)} can come.` : "Nobody has it now."}`} right={i.availableMilli ? <Button small look="ghost" onPress={() => setFix({ ...fix, [i.id]: fix[i.id] === 0 ? i.availableMilli! : 0 })}>{fix[i.id] === 0 ? "Take it" : "Drop it"}</Button> : undefined} />)}</List><View style={{ height: 12 }} /><Button look="accent" busy={settle.isPending} onPress={() => settle.mutate()}>Send the rest</Button></Section>}
    {(o.rider || o.drop) && !["delivered", "cancelled"].includes(o.status) && <View style={{ marginTop: 16 }}><LaneMap label="Where your order is" shops={o.shops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng }))} drops={o.drop ? [{ id: "drop", name: "The door", ...o.drop }] : []} riders={o.rider?.lat != null && o.rider.lng != null ? [{ id: "rider", name: o.rider.name, lat: o.rider.lat, lng: o.rider.lng }] : []} /></View>}
    {o.rider && <View style={{ marginTop: 12 }}><List><Row first icon={Bike} title={o.rider.name} sub={o.rider.locationAt ? `Last seen ${time(o.rider.locationAt)}` : "Your rider"} /></List></View>}
    {o.proofId && <View style={{ marginTop: 16 }}><List><Row first icon={ShieldCheck} title="Delivery proof" sub="See what the rider's phone signed at the door" onPress={() => router.push(`/proof/${o.proofId}`)} /></List></View>}
    <Section title="Items"><List>{o.items.map((i, k) => <Row key={i.id} first={!k} title={i.name} sub={`${formatQty(i.qtyMilli, i.unit)}${i.shopName ? ` from ${i.shopName}` : ""}`} right={rupees(i.totalPaise)} />)}<Row title={<T weight="semi">Total</T>} right={<T weight="semi">{rupees(o.totalPaise)}</T>} /></List></Section>
    {(o.can.pay || o.can.confirmPayment || o.paymentStatus !== "unpaid") && <Section title="Payment" right={<Status s={o.paymentStatus} />}>{o.can.pay && <Button look="accent" busy={pay.isPending} onPress={() => pay.mutate()}>Pay {rupees(o.totalPaise)} by UPI</Button>}{o.can.confirmPayment && <View style={{ marginTop: 8 }}><Button look="outline" icon={Check} busy={got.isPending} onPress={() => void confirm("Has the money arrived?", `Check your own UPI app for ${rupees(o.totalPaise)} first. KiranaQ cannot see your bank.`, "Yes, it arrived").then((y) => { if (y) got.mutate(); })}>The money arrived</Button></View>}</Section>}
    <Section title="Details"><List><Row first title={o.originShop} sub={`Takes the order and the payment. Placed ${dayTime(o.placedAt)}`} />{o.dropAddress && <Row icon={MapPin} title={o.customerName ?? "Deliver to"} sub={`${o.dropAddress}${o.note ? `. ${o.note}` : ""}`} />}</List></Section>
    <Section title="What happened">{o.timeline.map((t, i) => <View key={i} style={{ flexDirection: "row", gap: 12, paddingVertical: 6 }}><T size="small" muted style={{ width: 70 }}>{time(t.at)}</T><View style={{ flex: 1 }}><T size="small">{t.message}</T>{t.simulated && <Badge tone="quiet">Simulated</Badge>}</View></View>)}</Section>
    <View style={{ gap: 8, marginTop: 20 }}>{o.can.cancel && <Button look="outline" busy={cancel.isPending} onPress={() => void confirm("Cancel this order?", "The shops put everything back.", "Cancel the order").then((y) => { if (y) cancel.mutate(); })}>Cancel the order</Button>}{o.can.dispute && <Button look="ghost" icon={Flag} onPress={() => setWhy("")}>Something is wrong</Button>}{o.disputeStatus && <Note>A problem was reported on this delivery. Status: {o.disputeStatus}.</Note>}</View>
    <PaySheet intent={intent} onClose={() => setIntent(null)} onPaid={(r) => paid.mutate(r)} busy={paid.isPending} demo={demo} />
    <Sheet open={why !== null} onClose={() => setWhy(null)} title="What went wrong?" sub="Your shop and the rider will see this." foot={<Button look="accent" busy={dispute.isPending} disabled={(why ?? "").trim().length < 5} onPress={() => dispute.mutate()}>Send</Button>}><Field label="In your words"><Input label="What went wrong" multiline maxLength={500} value={why ?? ""} onChangeText={setWhy} /></Field></Sheet></>;
}
