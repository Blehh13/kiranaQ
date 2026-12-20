import type { Contract, Name, Result, CallArgs } from "@kiranaq/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import * as Network from "expo-network";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { toast } from "../components/toast";
import { dropShots } from "./capture";
import { Core, type State } from "./core";
import { openRecords, secrets } from "./disk";
import { keys } from "./keys";
import { live } from "./live";
import { native } from "./native";
import { onPushTap, registerPush } from "./push";
import { NearbyTransport, onRadioProblem } from "./radio";

/** The address of the KiranaQ server. On an emulator, 10.0.2.2 is the computer it runs on. */
export const API = (process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === "web" ? "http://localhost:3000" : "http://10.0.2.2:3000")).replace(/\/$/, "");
export const VERSION = Constants.expoConfig?.version ?? "0.1.0";
/** One app core for the screens and for background work. */
export const ready: Promise<Core> = openRecords().then(async (db) => { const c = new Core({ db, secrets, keys, baseUrl: API, appBuild: `${Platform.OS}-${VERSION}`, transport: () => (native ? new NearbyTransport() : null) }); await c.boot(); return c; });

const Ctx = createContext<Core | null>(null);
export function CoreProvider({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  const [core, setCore] = useState<Core | null>(null), [failed, setFailed] = useState<Error | null>(null);
  useEffect(() => { ready.then((c) => { setCore(c); onReady(); }, (e: Error) => { setFailed(e); onReady(); }); }, [onReady]);
  if (failed) throw failed;
  return core ? <Ctx.Provider value={core}><Runtime core={core} />{children}</Ctx.Provider> : null;
}
export const useCore = () => useContext(Ctx)!;
export function useApp(): State & { core: Core } { const core = useCore(), s = useSyncExternalStore(core.subscribe, core.get, core.get); return { ...s, core }; }

/** Keeps the app in step: the lane's heartbeat, the network, live updates, and a regular sync while it is open. */
function Runtime({ core }: { core: Core }) {
  const { phase, laneId, online, notice, deviceId } = useApp();
  useEffect(() => {
    const t = setInterval(core.tick, 250), beat = native?.addListener("onBeat", () => { if (AppState.currentState !== "active") core.tick(); }); onRadioProblem((m) => core.say(`The nearby radio reported a problem. ${m}`));
    void Network.getNetworkStateAsync().then((n) => core.network(n.isConnected !== false)).catch(() => undefined); const net = Network.addNetworkStateListener((n) => core.network(n.isConnected !== false)), app = AppState.addEventListener("change", (a) => { if (a === "active") void core.sync(); });
    const every = setInterval(() => { if (AppState.currentState === "active") void core.sync(); }, 20_000), tap = onPushTap();
    return () => { clearInterval(t); clearInterval(every); beat?.remove(); net.remove(); app.remove(); tap(); };
  }, [core]);
  useEffect(() => { if (notice) { toast(notice); core.clearNotice(); } }, [notice, core]);
  useEffect(() => { // the server says when something changed, so screens do not wait for the next regular sync
    if (phase !== "in" || !laneId || !online) return; let stop = () => undefined as void, dead = false, soon: ReturnType<typeof setTimeout> | null = null;
    void secrets.get("kq.token").then((t) => { if (t && !dead) stop = live(`${API}/api/events?laneId=${laneId}`, t, () => { if (!soon) soon = setTimeout(() => { soon = null; void core.sync(); }, 400); }); }); return () => { dead = true; stop(); if (soon) clearTimeout(soon); };
  }, [core, phase, laneId, online]);
  useEffect(() => { if (phase === "in" && deviceId) void registerPush(core); }, [core, phase, deviceId]);
  return null;
}
export async function signOut(core: Core) { await core.signOut(); dropShots(); }

/** Reads that are not kept on the phone. They need the internet, and the screen says so when there is none. */
export function useApi<N extends Name>(name: N, ...rest: [...CallArgs<N>, opts?: { enabled?: boolean; every?: number }]) {
  const core = useCore(), { lastSync, me } = useApp(), [args, opts] = rest as unknown as [Record<string, unknown> | undefined, { enabled?: boolean; every?: number } | undefined];
  return useQuery<Result<Contract[N]>>({ queryKey: [me?.user.id, name, args ?? {}, opts?.every ? lastSync : null], queryFn: () => (core.call as (n: Name, a?: unknown) => Promise<Result<Contract[N]>>)(name, args), enabled: opts?.enabled ?? true, refetchInterval: opts?.every, placeholderData: (p) => p, retry: (n, e) => n < 2 && e.name !== "OfflineError" && !("status" in e) });
}
/** One thing at a time, with its progress and its failure shown. */
export function useDo<A = void, R = unknown>(f: (a: A) => Promise<R>, o: { done?: string | ((r: R) => string | null); then?: (r: R) => void } = {}) {
  return useMutation<R, Error, A>({ mutationFn: f, networkMode: "always", onSuccess: (r) => { const m = typeof o.done === "function" ? o.done(r) : o.done; if (m) toast(m); o.then?.(r); }, onError: (e) => toast(e.name === "OfflineError" ? "This needs the internet. Try again when you are connected." : e.message, true) });
}
