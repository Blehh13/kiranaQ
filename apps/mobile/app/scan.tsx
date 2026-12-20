import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { Flashlight, X } from "@/components/icons";
import { useRef, useState } from "react";
import { Linking, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Empty, IconButton, Input, Screen, T, tap } from "@/components/ui";
/** Barcodes on packets, and the signed QR codes of lanes, shops and proofs. */
export default function Scan() {
  const { for: want } = useLocalSearchParams<{ for: "barcode" | "invite" | "shop" | "bill" }>(), [ok, ask] = useCameraPermissions(), [torch, setTorch] = useState(false), [typed, setTyped] = useState(""), done = useRef(false), qr = want === "invite" || want === "shop";
  const take = (raw: string) => { if (done.current) return; const proof = raw.match(/\/verify\/([0-9a-f-]{36})/); if (qr && !/KQ1\./.test(raw) && !proof) return; done.current = true; tap(); if (proof) return router.replace(`/proof/${proof[1]}`); router.dismissTo({ pathname: want === "invite" ? "/join" : want === "shop" ? "/lane" : want === "bill" ? "/bill" : "/item/new", params: { code: raw.trim() } }); };
  if (!ok) return null;
  if (!ok.granted) return <Screen title="Scan" back refresh={false}><Empty title="KiranaQ needs the camera to scan" action={<Button look="accent" onPress={() => void (ok.canAskAgain ? ask() : Linking.openSettings())}>{ok.canAskAgain ? "Allow the camera" : "Open phone settings"}</Button>}>Nothing is recorded while scanning. You can also type the code.</Empty><Input label="Type the code" placeholder={qr ? "Invitation code" : "Barcode number"} value={typed} onChangeText={setTyped} /><View style={{ height: 12 }} /><Button look="outline" disabled={typed.trim().length < 8} onPress={() => take(typed)}>Use this code</Button></Screen>;
  return <View style={{ flex: 1, backgroundColor: "#000" }}><CameraView style={{ flex: 1 }} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: qr ? ["qr"] : ["ean13", "ean8", "upc_a", "upc_e", "qr"] }} onBarcodeScanned={(r) => take(r.data)} /><SafeAreaView style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, justifyContent: "space-between" }} pointerEvents="box-none"><View style={{ flexDirection: "row", justifyContent: "space-between", padding: 12 }}><IconButton icon={X} label="Close" color="#FFFFFF" onPress={() => router.back()} /><IconButton icon={Flashlight} label={torch ? "Light off" : "Light on"} color={torch ? "#F5C400" : "#FFFFFF"} onPress={() => setTorch(!torch)} /></View>
    <View pointerEvents="none" style={{ alignSelf: "center", width: qr ? 240 : 290, height: qr ? 240 : 150, borderWidth: 3, borderColor: "#F5C400", borderRadius: 16 }} /><T center weight="medium" color="#FFFFFF" style={{ padding: 24 }}>{qr ? "Hold the QR code inside the frame" : "Hold the barcode inside the frame"}</T></SafeAreaView></View>;
}
