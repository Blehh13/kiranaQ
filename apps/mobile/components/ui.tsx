import { isLoose, type Unit } from "@kiranaq/shared";
import { radius } from "@kiranaq/design-system";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CloudOff, Info, Minus, Plus, Radio, Search, X, type LucideIcon } from "@/components/icons";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Switch as RNSwitch, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "@/lib/app";
import { plural, qty } from "@/lib/format";
import { fonts, useTheme } from "@/lib/theme";

/* Text. Figures line up in columns because every size uses tabular numbers. */
type Size = "title" | "h2" | "h3" | "body" | "small" | "tiny"; const SIZE: Record<Size, TextStyle> = { title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.6 }, h2: { fontSize: 20, lineHeight: 26, letterSpacing: -0.3 }, h3: { fontSize: 17, lineHeight: 23 }, body: { fontSize: 16, lineHeight: 23 }, small: { fontSize: 14, lineHeight: 20 }, tiny: { fontSize: 12, lineHeight: 16 } };
export function T({ size = "body", weight, muted, color, center, style, children, lines, heading, live }: { size?: Size; weight?: keyof typeof fonts; muted?: boolean; color?: string; center?: boolean; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number; heading?: boolean; live?: boolean }) {
  const { c } = useTheme(), big = size === "title" || size === "h2" || size === "h3";
  return <Text numberOfLines={lines} accessibilityRole={heading || big ? "header" : undefined} accessibilityLiveRegion={live ? "polite" : undefined} style={[SIZE[size], { fontFamily: fonts[weight ?? (big ? "semi" : "regular")], color: color ?? (muted ? c.muted : c.ink), fontVariant: ["tabular-nums"], textAlign: center ? "center" : undefined }, style]}>{children}</Text>;
}
export const Gap = ({ h = 16 }: { h?: number }) => <View style={{ height: h }} />;
export const Line = () => { const { c } = useTheme(); return <View style={{ height: 1, backgroundColor: c.line }} />; };
export const tap = () => { if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => undefined); };

/* Screens */
export function Head({ title, sub, back, right }: { title: string; sub?: string; back?: boolean; right?: ReactNode }) {
  const { c } = useTheme();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: back ? 8 : 20, paddingTop: 8, paddingBottom: 12, backgroundColor: c.bg }}>
    {back && <IconButton icon={ChevronLeft} label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}
    <View style={{ flex: 1 }}><T size={back ? "h2" : "title"} lines={2}>{title}</T>{sub && <T size="small" muted>{sub}</T>}</View>{right}</View>;
}
/** One quiet line that says what the phone is doing about the missing internet. It never blocks the screen. */
export function OfflineBar() {
  const { c } = useTheme(), { online, queued, lane, phase, refused, data } = useApp(); if (phase !== "in") return null;
  const n = queued.length + (lane?.unsent ?? 0), text = refused.length ? `${plural(refused.length, "change")} could not be applied. Tap to see why.` : !online ? (lane?.hub ? `No internet. ${lane.iAmHub ? "This phone is" : `${lane.hub} is`} keeping the lane going, with ${plural(lane.shopsNear, "shop")} in range.` : lane ? `No internet. Looking for shops nearby, ${lane.shopsNear} of the ${lane.shopsNeeded} needed.` : data ? "No internet. Your work is saved on this phone." : "No internet.") : lane?.openWork ? "Back online. Saving what the lane did." : n ? `Sending ${plural(n, "change")}.` : null;
  if (!text) return null; const Icon = refused.length ? AlertTriangle : lane?.hub ? Radio : CloudOff;
  return <Pressable accessibilityRole="button" accessibilityHint="Opens sync details" onPress={() => router.push("/sync")} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 10, backgroundColor: refused.length ? c.accent : c.inverse }}><Icon size={16} color={refused.length ? c.onAccent : c.onInverse} /><T size="small" weight="medium" color={refused.length ? c.onAccent : c.onInverse} style={{ flex: 1 }} live>{text}</T></Pressable>;
}
export function Screen({ title, sub, back, right, children, foot, scroll = true, refresh = true, tabs }: { title: string; sub?: string; back?: boolean; right?: ReactNode; children: ReactNode; foot?: ReactNode; scroll?: boolean; refresh?: boolean; /** Inside a tab bar, which already clears the bottom edge. */ tabs?: boolean }) {
  const { c } = useTheme(), { core, syncing } = useApp(), [pulled, setPulled] = useState(false), pad = useSafeAreaInsets();
  const body = scroll ? <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 + (tabs || foot ? 0 : pad.bottom) }} keyboardShouldPersistTaps="handled" refreshControl={refresh ? <RefreshControl refreshing={pulled && syncing} onRefresh={() => { setPulled(true); void core.sync().finally(() => setPulled(false)); }} tintColor={c.ink} colors={[c.onAccent]} progressBackgroundColor={c.accent} /> : undefined}>{children}</ScrollView> : <View style={{ flex: 1 }}>{children}</View>;
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}><OfflineBar /><Head title={title} sub={sub} back={back} right={right} /><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">{body}{foot && <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 14 + (tabs ? 0 : pad.bottom), borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.bg, gap: 8 }}>{foot}</View>}</KeyboardAvoidingView></SafeAreaView>;
}

/* Controls. Nothing tappable is smaller than 44 points. */
type Look = "accent" | "solid" | "outline" | "ghost";
export function Button({ children, onPress, look = "solid", icon: Icon, busy, disabled, small, style, label }: { children: ReactNode; onPress: () => void; look?: Look; icon?: LucideIcon; busy?: boolean; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle>; label?: string }) {
  const { c } = useTheme(), ink = look === "accent" ? c.onAccent : look === "solid" ? c.onInverse : c.ink, off = disabled || busy;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={() => { tap(); onPress(); }} style={({ pressed }) => [{ minHeight: small ? 44 : 52, paddingHorizontal: small ? 14 : 18, borderRadius: radius.control, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: look === "accent" ? c.accent : look === "solid" ? c.inverse : pressed ? c.sunken : "transparent", borderWidth: look === "outline" ? 1 : 0, borderColor: c.lineStrong, opacity: off ? 0.45 : pressed ? 0.85 : 1 }, style]}>
    {busy ? <ActivityIndicator size="small" color={ink} /> : Icon && <Icon size={small ? 17 : 20} color={ink} />}<T size={small ? "small" : "body"} weight="medium" color={ink} style={{ flexShrink: 1 }} center>{children}</T></Pressable>;
}
export function IconButton({ icon: Icon, label, onPress, disabled, color }: { icon: LucideIcon; label: string; onPress: () => void; disabled?: boolean; color?: string }) {
  const { c } = useTheme(); return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={4} onPress={() => { tap(); onPress(); }} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: radius.control, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.sunken : "transparent", opacity: disabled ? 0.35 : 1 })}><Icon size={22} color={color ?? c.ink} /></Pressable>;
}
export function Switch({ label, sub, value, onChange, disabled }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme(); return <View style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 52 }}><View style={{ flex: 1 }}><T weight="medium">{label}</T>{sub && <T size="small" muted>{sub}</T>}</View><RNSwitch accessibilityLabel={label} value={value} disabled={disabled} onValueChange={(v) => { tap(); onChange(v); }} trackColor={{ false: c.lineStrong, true: c.accent }} thumbColor={value ? "#0B0B0B" : "#FFFFFF"} {...(Platform.OS === "web" ? { activeThumbColor: "#0B0B0B" } : {})} /></View>;
}
export function Segmented<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: readonly { id: V; label: string }[]; label: string }) {
  const { c } = useTheme(); return <View accessibilityRole="tablist" accessibilityLabel={label} style={{ flexDirection: "row", backgroundColor: c.sunken, borderRadius: radius.control, padding: 3, borderWidth: 1, borderColor: c.line }}>{options.map((o) => { const on = o.id === value; return <Pressable key={o.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { tap(); onChange(o.id); }} style={{ flex: 1, minHeight: 40, borderRadius: radius.control - 3, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, backgroundColor: on ? c.inverse : "transparent" }}><T size="small" weight="medium" color={on ? c.onInverse : c.muted} lines={1}>{o.label}</T></Pressable>; })}</View>;
}
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) { return <View style={{ marginBottom: 16 }}><T size="small" weight="medium" style={{ marginBottom: 6 }}>{label}</T>{children}{error ? <T size="small" weight="medium" style={{ marginTop: 4 }} live>{error}</T> : hint ? <T size="small" muted style={{ marginTop: 4 }}>{hint}</T> : null}</View>; }
export function Input({ icon: Icon, style, label, ...p }: TextInputProps & { icon?: LucideIcon; label: string }) {
  const { c } = useTheme(), [on, set] = useState(false);
  return <View style={{ flexDirection: "row", alignItems: p.multiline ? "flex-start" : "center", gap: 10, minHeight: 50, borderWidth: on ? 2 : 1, margin: on ? 0 : 1, borderColor: on ? c.ink : c.lineStrong, borderRadius: radius.control, paddingHorizontal: 14, backgroundColor: c.bg }}>{Icon && <Icon size={18} color={c.muted} />}<TextInput accessibilityLabel={label} placeholderTextColor={c.faint} cursorColor={c.ink} selectionColor={c.accent} {...p} onFocus={(e) => { set(true); p.onFocus?.(e); }} onBlur={(e) => { set(false); p.onBlur?.(e); }} style={[{ flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.ink, paddingVertical: 12, minHeight: p.multiline ? 88 : 46, textAlignVertical: p.multiline ? "top" : "center" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as unknown as TextStyle) : null, style]} /></View>;
}
export const SearchInput = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <Input icon={Search} label={label} placeholder={label} value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none" returnKeyType="search" />;
export const stepOf = (u: Unit) => (isLoose(u) ? 250 : 1000);
export function Stepper({ q, unit, onChange, min = 0, name }: { q: number; unit: Unit; onChange: (q: number) => void; min?: number; name: string }) {
  const { c } = useTheme(), s = stepOf(unit); return <View accessibilityLabel={`${name}, ${qty(q, unit)}`} style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: c.lineStrong, borderRadius: radius.control }}><IconButton icon={Minus} label={`Less ${name}`} disabled={q <= min} onPress={() => onChange(Math.max(min, q - s))} /><T size="small" weight="medium" center style={{ minWidth: 58 }}>{qty(q, unit)}</T><IconButton icon={Plus} label={`More ${name}`} onPress={() => onChange(q + s)} /></View>;
}

/* Surfaces */
export function Card({ children, style, pad = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: boolean }) { const { c } = useTheme(); return <View style={[{ backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: radius.card, padding: pad ? 16 : 0, overflow: "hidden" }, style]}>{children}</View>; }
export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) { return <View style={{ marginTop: 28 }}><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 36, marginBottom: 8 }}><T size="h3">{title}</T>{right}</View>{children}</View>; }
export function Row({ title, sub, right, onPress, icon: Icon, first, children }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onPress?: () => void; icon?: LucideIcon; first?: boolean; children?: ReactNode }) {
  const { c } = useTheme();
  const body = <><View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>{Icon && <Icon size={20} color={c.ink} />}<View style={{ flex: 1 }}>{typeof title === "string" ? <T weight="medium" lines={2}>{title}</T> : title}{typeof sub === "string" ? <T size="small" muted>{sub}</T> : sub}</View>{typeof right === "string" ? <T weight="medium">{right}</T> : right}{onPress && <ChevronRight size={18} color={c.faint} />}</View>{children}</>;
  const box: ViewStyle = { paddingHorizontal: 16, paddingVertical: 13, minHeight: 56, justifyContent: "center", borderTopWidth: first ? 0 : 1, borderTopColor: c.line };
  return onPress ? <Pressable accessibilityRole="button" onPress={() => { tap(); onPress(); }} style={({ pressed }) => [box, { backgroundColor: pressed ? c.sunken : "transparent" }]}>{body}</Pressable> : <View style={box}>{body}</View>;
}
export const List = ({ children }: { children: ReactNode }) => <Card pad={false}>{children}</Card>;
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) { return <View style={{ paddingVertical: 32, paddingHorizontal: 20, alignItems: "center", gap: 6 }}><T weight="semi" center>{title}</T>{children && <T size="small" muted center>{children}</T>}{action && <View style={{ marginTop: 12 }}>{action}</View>}</View>; }
export function Note({ children, icon: Icon = Info, strong }: { children: ReactNode; icon?: LucideIcon; strong?: boolean }) { const { c } = useTheme(); return <View style={{ flexDirection: "row", gap: 10, padding: 14, borderRadius: radius.control, backgroundColor: strong ? c.accentSoft : c.sunken, marginVertical: 8 }}><Icon size={18} color={c.ink} style={{ marginTop: 1 }} /><T size="small" style={{ flex: 1 }}>{children}</T></View>; }
export function Metric({ label, value, note, onPress }: { label: string; value: string | number; note?: string; onPress?: () => void }) { const { c } = useTheme(); return <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => ({ flexGrow: 1, flexBasis: "47%", padding: 14, borderWidth: 1, borderColor: c.line, borderRadius: radius.card, backgroundColor: pressed ? c.sunken : c.card })}><T size="small" muted>{label}</T><T size="h2" style={{ marginTop: 2 }}>{value}</T>{note && <T size="tiny" muted style={{ marginTop: 2 }}>{note}</T>}</Pressable>; }
export const Metrics = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{children}</View>;

/* Status: shape and words carry it, since the palette has no red or green. */
type Tone = "solid" | "accent" | "outline" | "quiet";
const STATUS: Record<string, [string, Tone]> = {
  needs_action: ["Needs a decision", "accent"], held: ["Being planned", "outline"], planned: ["Rider assigned", "outline"], picking: ["Collecting", "accent"], on_the_way: ["On the way", "accent"], delivered: ["Delivered", "solid"], cancelled: ["Cancelled", "quiet"],
  pending: ["Waiting for signatures", "outline"], confirmed: ["Both signed", "accent"], disputed: ["Disputed", "accent"], settled: ["Settled", "solid"], open: ["To pay", "outline"], intent_opened: ["UPI link opened", "outline"], payer_marked_paid: ["Payer says paid", "accent"], void: ["Void", "quiet"],
  assigned: ["Waiting to start", "outline"], started: ["On a trip", "accent"], completed: ["Finished", "solid"], superseded: ["Re-planned", "quiet"], verified: ["Verified", "solid"], flagged: ["Needs a look", "accent"], invalid: ["Does not verify", "accent"], unverified: ["Not verified", "quiet"], rejected: ["Not approved", "outline"], unpaid: ["Not paid", "outline"], reported: ["Customer says paid", "accent"], resolved: ["Resolved", "solid"],
};
export function Badge({ tone = "quiet", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: string }) { const { c } = useTheme(), ink = tone === "solid" ? c.onInverse : tone === "accent" ? c.onAccent : tone === "quiet" ? c.muted : c.ink; return <View style={{ flexDirection: "row", alignItems: "center", gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill, alignSelf: "flex-start", backgroundColor: tone === "solid" ? c.inverse : tone === "accent" ? c.accent : tone === "quiet" ? c.sunken : "transparent", borderWidth: tone === "outline" ? 1 : 0, borderColor: c.lineStrong }}>{Icon && <Icon size={12} color={ink} />}<T size="tiny" weight="medium" color={ink} lines={1}>{children}</T></View>; }
export function Status({ s }: { s: string }) { const [text, tone] = STATUS[s] ?? [s.replace(/_/g, " "), "quiet" as Tone]; return <Badge tone={tone} icon={tone === "solid" ? Check : ["disputed", "flagged", "invalid", "needs_action"].includes(s) ? AlertTriangle : undefined}>{text}</Badge>; }

/* Sheets and questions */
export function Sheet({ open, onClose, title, sub, children, foot }: { open: boolean; onClose: () => void; title: string; sub?: string; children: ReactNode; foot?: ReactNode }) {
  const { c } = useTheme(), pad = useSafeAreaInsets();
  return <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent><KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }}><Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)" }} />
    <View accessibilityViewIsModal style={{ maxHeight: "90%", backgroundColor: c.raised, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: pad.bottom + 8 }}><View style={{ flexDirection: "row", alignItems: "flex-start", padding: 20, paddingBottom: 12, gap: 8 }}><View style={{ flex: 1 }}><T size="h2">{title}</T>{sub && <T size="small" muted style={{ marginTop: 2 }}>{sub}</T>}</View><IconButton icon={X} label="Close" onPress={onClose} /></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}>{children}</ScrollView>{foot && <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 8 }}>{foot}</View>}</View></KeyboardAvoidingView></Modal>;
}
/** Asks before something that cannot be undone. */
export function confirm(title: string, body: string, yes: string): Promise<boolean> {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(`${title}\n\n${body}`));
  return new Promise((ok) => Alert.alert(title, body, [{ text: "Go back", style: "cancel", onPress: () => ok(false) }, { text: yes, onPress: () => ok(true) }], { cancelable: true, onDismiss: () => ok(false) }));
}
/** For reads that need the server: waiting, failed, or there. */
export function Load<D>({ q, children, empty }: { q: { data: D | undefined; error: Error | null; isPending: boolean; refetch: () => unknown }; children: (d: D) => ReactNode; empty?: ReactNode }) {
  const { c } = useTheme();
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return empty ? <>{empty}</> : <Empty title={q.error.name === "OfflineError" ? "This needs the internet" : "This did not load"} action={<Button small look="outline" onPress={() => void q.refetch()}>Try again</Button>}>{q.error.name === "OfflineError" ? "It is kept on the server, not on this phone." : q.error.message}</Empty>;
  return <View style={{ padding: 32 }}><ActivityIndicator color={c.ink} accessibilityLabel="Loading" /></View>;
}
