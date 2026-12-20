"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { keepPreviousData, QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster, toast } from "sonner";
import { createClient, OfflineError, type CallArgs, type Contract, type Name, type Result, type View } from "@kiranaq/api-client";

export const api = createClient();
type A<N extends Name> = NonNullable<CallArgs<N>[0]>;
export type Caller = (n: Name, a?: unknown) => Promise<unknown>;
const raw = api as unknown as Caller, Source = createContext<Caller>(raw); // the guided tour answers calls from a recording instead

/** Reads an endpoint. Data refreshes when the lane reports a change, and stays on screen while it does. */
export function useApi<N extends Name>(name: N, args?: A<N> | null, o: { enabled?: boolean; every?: number; stale?: number } = {}) {
  const call = useContext(Source);
  return useQuery<Result<Contract[N]>, Error>({ queryKey: [name, args ?? {}], queryFn: () => call(name, args ?? {}) as Promise<Result<Contract[N]>>, enabled: (o.enabled ?? true) && args !== null, refetchInterval: o.every, staleTime: o.stale ?? 5_000, placeholderData: keepPreviousData });
}
/** Calls an endpoint that changes something, then refreshes what is on screen. Failures always reach the person. */
export function useAct<N extends Name>(name: N, o: { done?: string | ((r: Result<Contract[N]>) => string | null); then?: (r: Result<Contract[N]>) => void; quiet?: boolean } = {}) {
  const qc = useQueryClient(), call = useContext(Source);
  return useMutation<Result<Contract[N]>, Error, A<N> | void>({
    mutationFn: (a) => call(name, a ?? {}) as Promise<Result<Contract[N]>>,
    onSuccess: (r) => { void qc.invalidateQueries(); const m = typeof o.done === "function" ? o.done(r) : o.done; if (m) toast(m); o.then?.(r); },
    onError: (e) => { if (!o.quiet) toast.error(e instanceof OfflineError ? "You are offline. Nothing was sent." : e.message); },
  });
}

/* Who is signed in, and which lane is on screen */
export type Me = View<"MeView">;
type Ctx = { me: Me; lane: Me["lanes"][number] | null; setLane: (id: string) => void; roles: string[]; has: (r: string) => boolean; shop: Me["shops"][number] | null; live: boolean };
const Session = createContext<Ctx | null>(null);
const session = (me: Me, lane: Ctx["lane"], setLane: Ctx["setLane"], live: boolean): Ctx => { const roles = [...new Set<string>([...(lane?.roles ?? []), ...me.user.roles])]; return { me, lane, setLane, roles, has: (r) => roles.includes(r), shop: me.shops.find((s) => s.laneId === lane?.id) ?? me.shops[0] ?? null, live }; };
export const useSession = () => { const c = useContext(Session); if (!c) throw new Error("outside the app"); return c; };

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null), qc = useQueryClient(), [live, setLive] = useState(false);
  useEffect(() => { setPicked(localStorage.getItem("kq-lane")); }, []);
  const lane = me.lanes.find((l) => l.id === picked) ?? me.lanes[0] ?? null, laneId = lane?.id;
  const setLane = useCallback((id: string) => { localStorage.setItem("kq-lane", id); setPicked(id); }, []);
  useEffect(() => {
    if (!laneId) return;
    const es = new EventSource(`/api/events?laneId=${laneId}`); let t: ReturnType<typeof setTimeout> | undefined;
    es.onopen = () => { setLive(true); void qc.invalidateQueries(); };
    es.onerror = () => setLive(false);
    es.addEventListener("lane", () => { clearTimeout(t); t = setTimeout(() => void qc.invalidateQueries(), 200); }); // one refresh for a burst
    return () => { es.close(); clearTimeout(t); setLive(false); };
  }, [laneId, qc]);
  const v = useMemo(() => session(me, lane, setLane, live), [me, lane, setLane, live]);
  return <Session.Provider value={v}>{children}</Session.Provider>;
}
/** The same screens for someone who is not signed in, with every call answered by `call`. Nothing reaches the server. */
export function RecordedSession({ me, call, children }: { me: Me; call: Caller; children: ReactNode }) {
  const v = useMemo(() => session(me, me.lanes[0] ?? null, () => undefined, true), [me]);
  return <Source.Provider value={call}><Session.Provider value={v}>{children}</Session.Provider></Source.Provider>;
}

const sub = (f: () => void) => { addEventListener("online", f); addEventListener("offline", f); return () => { removeEventListener("online", f); removeEventListener("offline", f); }; };
export const useOnline = () => useSyncExternalStore(sub, () => navigator.onLine, () => true);

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: (n, e) => e instanceof OfflineError && n < 2, refetchOnWindowFocus: true } } }));
  return <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange><QueryClientProvider client={qc}>{children}<Toaster position="bottom-center" toastOptions={{ unstyled: true, classNames: { toast: "flex w-full items-center gap-3 rounded-control bg-inverse px-4 py-3 text-sm font-medium text-on-inverse", icon: "shrink-0" } }} /></QueryClientProvider></ThemeProvider>;
}
