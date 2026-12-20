import { proofMessage, verifyEs256 } from "@kiranaq/shared";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Copy, ImageUp, Minus, ShieldCheck, X } from "@/components/icons";
import { useState } from "react";
import { Image, View } from "react-native";
import { Qr } from "@/components/qr";
import { toast } from "@/components/toast";
import { Badge, Button, Card, Field, Input, List, Load, Note, Row, Screen, Section, Status, T } from "@/components/ui";
import { useApi, useApp, useDo } from "@/lib/app";
import { findShot } from "@/lib/capture";
import { dayTime, KEY_LABEL, KEY_NOTE } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { Proof } from "@/lib/types";
const HEAD = { verified: "This proof checks out", flagged: "Signed, but worth a look", invalid: "This proof does not verify" }, FROM: Record<string, string> = { submission: "When it arrived", app: "In the app", public_page: "Public page" };
export default function ProofScreen() { const { id } = useLocalSearchParams<{ id: string }>(), q = useApi("proofs.get", { id }); return <Screen title="Delivery proof" back><Load q={q} empty={q.error && q.error.name !== "OfflineError" ? <Public id={id} /> : undefined}>{(p) => <Full p={p} again={() => void q.refetch()} />}</Load></Screen>; }
function Checks({ checks }: { checks: Proof["checks"] }) { const { c } = useTheme(); return <List>{checks.map((k, i) => { const I = k.ok === null ? Minus : k.ok ? Check : X; return <Row key={k.id} first={!i} title={<View style={{ flexDirection: "row", gap: 12 }}><I size={18} color={k.ok === null ? c.faint : c.ink} accessibilityLabel={k.ok === null ? "Not captured" : k.ok ? "Passed" : "Failed"} /><T style={{ flex: 1 }} weight={k.ok === false ? "semi" : "regular"}>{k.detail}</T></View>} />; })}</List>; }
/** For someone who scanned the code but is not on this order. No names, addresses or positions. */
function Public({ id }: { id: string }) { const q = useApi("proofs.verify", { id }); return <Load q={q}>{(p) => <View style={{ gap: 16 }}><T size="h2">{HEAD[p.status]}</T><View style={{ flexDirection: "row", gap: 6 }}><Status s={p.status} />{p.simulated && <Badge tone="accent">Simulated</Badge>}</View><T muted>Order {p.orderCode} on {p.laneName}, captured {dayTime(p.capturedAt)}.</T><Checks checks={p.checks} /><Note>{KEY_NOTE[p.keyBacking]!}</Note></View>}</Load>; }
function Full({ p, again }: { p: Proof; again: () => void }) {
  const { me, mode } = useApp(), [own, setOwn] = useState<boolean | null>(null), full = p.bundle.gps !== null || p.checks.some((c) => c.id === "distance" && c.ok === null);
  const fact = (k: string, v: string, long?: boolean) => <View key={k} style={{ paddingVertical: 8 }}><T size="small" muted>{k}</T><T size={long ? "tiny" : "small"}>{v}</T></View>;
  return <><T size="h2">{HEAD[p.status]}</T><T muted>Order {p.orderCode}, delivered by {p.riderName}</T><View style={{ flexDirection: "row", gap: 6, marginVertical: 12 }}><Status s={p.status} />{p.simulated && <Badge tone="accent">Simulated</Badge>}</View><Checks checks={p.checks} />
    <View style={{ height: 12 }} /><Button small look="outline" icon={ShieldCheck} disabled={!full} onPress={() => setOwn(verifyEs256(proofMessage(p.bundle), p.signature, p.publicKey))}>Check the signature on this phone</Button>{!full && <T size="small" muted style={{ marginTop: 6 }}>The position is hidden from you, so only the people on this order can do this check.</T>}{own !== null && <T weight="medium" live style={{ marginTop: 8 }}>{own ? "This phone worked it out too. The signature is valid." : "The signature is not valid."}</T>}
    <Section title="Let anyone check it"><Card style={{ gap: 12 }}><Qr value={p.verifyUrl} size={190} label="Code that opens the public check" /><T size="small" muted center>Scanning this opens a public page. It shows no names, addresses or positions.</T><Button small look="ghost" icon={Copy} onPress={() => void Clipboard.setStringAsync(p.verifyUrl).then(() => toast("Link copied"))}>Copy the link</Button></Card></Section>
    <Section title="Photo"><Photo p={p} mine={me?.riderId === p.bundle.rider_id} again={again} /></Section>
    {p.disputes.map((d) => <Section key={d.id} title="A problem was reported" right={<Status s={d.status === "open" ? "disputed" : "resolved"} />}><Card><T>“{d.reason}”</T><T size="tiny" muted style={{ marginTop: 4 }}>{dayTime(d.createdAt)}</T>{d.resolution && <T size="small" style={{ marginTop: 10 }}>The shop&apos;s answer: {d.resolution}</T>}{!d.resolution && mode === "shop" && <Answer id={d.id} again={again} />}</Card></Section>)}
    <Section title="The signed record"><Card>{fact("Captured", dayTime(p.capturedAt))}{fact("Received by the server", dayTime(p.receivedAt))}{fact("Position", p.bundle.gps ? `${p.bundle.gps.latitude}, ${p.bundle.gps.longitude}, within ${Math.round(p.bundle.gps.accuracy)} m` : "Hidden or not captured")}{fact("Key", KEY_LABEL[p.keyBacking]!)}{fact("SHA-256", p.bundleHash, true)}{fact("Signature", p.signature, true)}{fact("App", p.bundle.app_build)}</Card><Note>{KEY_NOTE[p.keyBacking]!}</Note></Section>
    <Section title="Every check so far"><List>{p.history.map((h, i) => <Row key={i} first={!i} title={FROM[h.source] ?? h.source} right={<T size="small" muted>{dayTime(h.at)}</T>} />)}</List></Section><Button look="ghost" onPress={() => router.push(`/order/${p.orderId}`)}>Open the order</Button></>;
}
function Photo({ p, mine, again }: { p: Proof; mine: boolean; again: () => void }) {
  const { core } = useApp(), { c } = useTheme(), sha = p.bundle.photo_sha256, here = sha && mine ? findShot(sha) : null, shared = useApi("proofs.photo", { id: p.id }, { enabled: p.photoShared }), share = useDo(async () => core.call("proofs.addPhoto", { id: p.id, body: { base64: await here!.base64() } }), { done: "Shared. It matches the signed fingerprint.", then: again }), uri = shared.data ? `data:image/jpeg;base64,${shared.data.base64}` : (here?.uri ?? null);
  if (!sha) return <T muted>No photo was taken for this delivery.</T>;
  return <View style={{ gap: 12 }}>{uri && <Image source={{ uri }} accessibilityLabel="The delivery at the door" resizeMode="contain" style={{ width: "100%", height: 320, borderRadius: 12, backgroundColor: c.sunken }} />}<T size="small" muted>{p.photoShared ? "Shared by the rider. It matches the fingerprint that was signed at the door." : here ? "This photo is only on your phone. The shop and the customer see it if you share it." : "A photo was taken and its fingerprint signed. The picture stays on the rider's phone unless they share it."}</T>{here && !p.photoShared && <Button look="outline" icon={ImageUp} busy={share.isPending} onPress={() => share.mutate()}>Share the photo with the shop and customer</Button>}</View>;
}
function Answer({ id, again }: { id: string; again: () => void }) {
  const { core } = useApp(), [t, set] = useState(""), go = useDo((accept: boolean) => core.call("proofs.resolveDispute", { id, body: { accept, resolution: t.trim() } }), { done: "The customer has been told", then: again }), off = t.trim().length < 3;
  return <View style={{ marginTop: 14 }}><Field label="Your answer"><Input label="Your answer" value={t} onChangeText={set} multiline maxLength={500} placeholder="What you found and what you will do" /></Field><View style={{ gap: 8 }}><Button small disabled={off} busy={go.isPending} onPress={() => go.mutate(true)}>The customer is right</Button><Button small look="outline" disabled={off} busy={go.isPending} onPress={() => go.mutate(false)}>The delivery was correct</Button></View></View>;
}
