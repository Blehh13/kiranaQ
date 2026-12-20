import { radius } from "@kiranaq/design-system";
import { AlertTriangle, Check } from "@/components/icons";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/lib/theme";
import { T } from "./ui";
interface Msg { id: number; text: string; bad: boolean } let show: ((m: Msg) => void) | null = null, n = 0;
export const toast = (text: string, bad = false) => show?.({ id: ++n, text, bad });
export function Toasts() {
  const { c } = useTheme(), pad = useSafeAreaInsets(), [m, set] = useState<Msg | null>(null);
  useEffect(() => { show = set; return () => { show = null; }; }, []);
  useEffect(() => { if (!m) return; const t = setTimeout(() => set(null), m.bad ? 6000 : 3500); return () => clearTimeout(t); }, [m]);
  if (!m) return null; const Icon = m.bad ? AlertTriangle : Check;
  return <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 16, bottom: pad.bottom + 76, zIndex: 50 }}><Pressable accessibilityRole="alert" onPress={() => set(null)} style={{ flexDirection: "row", gap: 10, alignItems: "center", backgroundColor: c.inverse, borderRadius: radius.control, padding: 14 }}><Icon size={18} color={c.accent} /><T size="small" weight="medium" color={c.onInverse} style={{ flex: 1 }}>{m.text}</T></Pressable></View>;
}
