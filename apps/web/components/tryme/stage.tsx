"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Bell, CircleUser } from "lucide-react";
import { Suspense, useEffect, useMemo, useState, type ComponentType, type ReactNode, type Ref } from "react";
import { Logo, NavLinks } from "@/components/shell";
import { DialogHost, Loading } from "@/components/ui";
import { RecordedSession, useSession } from "@/lib/client";
import { answerFrom, type Scene } from "./recording";
import type { Screen } from "./script";

function Menu({ path }: { path: string }) {
  const { lane } = useSession();
  return <aside inert className="hidden w-[15.5rem] shrink-0 flex-col gap-5 overflow-hidden border-r border-line px-3 py-4 lg:flex"><div className="px-3"><Logo /></div><div className="px-3 py-1"><span className="block truncate text-sm font-medium">{lane?.name}</span><span className="block truncate text-xs text-muted">{lane?.area}</span></div><NavLinks at={path} /></aside>;
}
function Bar() {
  const { me } = useSession();
  return <header className="sticky top-0 z-30 hidden h-14 items-center gap-4 border-b border-line bg-bg px-6 text-sm text-muted md:flex"><span aria-hidden className="size-2 rounded-full border border-ink bg-accent" />Live<span className="ml-auto text-ink">{me.user.name}</span><Bell className="size-[1.125rem] text-ink" aria-hidden /><CircleUser className="size-[1.125rem] text-ink" aria-hidden /></header>;
}

/**
 * One real screen of the app, answered from the recording. It cannot be pressed or focused by hand, so the only way
 * through is the tour. The transform keeps the screen's fixed parts, such as the checkout bar, inside the frame.
 */
export function Stage({ screen, scene, view: View, mount, stage, scroller, onStray, children }: { screen: Screen; scene: Scene; view: ComponentType; mount: string; stage: Ref<HTMLDivElement>; scroller: Ref<HTMLDivElement>; onStray: () => void; children?: ReactNode }) {
  const call = useMemo(() => answerFrom(scene), [scene]), [host, setHost] = useState<HTMLElement | null>(null);
  return <RecordedSession me={scene.me} call={call}><div ref={stage} onClick={onStray} className="relative flex min-h-0 flex-1 transform-gpu overflow-hidden bg-bg" data-stage={screen.id}>
    {!screen.bare && <Menu path={screen.path} />}
    <div ref={scroller} className="relative min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"><div key={mount} inert className="kq-fade-in min-h-full">{!screen.bare && <Bar />}<div className={screen.bare ? undefined : "mx-auto w-full max-w-[78rem] px-4 pt-6 pb-16 sm:px-6"}><Fresh><DialogHost value={host}><Suspense fallback={<Loading />}><View /></Suspense></DialogHost></Fresh></div></div></div>
    <div ref={setHost} inert className="pointer-events-none absolute inset-0 z-40" />{children}
  </div></RecordedSession>;
}
/** Every screen starts with nothing cached, and an order builder starts with an empty basket. */
function Fresh({ children }: { children: ReactNode }) {
  const { lane } = useSession(), basket = `kq-basket:p:${lane?.id}`, [qc] = useState(() => { localStorage.removeItem(basket); return new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: "always" }, mutations: { networkMode: "always" } } }); });
  useEffect(() => () => { localStorage.removeItem(basket); qc.clear(); }, [basket, qc]);
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
