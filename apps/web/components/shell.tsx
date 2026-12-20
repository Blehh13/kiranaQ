"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState, type ReactNode } from "react";
import { BarChart3, Bell, Bike, BookOpen, Building2, Check, ChevronsUpDown, CircleUser, ClipboardList, HandCoins, LayoutGrid, LogOut, Menu as MenuIcon, MessageSquareText, Monitor, Moon, Package, Route, ScanLine, Settings, ShieldCheck, ShoppingBasket, Store, Sun, WifiOff, Wrench, type LucideIcon } from "lucide-react";
import { SessionProvider, useAct, useApi, useOnline, useSession, type Me } from "@/lib/client";
import { ago } from "@/lib/format";
import { cx, Dialog, IconButton, Menu, MenuItem } from "./ui";

export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={cx("size-6", className)} aria-hidden><path d="M5 5h7v7h7v7" fill="none" stroke="var(--kq-ink)" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" className="dark:hidden" /><path d="M5 5h7v7h7v7" fill="none" stroke="var(--kq-accent)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /><rect x="2" y="2" width="6.5" height="6.5" rx="1.6" fill="var(--kq-ink)" /><rect x="15.5" y="15.5" width="6.5" height="6.5" rx="1.6" fill="var(--kq-ink)" /></svg>
);
export const Logo = ({ href = "/" }: { href?: string }) => <Link href={href} className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight"><Mark />KiranaQ</Link>;

export function ThemeToggle() {
  const { theme, setTheme } = useTheme(), [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  const opts = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Match device", Monitor]] as const;
  return <Menu trigger={<button type="button" aria-label="Theme" title="Theme" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-sunken"><Sun className="size-[1.125rem] dark:hidden" aria-hidden /><Moon className="hidden size-[1.125rem] dark:block" aria-hidden /></button>}>{opts.map(([id, label, icon]) => <MenuItem key={id} icon={icon} checked={on && theme === id} onSelect={() => setTheme(id)}>{label}</MenuItem>)}</Menu>;
}

interface Item { href: string; label: string; icon: LucideIcon }
const I = (href: string, label: string, icon: LucideIcon): Item => ({ href, label, icon });
/** What each role needs. Someone with several roles sees the union, in this order. */
export function navFor(has: (r: string) => boolean): { title: string | null; items: Item[] }[] {
  const shop = has("shopkeeper") || has("lane_admin"), out: { title: string | null; items: Item[] }[] = [];
  if (shop) out.push(
    { title: null, items: [I("/app/overview", "Overview", LayoutGrid), I("/app/shop", "My shop", Store), I("/app/billing", "Counter sale", ScanLine), I("/app/inventory", "Inventory", Package)] },
    { title: "Lane", items: [I("/app/orders", "Orders", ClipboardList), I("/app/dispatch", "Dispatch", Route), I("/app/riders", "Riders", Bike), I("/app/shops", "Shops", Building2), I("/app/lane", "Lane network", Wrench)] },
    { title: "Trust", items: [I("/app/proofs", "Delivery proof", ShieldCheck), I("/app/ledger", "Financial ledger", BookOpen), I("/app/settlements", "Settlements", HandCoins)] },
    { title: "Insight", items: [I("/app/analytics", "Analytics", BarChart3), I("/app/munshi", "Munshi AI", MessageSquareText)] },
  );
  if (has("rider")) out.push({ title: shop ? "Riding" : null, items: [I("/app/rider", "My trips", Bike), ...(shop ? [] : [I("/app/proofs", "Delivery proof", ShieldCheck)])] });
  if (has("customer")) out.push({ title: shop || has("rider") ? "Shopping" : null, items: [I("/app/store", "Order", ShoppingBasket), ...(shop ? [] : [I("/app/orders", "My orders", ClipboardList)])] });
  if (has("platform_admin")) out.push({ title: "Platform", items: [I("/app/admin", "Admin", Wrench)] });
  return out;
}
export const homeFor = (has: (r: string) => boolean) => (has("shopkeeper") || has("lane_admin") ? "/app/overview" : has("rider") ? "/app/rider" : has("customer") ? "/app/store" : "/app/admin");

export function NavLinks({ onGo, at }: { onGo?: () => void; at?: string }) {
  const here = usePathname(), path = at ?? here, { has } = useSession();
  return <nav aria-label="Main" className="space-y-5">{navFor(has).map((g, i) => <div key={g.title ?? i}>{g.title && <p className="mb-1 px-3 text-xs font-medium text-faint">{g.title}</p>}<ul>{g.items.map((it) => { const on = path === it.href || path.startsWith(`${it.href}/`); return <li key={it.href}><Link href={it.href} onClick={onGo} aria-current={on ? "page" : undefined} className={cx("relative flex h-10 items-center gap-3 rounded-control px-3 text-[0.9375rem]", on ? "bg-sunken font-medium text-ink before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent" : "text-muted hover:text-ink")}><it.icon className="size-[1.125rem]" aria-hidden />{it.label}</Link></li>; })}</ul></div>)}</nav>;
}

function LanePicker() {
  const { me, lane, setLane } = useSession();
  if (!lane) return <Link href="/app/onboarding" className="block truncate rounded-control border border-dashed border-line-strong px-3 py-2 text-sm font-medium">Join or start a lane</Link>;
  const label = <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium">{lane.name}</span><span className="block truncate text-xs text-muted">{lane.area}</span></span>;
  if (me.lanes.length < 2) return <div className="flex px-3 py-1">{label}</div>;
  return <Menu trigger={<button type="button" className="flex w-full items-center gap-2 rounded-control border border-line px-3 py-1.5 hover:border-ink">{label}<ChevronsUpDown className="size-4 text-muted" aria-hidden /></button>}>{me.lanes.map((l) => <MenuItem key={l.id} checked={l.id === lane.id} onSelect={() => setLane(l.id)}>{l.name}</MenuItem>)}</Menu>;
}

function Notifications() {
  const q = useApi("notifications.list", {}, { every: 30_000 }), read = useAct("notifications.read", { quiet: true }), [open, setOpen] = useState(false), n = q.data?.unread ?? 0, router = useRouter();
  return <><span className="relative"><IconButton icon={Bell} label={n ? `Notifications, ${n} unread` : "Notifications"} onClick={() => { setOpen(true); }} />{n > 0 && <span aria-hidden className="pointer-events-none absolute top-1.5 right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[0.625rem] font-semibold text-on-accent">{n > 9 ? "9+" : n}</span>}</span>
    <Dialog side open={open} onOpenChange={(o) => { setOpen(o); if (!o && n) read.mutate(); }} title="Notifications">
      {!q.data?.items.length ? <p className="py-10 text-center text-muted">Nothing yet. Orders, trips and settlements will show up here.</p> : <ul className="-mx-5 divide-y divide-line">{q.data.items.map((x) => <li key={x.id}><button type="button" className="flex w-full gap-3 px-5 py-3 text-left hover:bg-sunken" onClick={() => { setOpen(false); if (n) read.mutate(); if (x.href) router.push(x.href); }}><span className={cx("mt-2 size-2 shrink-0 rounded-full", x.readAt ? "bg-line" : "border border-ink bg-accent")} aria-hidden /><span><span className="block text-sm font-medium">{x.title}</span><span className="block text-sm text-muted">{x.body}</span><span className="mt-0.5 block text-xs text-faint">{ago(x.createdAt)}</span></span></button></li>)}</ul>}
    </Dialog></>;
}

function Account() {
  const { me } = useSession(), router = useRouter(), out = useAct("auth.logout", { then: () => { location.href = "/login"; } });
  return <Menu trigger={<button type="button" aria-label="Account" title={me.user.name} className="inline-flex size-11 items-center justify-center rounded-control hover:bg-sunken"><CircleUser className="size-[1.125rem]" aria-hidden /></button>}><div className="px-2.5 py-2"><p className="text-sm font-medium">{me.user.name}</p>{!me.user.isDemo && <p className="text-xs text-muted">{me.user.email}</p>}</div><MenuItem icon={Settings} onSelect={() => router.push("/app/settings")}>Settings</MenuItem><MenuItem icon={LogOut} onSelect={() => out.mutate()}>Sign out</MenuItem></Menu>;
}

function Frame({ children }: { children: ReactNode }) {
  const { has, lane, me, live } = useSession(), online = useOnline(), path = usePathname(), [menu, setMenu] = useState(false), all = navFor(has).flatMap((g) => g.items), bar = (has("shopkeeper") || has("lane_admin") ? ["/app/overview", "/app/orders", "/app/shop", "/app/inventory"] : all.map((x) => x.href)).slice(0, 4).map((h) => all.find((x) => x.href === h)!);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-control focus:bg-inverse focus:px-4 focus:py-2 focus:text-on-inverse">Skip to content</a>
      <aside className="no-print sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-line px-3 py-4 lg:flex"><div className="px-3"><Logo href="/app" /></div><LanePicker /><NavLinks /></aside>
      <div className="flex min-w-0 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-bg px-3 sm:px-6">
          <div className="lg:hidden"><Logo href="/app" /></div>
          <p role="status" className="ml-auto flex items-center gap-2 pr-1 text-sm text-muted lg:ml-0">{!online ? <span className="inline-flex items-center gap-1.5 font-medium text-ink"><WifiOff className="size-4" aria-hidden />Offline</span> : lane && <><span aria-hidden className={cx("size-2 rounded-full border border-ink", live ? "bg-accent" : "bg-transparent")} /><span className="hidden sm:inline">{live ? "Live" : "Connecting"}</span></>}</p>
          <div className="flex items-center lg:ml-auto"><ThemeToggle /><Notifications /><Account /></div>
        </header>
        {lane?.isDemo && <div className="no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-accent px-4 py-2 text-sm text-on-accent sm:px-6"><p><strong className="font-semibold">Demo lane.</strong> You are {me.user.name}. People, signatures and money here are simulated.</p><Link href="/demo" className="font-medium underline underline-offset-2">Walkthrough and other people</Link></div>}
        {!me.user.emailVerified && !me.user.isDemo && <VerifyBar />}
        <main id="main" className="mx-auto w-full max-w-[78rem] flex-1 px-4 pt-6 pb-28 sm:px-6 lg:pb-12">{children}</main>
      </div>
      <nav aria-label="Quick" className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden">{bar.map((it) => { const on = path === it.href || path.startsWith(`${it.href}/`); return <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined} className={cx("relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs", on ? "font-medium text-ink before:absolute before:top-0 before:h-[3px] before:w-10 before:rounded-full before:bg-accent" : "text-muted")}><it.icon className="size-5" aria-hidden />{it.label}</Link>; })}<button type="button" onClick={() => setMenu(true)} className="flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs text-muted"><MenuIcon className="size-5" aria-hidden />More</button></nav>
      <Dialog side open={menu} onOpenChange={setMenu} title="Menu"><div className="space-y-5"><LanePicker /><NavLinks onGo={() => setMenu(false)} /></div></Dialog>
    </div>
  );
}
function VerifyBar() {
  const [link, setLink] = useState<string | null>(null), [sent, setSent] = useState(false), send = useAct("auth.resendVerification", { then: (r) => { setSent(true); setLink(r.devLink); } });
  return <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sunken px-4 py-2 text-sm sm:px-6"><p>{sent ? (link ? "Email is not set up on this server, so here is the link." : "Sent. Check your inbox.") : "Confirm your email address to keep your account safe."}</p>{link ? <a className="font-medium underline" href={link}>Confirm my email</a> : sent ? <Check className="size-4" aria-hidden /> : <button type="button" className="font-medium underline underline-offset-2" disabled={send.isPending} onClick={() => send.mutate()}>Send the link again</button>}</div>;
}
/** Keeps the signed-in person fresh after they join a lane or add a role. */
function Live({ first, children }: { first: Me; children: ReactNode }) { const q = useApi("auth.me", {}, { stale: 10_000 }); return <SessionProvider me={q.data ?? first}>{children}</SessionProvider>; }
export const AppShell = ({ me, children }: { me: Me; children: ReactNode }) => <Live first={me}><Frame>{children}</Frame></Live>;

/** Shown when a screen needs a lane or shop that the person does not have yet. */
export function NeedLane({ children, shop }: { children: ReactNode; shop?: boolean }) {
  const s = useSession();
  if (s.lane && (!shop || s.shop)) return <>{children}</>;
  return <div className="mx-auto max-w-md py-16 text-center"><h1 className="text-2xl">{shop && !s.shop ? "Register your shop first" : "You are not in a lane yet"}</h1><p className="mt-2 text-muted">{s.has("customer") && !s.has("shopkeeper") ? "Pick a lane near you to start ordering." : "It takes about two minutes. After that this page fills with your own data."}</p><Link href="/app/onboarding" className="mt-6 inline-flex h-11 items-center rounded-control bg-inverse px-5 font-medium text-on-inverse">Set up</Link></div>;
}
