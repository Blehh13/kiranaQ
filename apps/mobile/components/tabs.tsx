import { Tabs } from "expo-router/js-tabs";
import type { LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, useTheme } from "@/lib/theme";
export function TabBar({ tabs, hidden = [] }: { hidden?: string[]; tabs: { name: string; title: string; icon: LucideIcon; badge?: number }[] }) {
  const { c } = useTheme(), { bottom } = useSafeAreaInsets();
  return <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.ink, tabBarInactiveTintColor: c.muted, tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 }, tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line, elevation: 0, height: 66 + bottom, paddingTop: 4, paddingBottom: 4 + bottom }, tabBarBadgeStyle: { backgroundColor: c.accent, color: c.onAccent, fontFamily: fonts.semi, fontSize: 11 } }}>{tabs.map(({ name, title, icon: Icon, badge }) => <Tabs.Screen key={name} name={name} options={{ title, tabBarBadge: badge || undefined, tabBarIcon: ({ color, focused }) => <Icon size={22} color={color as string} strokeWidth={focused ? 2.4 : 1.8} /> }} />)}{hidden.map((n) => <Tabs.Screen key={n} name={n} options={{ href: null }} />)}</Tabs>;
}
