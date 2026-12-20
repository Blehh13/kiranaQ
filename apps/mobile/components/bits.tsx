import { router } from "expo-router";
import { Check } from "@/components/icons";
import { View } from "react-native";
import { dayTime, plural, qty, rupees, time, until } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { Order, Stop, Trip } from "@/lib/types";
import { Badge, Row, Status, T } from "./ui";

/** Says plainly when the server has not seen something yet. */
export const Where = ({ source }: { source: "cloud" | "lane" }) => (source === "lane" ? <Badge tone="quiet">On the lane&apos;s phones</Badge> : null);
export const OrderRow = ({ o, first, customer }: { o: Order; first?: boolean; customer?: boolean }) => <Row first={first} onPress={() => router.push(`/order/${o.id}`)} title={`${o.code}${customer ? `, ${o.originShop}` : o.customerName ? `, ${o.customerName}` : ""}`} sub={`${plural(o.itemCount, "item")}, ${rupees(o.totalPaise)}. ${o.status === "delivered" && o.deliveredAt ? `Delivered ${dayTime(o.deliveredAt)}` : o.etaAt && !["cancelled", "needs_action"].includes(o.status) ? `Expected ${until(o.etaAt)}` : `Placed ${dayTime(o.placedAt)}`}`}><View style={{ flexDirection: "row", gap: 6, marginTop: 8, flexWrap: "wrap" }}><Status s={o.status} />{o.atRisk && <Badge tone="accent">May be late</Badge>}<Where source={o.source} /></View></Row>;
export function StopLine({ s, n, last, items }: { s: Stop; n: number; last: boolean; items?: boolean }) {
  const { c } = useTheme(), pick = s.kind === "pickup";
  return <View style={{ flexDirection: "row", gap: 12, paddingBottom: last ? 0 : 18 }}>{!last && <View style={{ position: "absolute", left: 12.5, top: 28, bottom: 2, width: 2, backgroundColor: c.line }} />}
    <View style={{ width: 27, height: 27, borderRadius: pick ? 6 : 14, alignItems: "center", justifyContent: "center", backgroundColor: s.doneAt ? c.sunken : pick ? c.inverse : c.bg, borderWidth: !pick && !s.doneAt ? 2 : 0, borderColor: c.ink }}>{s.doneAt ? <Check size={15} color={c.muted} accessibilityLabel="Done" /> : <T size="small" weight="semi" color={pick ? c.onInverse : c.ink}>{n}</T>}</View>
    <View style={{ flex: 1 }}><T weight="medium" muted={!!s.doneAt}>{pick ? "Collect at" : "Deliver to"} {s.title}</T><T size="small" muted>{s.doneAt ? `Done ${time(s.doneAt)}` : `${s.address}${s.address ? ". " : ""}Planned ${time(s.etaAt)}`}</T>{items && !s.doneAt && pick && s.lines.map((l, i) => <T key={i} size="small">{qty(l.qtyMilli, l.unit)} {l.name}, {l.orderCode}</T>)}</View></View>;
}
export const Stops = ({ trip, items }: { trip: Trip; items?: boolean }) => <View>{trip.stops.map((s, i) => <StopLine key={s.id} s={s} n={i + 1} last={i === trip.stops.length - 1} items={items} />)}</View>;
export const tripMap = (t: Trip) => ({ shops: t.stops.filter((s) => s.kind === "pickup").map((s) => ({ id: s.id, name: s.title, lat: s.lat, lng: s.lng, n: s.seq, done: !!s.doneAt })), drops: t.stops.filter((s) => s.kind === "drop").map((s) => ({ id: s.id, name: s.title, lat: s.lat, lng: s.lng, n: s.seq, done: !!s.doneAt })), routes: [{ id: t.id, points: t.stops.map((s) => ({ lat: s.lat, lng: s.lng })) }] });
