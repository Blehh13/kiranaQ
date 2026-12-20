import { Mic, Square } from "@/components/icons";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useApp } from "@/lib/app";
import { useTheme } from "@/lib/theme";
import { canListen, listen, type SpeakLang } from "@/lib/voice";
import { toast } from "./toast";
import { Input, Segmented, T, tap } from "./ui";
export const LANGS = [{ id: "en", label: "English" }, { id: "hi", label: "हिन्दी" }, { id: "kn", label: "ಕನ್ನಡ" }] as const;
/** Say it or type it. Both end as plain text that the person can correct before anything reads it. */
export function SpeakBox({ value, onChange, placeholder, label }: { value: string; onChange: (t: string, spoken: boolean) => void; placeholder: string; label: string }) {
  const { c } = useTheme(), { me, online } = useApp(), [lang, setLang] = useState<SpeakLang>((me?.user.language as SpeakLang) ?? "en"), [on, setOn] = useState(false), [part, setPart] = useState(""), run = useRef<Awaited<ReturnType<typeof listen>> | null>(null), can = canListen();
  useEffect(() => () => run.current?.cancel(), []);
  const go = async () => { tap(); if (on) return run.current?.finish(); setPart(""); try { setOn(true); run.current = await listen(lang, !online || can.onDevice, setPart); const h = await run.current.done; onChange(h.text, true); } catch (e) { toast((e as Error).message, true); } finally { setOn(false); setPart(""); run.current = null; } };
  return <View style={{ gap: 12 }}><Segmented label="Language you will speak" value={lang} onChange={setLang} options={LANGS} />
    <Pressable accessibilityRole="button" accessibilityLabel={on ? "Stop listening" : "Speak"} accessibilityState={{ busy: on, disabled: !can.any }} disabled={!can.any} onPress={() => void go()} style={({ pressed }) => ({ alignSelf: "center", width: 112, height: 112, borderRadius: 56, alignItems: "center", justifyContent: "center", backgroundColor: c.accent, opacity: !can.any ? 0.4 : pressed ? 0.85 : 1, borderWidth: on ? 6 : 0, borderColor: c.ink, marginVertical: 8 })}>{on ? <Square size={34} color={c.onAccent} fill={c.onAccent} /> : <Mic size={42} color={c.onAccent} />}</Pressable>
    <T center muted={!part} live>{on ? part || "Listening. Speak now." : can.any ? "Tap and speak" : "This phone cannot listen. Type instead."}</T><Input label={label} value={value} onChangeText={(t) => onChange(t, false)} placeholder={placeholder} multiline maxLength={1500} /><T size="tiny" muted>{can.onDevice ? "Speech is turned into text on this phone." : "Android's speech service turns speech into text and may use Google's servers."}</T></View>;
}
