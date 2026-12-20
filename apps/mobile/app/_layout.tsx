import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { useFonts } from "expo-font";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import * as Splash from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Toasts } from "@/components/toast";
import { CoreProvider, useApp } from "@/lib/app";
import { RideProvider } from "@/lib/ride";
import { ThemeProvider, useTheme } from "@/lib/theme";

void Splash.preventAutoHideAsync(); const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, networkMode: "always" } } });
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) { return <View style={{ flex: 1, backgroundColor: "#FFFFFF", padding: 24, justifyContent: "center", gap: 12 }}><Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: "600", color: "#0B0B0B" }}>Something went wrong</Text><Text style={{ fontSize: 16, color: "#62625E" }}>Your saved work is still on this phone. {error.message}</Text><Text accessibilityRole="button" onPress={() => void retry()} style={{ fontSize: 16, fontWeight: "600", color: "#0B0B0B", backgroundColor: "#F5C400", padding: 16, borderRadius: 8, textAlign: "center" }}>Try again</Text></View>; }
export default function Root() {
  const [font, bad] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold }), [core, setCore] = useState(false), ready = useCallback(() => setCore(true), []);
  useEffect(() => { if ((font || bad) && core) void Splash.hideAsync(); }, [font, bad, core]);
  return <SafeAreaProvider><ThemeProvider><QueryClientProvider client={queries}><CoreProvider onReady={ready}>{(font || bad) && <RideProvider><Screens /><Toasts /></RideProvider>}</CoreProvider></QueryClientProvider></ThemeProvider></SafeAreaProvider>;
}
/** The address bar is not a lock: each group of screens exists only for people who hold that part. The server checks again. */
function Screens() {
  const { c, dark } = useTheme(), { phase, mode, laneId, me } = useApp(), inside = phase === "in", shop = inside && mode === "shop";
  return <><StatusBar style={dark ? "light" : "dark"} /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: "slide_from_right", animationDuration: 200 }}>
    <Stack.Screen name="index" options={{ animation: "none" }} />
    <Stack.Protected guard={phase === "out"}><Stack.Screen name="welcome" options={{ animation: "none" }} /><Stack.Screen name="login" /><Stack.Screen name="register" /></Stack.Protected>
    <Stack.Protected guard={inside}><Stack.Screen name="setup" /><Stack.Screen name="join" /><Stack.Screen name="scan" options={{ animation: "fade" }} /><Stack.Screen name="settings" /><Stack.Screen name="sync" /><Stack.Screen name="order/[id]" /><Stack.Screen name="talk" /><Stack.Screen name="basket" /><Stack.Screen name="proof/[id]" /><Stack.Screen name="lane" /><Stack.Screen name="munshi" /><Stack.Screen name="notices" /></Stack.Protected>
    <Stack.Protected guard={shop}><Stack.Screen name="shop" options={{ animation: "none" }} /><Stack.Screen name="bill" /><Stack.Screen name="item/[id]" /><Stack.Screen name="item/new" /><Stack.Screen name="ledger" /><Stack.Screen name="settlements" /><Stack.Screen name="myshop" /></Stack.Protected>
    <Stack.Protected guard={inside && mode === "rider"}><Stack.Screen name="rider" options={{ animation: "none" }} /><Stack.Screen name="trip/[id]" /><Stack.Screen name="deliver/[stop]" /></Stack.Protected>
    <Stack.Protected guard={inside && mode === "customer" && (!!laneId || !!me)}><Stack.Screen name="customer" options={{ animation: "none" }} /></Stack.Protected>
  </Stack></>;
}
