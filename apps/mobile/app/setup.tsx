import type { LatLng } from "@kiranaq/shared";
import { router } from "expo-router";
import { useState } from "react";
import { PlaceField } from "@/components/place";
import { Button, Field, Input, Screen, Segmented } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
/** What each part needs before it can join a lane: a shop, or a rider's vehicle. */
export default function Setup() { const { mode } = useApp(); return mode === "rider" ? <Rider /> : <Shop />; }
function Shop() {
  const { core, me } = useApp(), [name, setName] = useState(""), [owner, setOwner] = useState(me?.user.name ?? ""), [address, setAddress] = useState(""), [upi, setUpi] = useState(""), [phone, setPhone] = useState(""), [at, setAt] = useState<LatLng | null>(null);
  const go = useDo(async () => { const shop = await core.call("shops.create", { body: { name: name.trim(), ownerName: owner.trim(), address: address.trim(), upiId: upi.trim() || undefined, phone: phone.trim() || undefined, lat: at!.lat, lng: at!.lng } }); await core.adopt(await core.call("auth.me")); return shop; }, { done: (s) => `${s.name} is set up`, then: () => router.replace("/join") });
  return <Screen title="Your shop" sub="Neighbours and customers on your lane will see this." refresh={false} foot={<Button look="accent" busy={go.isPending} disabled={name.trim().length < 2 || owner.trim().length < 2 || address.trim().length < 3 || !at} onPress={() => go.mutate()}>Save my shop</Button>}>
    <Field label="Shop name"><Input label="Shop name" value={name} onChangeText={setName} maxLength={80} /></Field><Field label="Owner's name"><Input label="Owner's name" value={owner} onChangeText={setOwner} maxLength={80} /></Field><Field label="Address"><Input label="Address" value={address} onChangeText={setAddress} maxLength={300} autoComplete="street-address" /></Field>
    <PlaceField label="Where the shop is" value={at} onChange={setAt} hint="Stand at the shop and tap the button." /><Field label="UPI ID (optional)" hint="Customers and neighbours pay you here directly. KiranaQ never holds money."><Input label="UPI ID" value={upi} onChangeText={setUpi} autoCapitalize="none" placeholder="name@bank" /></Field><Field label="Phone (optional)"><Input label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} /></Field></Screen>;
}
function Rider() {
  const { core } = useApp(), [vehicle, setVehicle] = useState<"bike" | "scooter" | "bicycle" | "foot">("bike"), [phone, setPhone] = useState(""), go = useDo(async () => core.adopt(await core.call("riders.register", { body: { vehicle, phone: phone.trim() || undefined } })), { then: () => router.replace("/") });
  return <Screen title="How you ride" refresh={false} foot={<Button look="accent" busy={go.isPending} onPress={() => go.mutate()}>Continue</Button>}><Field label="Vehicle"><Segmented label="Vehicle" value={vehicle} onChange={setVehicle} options={[{ id: "bike", label: "Bike" }, { id: "scooter", label: "Scooter" }, { id: "bicycle", label: "Cycle" }, { id: "foot", label: "On foot" }]} /></Field><Field label="Phone (optional)" hint="The shops on your lane can call you."><Input label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} /></Field></Screen>;
}
