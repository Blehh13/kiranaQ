import { router } from "expo-router";
import { Bell, BookOpen, HandCoins, Map, MessageCircle, QrCode, Settings, Store } from "@/components/icons";
import { useState } from "react";
import { Qr } from "@/components/qr";
import { List, Load, Row, Screen, Sheet, T } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
import { dayTime, plural } from "@/lib/format";
export default function More() {
  const { me, shopId, data, laneId } = useApp(), [qr, setQr] = useState(false), shop = me!.shops.find((s) => s.id === shopId), code = useApi("shops.qr", { id: shopId! }, { enabled: qr }), sign = data?.ledger.filter((e) => e.needsMySignature).length ?? 0;
  return <Screen title="More" tabs><List><Row first icon={BookOpen} title="Ledger" sub={sign ? `${plural(sign, "entry", "entries")} to sign` : "What you owe, and what you are owed"} onPress={() => router.push("/ledger")} /><Row icon={HandCoins} title="Settlements" sub="One transfer per neighbour, each night" onPress={() => router.push("/settlements")} /><Row icon={Map} title="My lane" sub={me!.lanes.find((l) => l.id === laneId)?.name} onPress={() => router.push("/lane")} /><Row icon={MessageCircle} title="Munshi" sub="Ask about orders, stock and money" onPress={() => router.push("/munshi")} /></List>
    <T size="h3" style={{ marginTop: 28, marginBottom: 8 }}>This shop</T><List><Row first icon={Store} title="Shop details and hours" sub={shop?.verification === "verified" ? "Verified" : "Not verified yet"} onPress={() => router.push("/myshop")} /><Row icon={QrCode} title="Shop code" sub="A lane admin scans this to add your shop" onPress={() => setQr(true)} /><Row icon={Bell} title="Notices" onPress={() => router.push("/notices")} /><Row icon={Settings} title="Settings" onPress={() => router.push("/settings")} /></List>
    <Sheet open={qr} onClose={() => setQr(false)} title={shop?.name ?? "Shop code"} sub="Signed by KiranaQ. It holds no personal details."><Load q={code}>{(v) => <><Qr value={v.code} label="Your shop's signed code" /><T size="small" muted center style={{ marginTop: 12 }}>Works until {dayTime(v.expiresAt)}</T></>}</Load></Sheet></Screen>;
}
