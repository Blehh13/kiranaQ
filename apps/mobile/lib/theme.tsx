import { themes } from "@kiranaq/design-system";
import { setStatusBarStyle } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { readNow, secrets } from "./disk";

export type Choice = "system" | "light" | "dark"; type Colors = { [K in keyof typeof themes.light]: string };
const Ctx = createContext<{ c: Colors; dark: boolean; choice: Choice; setChoice: (v: Choice) => void } | null>(null);
/** Read before the first frame, so the app never flashes the wrong theme. */
const first = (): Choice => { const v = readNow("kq.theme"); return v === "light" || v === "dark" ? v : "system"; };
export function ThemeProvider({ children }: { children: ReactNode }) {
  const os = useColorScheme(), [choice, set] = useState<Choice>(first), dark = (choice === "system" ? os : choice) === "dark", c = themes[dark ? "dark" : "light"];
  useEffect(() => { setStatusBarStyle(dark ? "light" : "dark"); void SystemUI.setBackgroundColorAsync(c.bg); }, [dark, c.bg]);
  const v = useMemo(() => ({ c, dark, choice, setChoice: (x: Choice) => { set(x); void secrets.set("kq.theme", x); } }), [c, dark, choice]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useTheme = () => useContext(Ctx)!;
export const fonts = { regular: "Geist_400Regular", medium: "Geist_500Medium", semi: "Geist_600SemiBold" } as const;
