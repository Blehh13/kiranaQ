import { ArrowUp, ChevronDown, ChevronRight, Mic, Trash2 } from "@/components/icons";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius } from "@kiranaq/design-system";
import { SpeakBox } from "@/components/speak";
import { Button, confirm, Empty, IconButton, Input, Note, Screen, Sheet, T, tap } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
import { askLocally } from "@/lib/munshi-local";
import { useTheme } from "@/lib/theme";
import type { Msg } from "@/lib/types";
interface Said { id: string; role: "user" | "assistant"; text: string; here: boolean; trace: Msg["trace"] }
interface Talk { conversationId: string | null; said: Said[] }
const ASK = { shop: ["Which orders are at risk?", "What is running low in my shop?", "Why did the last rider get that trip?", "What do I owe my neighbours?"], rider: ["Where is my next order going?", "Why did I get this trip?"], customer: ["Where is my order?"] }, tool = (t: string) => t.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
/** With internet, the server answers. Without it, this phone answers from its own records with fixed rules. Either way, nothing changes without a tap. */
export default function Munshi() {
  const { c } = useTheme(), { core, data, laneId, shopId, mode, online } = useApp(), [talk, setTalk] = useState<Talk>({ conversationId: null, said: [] }), [text, setText] = useState(""), [mic, setMic] = useState(false), [heard, setHeard] = useState(""), end = useRef<ComponentRef<typeof ScrollView>>(null), pad = useSafeAreaInsets(), key = laneId ?? "none";
  useEffect(() => { void core.recall<Talk>("munshi", key).then((t) => { if (t) setTalk(t); }); }, [core, key]);
  const keep = (f: (t: Talk) => Talk) => setTalk((t) => { const n = f(t), v = { ...n, said: n.said.slice(-60) }; void core.remember("munshi", key, v); return v; }), put = (m: Said, conversationId?: string) => keep((t) => ({ conversationId: conversationId ?? t.conversationId, said: [...t.said, m] })), from = (m: Msg): Said => ({ id: m.id, role: "assistant", text: m.content, here: false, trace: m.trace });
  const ask = useDo(async (q: string) => {
    put({ id: `q${Date.now()}`, role: "user", text: q, here: false, trace: [] }); setText("");
    const local = async () => { if (!data) throw new Error("Connect to the internet once, so this phone has something to look at."); const r = await askLocally(q, data, core.node, shopId); put({ id: `a${Date.now()}`, role: "assistant", text: r.text, here: true, trace: r.trace.map((t) => ({ id: null, tool: t.tool, input: t.input, output: t.output, ok: t.ok, error: t.error ?? null, ms: t.ms, needsConfirmation: false })) }); };
    if (!online || !laneId) return local();
    try { const r = await core.call("ai.chat", { body: { laneId, conversationId: talk.conversationId ?? undefined, message: q } }); put(from(r.message), r.conversationId); } catch (e) { if ((e as Error).name === "OfflineError") return local(); if ((e as { code?: string }).code === "not_found" && talk.conversationId) keep((t) => ({ ...t, conversationId: null })); throw e; }
  }), yes = useDo(async (x: { id: string; msg: string }) => { const r = await core.call("ai.confirm", { id: x.id }); keep((t) => ({ ...t, said: [...t.said.map((m) => (m.id === x.msg ? { ...m, trace: m.trace.map((y) => (y.id === x.id ? { ...y, needsConfirmation: false } : y)) } : m)), from(r.message)] })); await core.sync(); });
  const send = (q: string) => { const t = q.trim(); if (t && !ask.isPending) ask.mutate(t); };
  return <Screen title="Munshi" sub={online ? "Looks things up with your own permissions" : "No internet. Answering from this phone."} back scroll={false} right={talk.said.length ? <IconButton icon={Trash2} label="Clear this conversation" onPress={() => void confirm("Clear this conversation?", "It is removed from this phone.", "Clear").then((y) => { if (y) keep(() => ({ conversationId: null, said: [] })); })} /> : undefined}><KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
    <ScrollView ref={end} style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 18 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => end.current?.scrollToEnd({ animated: false })}>
      {!talk.said.length && <><Empty title="Ask about your work">For example:</Empty><View style={{ gap: 8 }}>{ASK[mode].map((q) => <Button key={q} small look="outline" onPress={() => send(q)}>{q}</Button>)}</View></>}
      {talk.said.map((m) => m.role === "user" ? <View key={m.id} style={{ alignSelf: "flex-end", maxWidth: "86%", backgroundColor: c.inverse, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 10 }}><T color={c.onInverse}>{m.text}</T></View> : <View key={m.id} style={{ gap: 10 }}><T>{m.text}</T>{m.trace.filter((t) => t.needsConfirmation && t.id).map((t) => <View key={t.id} style={{ borderWidth: 2, borderColor: c.ink, borderRadius: radius.control, padding: 12, gap: 10 }}><T size="small" weight="medium">Munshi wants to {tool(t.tool)}. Nothing happens until you agree.</T><Button small look="accent" busy={yes.isPending} onPress={() => yes.mutate({ id: t.id!, msg: m.id })}>Yes, do it</Button></View>)}<Trace m={m} /></View>)}
      {ask.isPending && <T muted live>Looking it up</T>}</ScrollView>
    <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingHorizontal: 12, paddingTop: 10, paddingBottom: pad.bottom + 10, gap: 6 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ flex: 1 }}><Input label="Ask Munshi" value={text} onChangeText={setText} placeholder="Ask in any language" maxLength={1000} returnKeyType="send" onSubmitEditing={() => send(text)} /></View><IconButton icon={Mic} label="Speak" onPress={() => { setHeard(""); setMic(true); }} /><IconButton icon={ArrowUp} label="Send" disabled={!text.trim() || ask.isPending} onPress={() => send(text)} /></View><T size="tiny" muted center>Munshi can be wrong. Stock, money and trips change only when you say so.</T></View></KeyboardAvoidingView>
    <Sheet open={mic} onClose={() => setMic(false)} title="Ask aloud" foot={<Button look="accent" disabled={!heard.trim()} onPress={() => { setMic(false); send(heard); }}>Ask</Button>}><SpeakBox label="Your question" value={heard} onChange={(t) => setHeard(t)} placeholder="What do I owe Lakshmi?" /></Sheet></Screen>;
}
function Trace({ m }: { m: Said }) {
  const { c } = useTheme(), [open, setOpen] = useState(false), Icon = open ? ChevronDown : ChevronRight; if (!m.trace.length) return m.here ? <T size="tiny" muted>Answered on this phone</T> : null;
  return <View><Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => { tap(); setOpen(!open); }} style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 }}><Icon size={15} color={c.muted} /><T size="small" muted>Where this came from</T></Pressable>{open && <View style={{ gap: 10 }}>{m.here && <Note>Answered on this phone, from its own records.</Note>}{m.trace.map((t, i) => <View key={i} style={{ backgroundColor: c.sunken, borderRadius: radius.control, padding: 12 }}><T size="small" weight="medium">{tool(t.tool)}{t.ok ? "" : ` did not work: ${t.error}`}</T><T size="tiny" muted lines={30}>{JSON.stringify({ asked: t.input, answered: t.output }, null, 1)}</T></View>)}</View>}</View>;
}
