import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LanePlan } from "@/components/lane-plan";
import { Button, List, Note, Row, Sheet, T } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { useTheme } from "@/lib/theme";
const SHOPS = [{ id: "a", name: "Sharma General", lat: 13.00312, lng: 77.57031 }, { id: "b", name: "Lakshmi Provisions", lat: 13.00398, lng: 77.57072 }, { id: "c", name: "Ganesh Fruits", lat: 13.00255, lng: 77.57118 }, { id: "d", name: "Anand Bakery", lat: 13.00421, lng: 77.56979 }], HOME = { id: "h", name: "Priya", lat: 13.00468, lng: 77.5718 };
export default function Welcome() {
  const { c } = useTheme(), { core, notice } = useApp(), [demo, setDemo] = useState<{ id: string; people: { key: string; name: string; role: string; shop: string | null }[] } | null>(null);
  const start = useDo(() => core.call("demo.start"), { then: (d) => setDemo({ id: d.sandboxId, people: d.personas }) }), enter = useDo((key: string) => core.demo(demo!.id, key), { then: () => { setDemo(null); router.replace("/"); } });
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg, padding: 24, justifyContent: "space-between" }}><View><T weight="semi">KiranaQ</T><T size="title" style={{ marginTop: 20, fontSize: 38, lineHeight: 42, letterSpacing: -1.4 }}>Four kiranas. One phone. A 10-minute store.</T><T muted style={{ marginTop: 14 }}>Neighbouring shops fill each other&apos;s orders and share riders. It keeps working when the internet does not.</T></View>
    <LanePlan height={230} label="Four shops and one home in a lane, with the rider's route between them" shops={SHOPS} drops={[HOME]} routes={[{ id: "r", points: [SHOPS[2]!, SHOPS[0]!, SHOPS[1]!, HOME] }]} />
    <View style={{ gap: 10 }}>{notice && <Note strong>{notice}</Note>}<Button look="accent" onPress={() => router.push("/register")}>Create an account</Button><Button look="outline" onPress={() => router.push("/login")}>Sign in</Button><Button look="ghost" busy={start.isPending} onPress={() => start.mutate()}>Try a demo lane</Button></View>
    <Sheet open={!!demo} onClose={() => setDemo(null)} title="Who do you want to be?" sub="This lane is made up and yours alone. No money, goods or people are real."><List>{demo?.people.map((p, i) => <Row key={p.key} first={!i} title={p.name} sub={p.shop ?? (p.role === "rider" ? "Rider" : "Customer")} onPress={() => { if (!enter.isPending) enter.mutate(p.key); }} />)}</List></Sheet></SafeAreaView>;
}
