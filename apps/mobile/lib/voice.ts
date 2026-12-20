import type { SpeechEvent } from "./native";
import * as Speech from "expo-speech";
import { PermissionsAndroid, Platform } from "react-native";
import { native } from "./native";

/* Speech to text and text to speech, both by the phone itself. Understanding the words is a separate step, in ai-core. */
export type SpeakLang = "en" | "hi" | "kn"; export const BCP: Record<SpeakLang, string> = { en: "en-IN", hi: "hi-IN", kn: "kn-IN" };
export const canListen = () => { try { return native?.speechAvailable() ?? { any: false, onDevice: false }; } catch { return { any: false, onDevice: false }; } };
const WHY = { nothing: "I did not hear anything. Try again, a little closer.", network: "This phone needs the internet for that language. Install it under Android's speech settings to use it offline, or type instead.", permission: "Allow the microphone first.", language: "This phone cannot listen in that language yet. Add it in Android's speech settings, or type instead.", other: "The phone's speech service stopped. Try again, or type instead." };
export interface Heard { text: string; onDevice: boolean }
/** Listens until the person stops talking. `offline` asks for the on-device recogniser. */
export async function listen(lang: SpeakLang, offline: boolean, onPartial: (t: string) => void): Promise<{ done: Promise<Heard>; finish(): void; cancel(): void }> {
  if (!native) throw new Error("This phone cannot listen. Type instead.");
  if (Platform.OS === "android" && (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO!)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error(WHY.permission);
  let sub: { remove(): void } | null = null; const done = new Promise<Heard>((ok, no) => { sub = native!.addListener("onSpeech", (e: SpeechEvent) => { if (e.type === "partial" && e.text) onPartial(e.text); if (e.type === "final") { if (e.text) ok({ text: e.text, onDevice: !!e.onDevice }); else no(new Error(WHY.nothing)); } if (e.type === "error") no(new Error(WHY[e.reason ?? "other"])); }); }).finally(() => sub?.remove());
  await native.startListening(BCP[lang], offline); return { done, finish: () => void native!.finishListening(), cancel: () => { sub?.remove(); void native!.cancelListening(); } };
}
export const say = (text: string, lang: SpeakLang) => { void Speech.stop(); Speech.speak(text, { language: BCP[lang], rate: 0.95 }); };
export const hush = () => void Speech.stop();
