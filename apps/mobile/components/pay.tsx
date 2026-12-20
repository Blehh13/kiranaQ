import * as Clipboard from "expo-clipboard";
import { Copy } from "@/components/icons";
import { useState } from "react";
import { Linking, View } from "react-native";
import { rupees } from "@/lib/format";
import type { Intent } from "@/lib/types";
import { Qr } from "./qr";
import { toast } from "./toast";
import { Button, Field, Input, Note, Sheet, T } from "./ui";
/** Opening a UPI app proves nothing about payment, so the two steps stay apart. */
export function PaySheet({ intent, onClose, onPaid, busy, needRef, demo }: { intent: Intent | null; onClose: () => void; onPaid: (ref: string) => void; busy: boolean; needRef?: boolean; demo?: boolean }) {
  const [ref, setRef] = useState("");
  return <Sheet open={!!intent} onClose={onClose} title={intent ? `Pay ${rupees(intent.amountPaise)}` : ""} sub={intent ? `To ${intent.payeeName}. The money goes straight to the shop.` : undefined} foot={<Button look="solid" busy={busy} disabled={needRef && ref.trim().length < 4} onPress={() => onPaid(ref.trim())}>I have paid</Button>}>{intent && <View style={{ gap: 14 }}>
    <Button look="accent" onPress={() => void Linking.openURL(intent.uri).catch(() => toast("No UPI app was found. Scan the code with another phone, or copy the UPI ID.", true))}>Open my UPI app</Button><Qr value={intent.uri} size={200} label={`UPI code for ${intent.payeeName}`} /><Button small look="ghost" icon={Copy} onPress={() => void Clipboard.setStringAsync(intent.payeeUpi).then(() => toast("UPI ID copied"))}>{intent.payeeUpi}</Button>
    {demo && <Note>This UPI ID does not exist. No money can move in a demo lane.</Note>}<Field label={needRef ? "UPI reference number" : "UPI reference number (optional)"} hint="From your UPI app, after you pay. The shop still confirms that the money arrived."><Input label="UPI reference number" value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={40} /></Field><T size="small" muted>KiranaQ cannot see your bank. It marks this as paid only when the shop confirms.</T></View>}</Sheet>;
}
