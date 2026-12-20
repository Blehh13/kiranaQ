import type { LatLng } from "@kiranaq/shared";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { useApp } from "./app";
import { Guide, legPrompt, nextStop, type GuideLang } from "./guide";
import { hush, say } from "./voice";

/**
 * Position and voice during a trip. Android shows a notification while it runs, so the rider can lock the phone and only
 * listen. It stops with the trip. Nothing is recorded: the last position replaces the one before it.
 */
export interface Fix extends LatLng { accuracy: number; heading: number | null }
const TASK = "kiranaq-ride"; let onFix: ((f: Fix) => void) | null = null;
const fix = (l: Location.LocationObject): Fix => ({ lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy ?? 50, heading: l.coords.heading });
if (Platform.OS === "android") TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => { const l = data?.locations.at(-1); if (!error && l) onFix?.(fix(l)); });

const Ctx = createContext<{ at: Fix | null; voice: boolean; setVoice: (v: boolean) => void; repeat: () => void; blocked: boolean }>({ at: null, voice: true, setVoice: () => undefined, repeat: () => undefined, blocked: false });
export const useRide = () => useContext(Ctx);
export function RideProvider({ children }: { children: ReactNode }) {
  const { core, data, mode, me, laneId } = useApp(), [at, setAt] = useState<Fix | null>(null), [voice, setV] = useState(true), [blocked, setBlocked] = useState(false), lang = (me?.user.language ?? "en") as GuideLang;
  const trip = mode === "rider" ? (data?.trips.find((t) => t.status === "started") ?? null) : null, duty = mode === "rider" && !!data?.lane?.riders.find((r) => r.id === me?.riderId)?.available, demo = data?.lane?.isDemo ?? false, guide = useMemo(() => new Guide(lang), [lang]), sent = useRef(0), running = !!trip;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  useEffect(() => { if (me) void core.recall<boolean>("pref", "voice").then((v) => setV(v ?? true)); }, [core, me?.user.id]);
  useEffect(() => { core.setHere({ available: duty }); }, [core, duty, laneId]);
  useEffect(() => {
    if (!running) { setAt(null); return; } let dead = false, sub: Location.LocationSubscription | null = null;
    void (async () => {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) { setBlocked(true); return; } if (dead) return; setBlocked(false); onFix = (f) => { if (!dead) setAt(f); }; const every = { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 8 };
      if (Platform.OS === "android") await Location.startLocationUpdatesAsync(TASK, { ...every, foregroundService: { notificationTitle: "Trip in progress", notificationBody: "KiranaQ is guiding you by voice. It stops when the trip ends.", notificationColor: "#F5C400", killServiceOnDestroy: true } });
      else sub = await Location.watchPositionAsync(every, (l) => onFix?.(fix(l)));
    })().catch(() => setBlocked(true));
    return () => { dead = true; onFix = null; sub?.remove(); if (Platform.OS === "android") void Location.hasStartedLocationUpdatesAsync(TASK).then((on) => (on ? Location.stopLocationUpdatesAsync(TASK) : undefined)).catch(() => undefined); };
  }, [running]);
  useEffect(() => { const line = guide.next(trip, at); if (line && voice) say(line, lang); }, [guide, trip, at, voice, lang]);
  useEffect(() => { // the shop and the customer may follow a trip, at most every 10 seconds. A demo lane shares nothing real.
    if (!at) return; core.setHere({ lat: at.lat, lng: at.lng }); if (demo || trip?.source !== "cloud" || !core.state.online || Date.now() - sent.current < 10_000) return; sent.current = Date.now(); void core.call("riders.location", { body: { lat: at.lat, lng: at.lng } }).catch(() => undefined);
  }, [at, core, demo, trip?.source]);
  const setVoice = useCallback((v: boolean) => { setV(v); if (!v) hush(); void core.remember("pref", "voice", v); }, [core]), repeat = useCallback(() => { const s = trip && nextStop(trip); if (s) say(legPrompt(s, at, lang), lang); }, [trip, at, lang]);
  return <Ctx.Provider value={useMemo(() => ({ at, voice, setVoice, repeat, blocked }), [at, voice, setVoice, repeat, blocked])}>{children}</Ctx.Provider>;
}
