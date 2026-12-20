import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { Camera, Check, KeyRound, LoaderCircle, MapPin, Minus, RotateCcw, Smartphone } from "@/components/icons";
import { useEffect, useRef, useState } from "react";
import { Image, Linking, View } from "react-native";
import { radius } from "@kiranaq/design-system";
import { toast } from "@/components/toast";
import { Button, Empty, List, Note, Row, Screen, T } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { keepShot, motionTrace, whereAmI, type Shot } from "@/lib/capture";
import { KEY_LABEL, qty } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { Stop, Trip } from "@/lib/types";
/** At the door: a photo, the position and a moment of movement, signed together by this phone's key. */
export default function Deliver() { const { stop } = useLocalSearchParams<{ stop: string }>(), { data } = useApp(), t = data?.trips.find((x) => x.stops.some((s) => s.id === stop)), s = t?.stops.find((x) => x.id === stop); return t && s && !s.doneAt ? <Door t={t} s={s} /> : <Screen title="Hand over" back><Empty title="This delivery is already done" /></Screen>; }
function Door({ t, s }: { t: Trip; s: Stop }) {
  const { c } = useTheme(), { core, data, backing } = useApp(), [ok, ask] = useCameraPermissions(), cam = useRef<CameraView>(null), [shot, setShot] = useState<Shot | null>(null), [gps, setGps] = useState<Awaited<ReturnType<typeof whereAmI>> | "wait">("wait"), demo = data?.lane?.isDemo;
  useEffect(() => { void whereAmI().then(setGps, () => setGps(null)); }, []);
  const snap = useDo(async () => { const p = await cam.current!.takePictureAsync({ quality: 0.9, shutterSound: false }); if (!p) throw new Error("The camera did not take a picture. Try again."); return keepShot(p.uri, p.width, p.height); }, { then: setShot });
  const sign = useDo(async () => core.deliver(t, s, { gps: gps === "wait" ? null : gps, photoSha: shot?.sha ?? null, motionSha: await motionTrace() }), { then: (r) => { if (r.status === "refused") return toast(r.message, true); toast(r.status === "saved" ? "Delivered. The proof is signed and will be sent later." : "Delivered. The proof is signed."); const left = t.stops.filter((x) => !x.doneAt && x.id !== s.id).length; if (left) router.back(); else router.dismissTo("/rider"); } });
  return <Screen title={`Hand over to ${s.title}`} sub={s.address} back refresh={false} foot={<><Button look="accent" icon={KeyRound} busy={sign.isPending} disabled={gps === "wait"} onPress={() => sign.mutate()}>{sign.isPending ? "Signing. Hold the phone." : shot ? "Delivered" : "Delivered, without a photo"}</Button></>}>
    {shot ? <Image source={{ uri: shot.uri }} accessibilityLabel="The photo you took" resizeMode="cover" style={{ height: 300, borderRadius: radius.card, backgroundColor: c.sunken }} /> : ok?.granted ? <View style={{ height: 300, borderRadius: radius.card, overflow: "hidden", backgroundColor: "#000" }}><CameraView ref={cam} style={{ flex: 1 }} facing="back" /></View> : <Empty title="A photo makes the proof stronger" action={<Button small look="outline" icon={Camera} onPress={() => void (ok?.canAskAgain === false ? Linking.openSettings() : ask())}>{ok?.canAskAgain === false ? "Open phone settings" : "Allow the camera"}</Button>}>It stays on your phone unless you share it.</Empty>}
    <View style={{ height: 10 }} />{shot ? <Button small look="ghost" icon={RotateCcw} onPress={() => setShot(null)}>Take it again</Button> : ok?.granted && <Button look="solid" icon={Camera} busy={snap.isPending} onPress={() => snap.mutate()}>Take the photo</Button>}<T size="small" muted center style={{ marginTop: 6 }}>Show the bag at the door. Keep faces out of the picture.</T>
    <View style={{ height: 18 }} /><List><Row first icon={gps === "wait" ? LoaderCircle : gps ? MapPin : Minus} title={gps === "wait" ? "Finding where you are" : gps ? "Position found" : "No position"} sub={gps === "wait" ? undefined : gps ? `Within ${gps.accuracy} m` : "The proof will say that it has none."} right={gps !== "wait" && gps ? <Check size={18} color={c.ink} /> : undefined} /><Row icon={Smartphone} title="Movement" sub="Two seconds, recorded as you sign" /><Row icon={KeyRound} title="Signed by this phone" sub={backing ? KEY_LABEL[backing] : "This phone needs the internet once, to register its key."} /></List>
    <View style={{ marginTop: 16 }}><T size="small" muted>Handing over {s.lines.map((l) => `${qty(l.qtyMilli, l.unit)} ${l.name}`).join(", ")}.</T></View>{demo && <Note>Demo lane. The record says it is simulated and uses the door&apos;s position, not yours.</Note>}</Screen>;
}
