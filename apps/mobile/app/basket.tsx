import { lineTotalPaise, type LatLng } from "@kiranaq/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { price } from "@/components/products";
import { PlaceField } from "@/components/place";
import { toast } from "@/components/toast";
import { Button, Empty, Field, Input, List, Note, Row, Screen, Section, Stepper, T } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { useBasket, type Kind } from "@/lib/basket";
import { rupees } from "@/lib/format";
import type { State } from "@/lib/core";
const how = (s: State) => (s.online ? null : s.lane?.hub ? "There is no internet, so the shops nearby will take this order between themselves. The server gets it later." : "There is no internet and no lane in range. The order waits on this phone and is sent as soon as either returns.");
export default function Basket() {
  const kind = (useLocalSearchParams<{ kind?: Kind }>().kind ?? "mine") as Kind, counter = kind === "counter", app = useApp(), { core, me, data, shopId } = app, b = useBasket(kind), shops = data?.lane?.shops ?? [], u = me!.user;
  const [origin, setOrigin] = useState<string | null>(null), [name, setName] = useState(""), [address, setAddress] = useState(counter ? "" : (u.address ?? "")), [at, setAt] = useState<LatLng | null>(!counter && u.lat != null && u.lng != null ? { lat: u.lat, lng: u.lng } : null), [note, setNote] = useState(""), from = counter ? shopId : (origin ?? shops.find((s) => s.open)?.id ?? shops[0]?.id), good = b.rows.filter((r) => !r.gone), total = good.reduce((t, r) => t + lineTotalPaise(r.p.pricePaise, r.q), 0), demo = data?.lane?.isDemo;
  const place = useDo(async () => {
    const r = await core.placeOrder({ items: good.map(({ p, q }) => ({ p, q })), drop: { ...at!, address: address.trim() }, note: note.trim() || undefined, customerName: counter ? name.trim() : undefined, channel: counter ? "counter" : b.channel, envelopeId: b.envelopeId ?? undefined, originShopId: from! });
    if (!counter && app.online && (u.address !== address.trim() || u.lat !== at!.lat)) void core.call("users.update", { body: { address: address.trim(), lat: at!.lat, lng: at!.lng } }).catch(() => undefined); // so the next order starts filled in
    return r;
  }, { then: (r) => { b.clear(); if (r.via === "queue") { toast("Saved on this phone. It will be sent when you are connected."); router.dismissTo(counter ? "/shop/orders" : "/customer/orders"); } else { toast(r.via === "lane" ? "The shops nearby have your order" : "Order placed"); router.dismissTo(counter ? "/shop/orders" : "/customer/orders"); router.push(`/order/${r.id}?new=1`); } } });
  if (!b.rows.length) return <Screen title="Basket" back><Empty title="Nothing here yet" action={<Button look="accent" onPress={() => router.replace(`/talk?kind=${kind}`)}>Say what you need</Button>}>Say your order, or add things from the list.</Empty></Screen>;
  const ready = good.length > 0 && !!at && address.trim().length >= 3 && !!from && (!counter || name.trim().length >= 2), offline = how(app);
  return <Screen title="Check your order" back refresh={false} foot={<><Button look="accent" busy={place.isPending} disabled={!ready} onPress={() => place.mutate()}>{`Place order, ${rupees(total)}`}</Button>{!at && <T size="small" muted center>Set the delivery point first.</T>}</>}>
    <List>{b.rows.map((r, i) => <Row key={r.p.id} first={!i} title={r.p.name} sub={r.gone ? "No longer available" : `${rupees(lineTotalPaise(r.p.pricePaise, r.q))}, ${price(r.p)}`} right={r.gone ? <Button small look="ghost" onPress={() => b.set(r.p.id, 0)}>Remove</Button> : <Stepper name={r.p.name} q={r.q} unit={r.p.unit} onChange={(q) => b.set(r.p.id, q)} />} />)}</List>
    <Button small look="ghost" onPress={() => router.back()}>Add more</Button>
    <Section title={counter ? "Who is it for?" : "Where to?"}>{counter && <Field label="Customer's name"><Input label="Customer's name" value={name} onChangeText={setName} maxLength={80} /></Field>}<Field label="Address"><Input label="Address" value={address} onChangeText={setAddress} placeholder="House number, street, landmark" maxLength={300} autoComplete="street-address" /></Field><PlaceField label="The door" value={at} onChange={setAt} /><Field label="Note for the rider (optional)"><Input label="Note for the rider" value={note} onChangeText={setNote} maxLength={300} /></Field></Section>
    {!counter && shops.length > 1 && <Section title="Your shop"><T size="small" muted style={{ marginBottom: 8 }}>This shop takes your order and your payment. Others may help to fill it.</T><List>{shops.map((s, i) => <Row key={s.id} first={!i} title={s.name} sub={s.open ? "Open" : "Closed now"} onPress={() => setOrigin(s.id)} right={s.id === from ? <T size="small" weight="semi">Chosen</T> : undefined} />)}</List></Section>}
    <View style={{ height: 12 }} />{offline && <Note strong>{offline}</Note>}{demo && <Note>This is a demo lane. Nobody will deliver this and no money will move.</Note>}</Screen>;
}
