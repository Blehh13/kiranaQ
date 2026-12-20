"use client";
import { Dialog as RDialog, DropdownMenu, Switch as RSwitch, Tabs as RTabs, Tooltip as RTooltip } from "radix-ui";
import { AlertTriangle, Check, ChevronDown, Loader2, Search, WifiOff, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useState, type ButtonHTMLAttributes, type ComponentProps, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* Buttons */
type Variant = "primary" | "accent" | "outline" | "ghost";
const V: Record<Variant, string> = {
  primary: "bg-inverse text-on-inverse hover:opacity-85",
  accent: "bg-accent text-on-accent hover:brightness-95",
  outline: "border border-line-strong/60 bg-transparent text-ink hover:border-ink",
  ghost: "bg-transparent text-ink hover:bg-sunken",
};
const base = "inline-flex items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-[opacity,filter,border-color,background-color] duration-150 disabled:opacity-45 select-none";
const S = { sm: "h-9 px-3 text-sm", md: "h-11 px-4 text-[0.9375rem]", lg: "h-12 px-6 text-base" };
export interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: keyof typeof S; busy?: boolean; icon?: LucideIcon }
export function Button({ variant = "primary", size = "md", busy, icon: Icon, className, children, disabled, type = "button", ...p }: BtnProps) {
  return <button type={type} className={cx(base, V[variant], S[size], className)} disabled={disabled || busy} aria-busy={busy} {...p}>{busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}{children}</button>;
}
export function ButtonLink({ variant = "primary", size = "md", icon: Icon, className, children, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof S; icon?: LucideIcon }) {
  return <Link className={cx(base, V[variant], S[size], className)} {...p}>{Icon && <Icon className="size-4" aria-hidden />}{children}</Link>;
}
export function IconButton({ icon: Icon, label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return <button type="button" aria-label={label} title={label} className={cx("inline-flex size-11 items-center justify-center rounded-control text-ink hover:bg-sunken disabled:opacity-40", className)} {...p}><Icon className="size-[1.125rem]" aria-hidden /></button>;
}

/* Inputs */
const field = "w-full rounded-control border border-line-strong/60 bg-card px-3 text-ink placeholder:text-faint focus:border-ink focus:outline-none disabled:opacity-50 aria-[invalid=true]:border-ink aria-[invalid=true]:border-2";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cx(field, "h-11", className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cx(field, "min-h-24 py-2.5", className)} {...p} />;
export const Select = ({ className, children, ...p }: ComponentProps<"select">) => <span className={cx("relative block", className)}><select className={cx(field, "h-11 appearance-none pr-9")} {...p}>{children}</select><ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" aria-hidden /></span>;
export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return <label className={cx("block", className)}><span className="mb-1.5 block text-sm font-medium">{label}</span>{children}{error ? <span role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm font-medium"><AlertTriangle className="size-3.5" aria-hidden />{error}</span> : hint && <span className="mt-1.5 block text-sm text-muted">{hint}</span>}</label>;
}
export const SearchInput = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <span className={cx("relative block", className)}><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden /><input type="search" className={cx(field, "h-11 pl-9")} {...p} /></span>;
export const Switch = ({ label, ...p }: { label: string; checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean }) => <RSwitch.Root aria-label={label} className="relative h-7 w-12 shrink-0 rounded-full border border-line-strong bg-sunken transition-colors data-[state=checked]:border-ink data-[state=checked]:bg-accent disabled:opacity-50" {...p}><RSwitch.Thumb className="block size-5 translate-x-[3px] rounded-full bg-ink transition-transform data-[state=checked]:translate-x-[23px] data-[state=checked]:bg-on-accent" /></RSwitch.Root>;

/* Status: shape and words carry it, since the palette has no red or green. */
type Tone = "solid" | "accent" | "outline" | "quiet";
const T: Record<Tone, string> = { solid: "bg-inverse text-on-inverse", accent: "bg-accent text-on-accent", outline: "border border-line-strong text-ink", quiet: "bg-sunken text-muted" };
export const Badge = ({ tone = "quiet", icon: Icon, children, className }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; className?: string }) => <span className={cx("inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap", T[tone], className)}>{Icon && <Icon className="size-3" aria-hidden />}{children}</span>;
const STATUS: Record<string, [string, Tone]> = {
  needs_action: ["Needs a decision", "accent"], held: ["Stock held", "outline"], planned: ["Rider assigned", "outline"], picking: ["Collecting", "accent"], on_the_way: ["On the way", "accent"], delivered: ["Delivered", "solid"], cancelled: ["Cancelled", "quiet"],
  pending: ["Waiting for signatures", "outline"], confirmed: ["Both signed", "accent"], disputed: ["Disputed", "accent"], settled: ["Settled", "solid"], open: ["To pay", "outline"], intent_opened: ["UPI link opened", "outline"], payer_marked_paid: ["Payer says paid", "accent"],
  assigned: ["Waiting to start", "outline"], started: ["On a trip", "accent"], completed: ["Finished", "solid"], superseded: ["Re-planned", "quiet"], verified: ["Verified", "solid"], flagged: ["Needs a look", "accent"], invalid: ["Does not verify", "accent"], unverified: ["Not verified", "quiet"], rejected: ["Not approved", "outline"],
  unpaid: ["Not paid", "outline"], reported: ["Customer says paid", "accent"], resolved: ["Resolved", "solid"],
};
export function Status({ s, label }: { s: string; label?: string }) { const [text, tone] = STATUS[s] ?? [s.replace(/_/g, " "), "quiet" as Tone]; return <Badge tone={tone} icon={tone === "solid" ? Check : s === "disputed" || s === "flagged" || s === "invalid" || s === "needs_action" ? AlertTriangle : undefined}>{label ?? text}</Badge>; }

/* Surfaces */
export const Card = ({ className, ...p }: ComponentProps<"section">) => <section className={cx("rounded-card border border-line bg-card", className)} {...p} />;
export const CardHead = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3"><div className="min-w-0"><h2 className="text-base">{title}</h2>{sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}</div>{children && <div className="flex items-center gap-2">{children}</div>}</header>;
export const PageHead = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <header className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-[1.75rem]">{title}</h1>{sub && <p className="mt-1 max-w-[65ch] text-muted">{sub}</p>}</div>{children && <div className="flex flex-wrap items-center gap-2">{children}</div>}</header>;
export function Metric({ label, value, note, href }: { label: string; value: ReactNode; note?: ReactNode; href?: string }) {
  const body = <><span className="block text-sm text-muted">{label}</span><span className="mt-1 block text-[1.625rem] leading-tight font-semibold tracking-tight">{value}</span>{note && <span className="mt-1 block text-sm text-muted">{note}</span>}</>;
  return href ? <Link href={href} className="block bg-card p-4 hover:bg-sunken">{body}</Link> : <div className="bg-card p-4">{body}</div>;
}
/** Metrics share hairlines instead of sitting in separate boxes. */
export const Metrics = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx("grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line lg:grid-cols-4", className)}>{children}</div>;

/* States */
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx("shimmer rounded-control", className)} />;
export const Loading = ({ rows = 4 }: { rows?: number }) => <div className="space-y-3 p-5" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>;
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => <div className="px-5 py-12 text-center"><h3 className="text-base">{title}</h3>{children && <p className="mx-auto mt-1 max-w-[46ch] text-muted">{children}</p>}{action && <div className="mt-5 flex justify-center">{action}</div>}</div>;
export const Failed = ({ error, retry }: { error: unknown; retry?: () => void }) => { const off = (error as Error)?.name === "OfflineError"; return <div role="alert" className="px-5 py-10 text-center"><WifiOff className={cx("mx-auto mb-2 size-5", !off && "hidden")} aria-hidden /><h3 className="text-base">{off ? "You are offline" : "This did not load"}</h3><p className="mt-1 text-muted">{off ? "It will load when the connection is back." : (error as Error)?.message}</p>{retry && <Button variant="outline" size="sm" className="mt-4" onClick={retry}>Try again</Button>}</div>; };
export const Note = ({ children, icon: Icon, className }: { children: ReactNode; icon?: LucideIcon; className?: string }) => <div className={cx("flex gap-2.5 rounded-control bg-sunken px-3.5 py-3 text-sm text-muted", className)}>{Icon && <Icon className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />}<div>{children}</div></div>;
interface Q<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Loading, failure and content for one query, so no screen forgets a state. */
export function Load<T>({ q, children, rows, empty }: { q: Q<T>; children: (d: T) => ReactNode; rows?: number; empty?: ReactNode }) {
  if (q.data === undefined) return q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading rows={rows} />;
  if (empty && Array.isArray(q.data) && !q.data.length) return <>{empty}</>;
  return <>{children(q.data)}</>;
}

/* Dialogs */
/** Set by the guided tour: dialogs open inside its frame, without taking focus or covering the tour's own controls. */
export const DialogHost = createContext<HTMLElement | null | undefined>(undefined);
export function Dialog({ open, onOpenChange, title, sub, children, side }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; sub?: ReactNode; children: ReactNode; side?: boolean }) {
  const host = useContext(DialogHost);
  if (host !== undefined) return open && host ? createPortal(<><div className="absolute inset-0 bg-[#090909]/45" /><div data-dialog className={cx("absolute flex flex-col border border-line bg-raised", side ? "inset-y-0 right-0 w-full max-w-md" : "inset-x-0 bottom-0 max-h-full rounded-t-card sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[96%] sm:w-[30rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-card")}><header className="px-5 pt-5 pb-3"><p className="text-lg font-semibold">{title}</p>{sub && <p className="mt-1 text-sm text-muted">{sub}</p>}</header><div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div></div></>, host) : null;
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="kq-fade fixed inset-0 z-50 bg-black/45" />
        <RDialog.Content className={cx("fixed z-50 flex flex-col border border-line bg-raised focus:outline-none", side ? "kq-sheet inset-y-0 right-0 w-full max-w-md" : "kq-fade inset-x-0 bottom-0 max-h-[92dvh] rounded-t-card sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[30rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-card")} {...(sub ? {} : { "aria-describedby": undefined })}>
          <header className="flex items-start justify-between gap-4 px-5 pt-5 pb-3"><div><RDialog.Title className="text-lg font-semibold">{title}</RDialog.Title>{sub && <RDialog.Description className="mt-1 text-sm text-muted">{sub}</RDialog.Description>}</div><RDialog.Close asChild><IconButton icon={X} label="Close" className="-mt-1.5 -mr-2" /></RDialog.Close></header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
/** For anything that cannot be undone. The button says exactly what will happen. */
export function Confirm({ title, body, action, onConfirm, trigger }: { title: string; body: ReactNode; action: string; onConfirm: () => Promise<unknown> | void; trigger: (open: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  return <>{trigger(() => setOpen(true))}<Dialog open={open} onOpenChange={setOpen} title={title}><div className="text-muted">{body}</div><div className="mt-6 flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Keep it</Button><Button busy={busy} onClick={async () => { setBusy(true); try { await onConfirm(); setOpen(false); } catch { /* the toast already said why */ } finally { setBusy(false); } }}>{action}</Button></div></Dialog></>;
}

export function Tabs({ tabs, value, onChange, children }: { tabs: { id: string; label: ReactNode }[]; value: string; onChange: (v: string) => void; children?: ReactNode }) {
  return <RTabs.Root value={value} onValueChange={onChange}><RTabs.List className="flex gap-1 overflow-x-auto border-b border-line">{tabs.map((t) => <RTabs.Trigger key={t.id} value={t.id} className="-mb-px h-11 shrink-0 border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-ink data-[state=active]:border-ink data-[state=active]:text-ink">{t.label}</RTabs.Trigger>)}</RTabs.List>{children}</RTabs.Root>;
}
/** A small set of choices where one is on. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="inline-flex rounded-control border border-line bg-sunken p-0.5">{options.map((o) => <button key={o.id} type="button" role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)} className={cx("h-9 rounded-[6px] px-3 text-sm font-medium", o.id === value ? "bg-inverse text-on-inverse" : "text-muted hover:text-ink")}>{o.label}</button>)}</div>;
}
export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) { return <DropdownMenu.Root><DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className="kq-fade z-50 min-w-48 rounded-control border border-line bg-raised p-1">{children}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>; }
export const MenuItem = ({ onSelect, icon: Icon, children, checked }: { onSelect: () => void; icon?: LucideIcon; children: ReactNode; checked?: boolean }) => <DropdownMenu.Item onSelect={onSelect} className="flex h-10 cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 text-sm outline-none data-[highlighted]:bg-sunken">{Icon && <Icon className="size-4 text-muted" aria-hidden />}<span className="flex-1">{children}</span>{checked && <Check className="size-4" aria-hidden />}</DropdownMenu.Item>;
export const Tip = ({ text, children }: { text: ReactNode; children: ReactNode }) => <RTooltip.Provider delayDuration={200}><RTooltip.Root><RTooltip.Trigger asChild>{children}</RTooltip.Trigger><RTooltip.Portal><RTooltip.Content sideOffset={6} className="z-50 max-w-64 rounded-control bg-inverse px-3 py-2 text-sm text-on-inverse">{text}</RTooltip.Content></RTooltip.Portal></RTooltip.Root></RTooltip.Provider>;

/** Tables become stacked rows on a phone instead of scrolling sideways. */
export function Table<T>({ rows, cols, rowKey, href, empty }: { rows: T[]; rowKey: (r: T) => string; href?: (r: T) => string; empty?: ReactNode; cols: { head: string; cell: (r: T) => ReactNode; right?: boolean; main?: boolean; hideSm?: boolean }[] }) {
  if (!rows.length) return <>{empty}</>;
  const go = (r: T, c: ReactNode, main?: boolean) => (href && main ? <Link href={href(r)} className="font-medium after:absolute after:inset-0 hover:underline">{c}</Link> : c);
  return (
    <div className="md:overflow-x-auto"><table className="block text-sm md:table">
      <thead className="hidden md:table-header-group"><tr className="border-b border-line text-left text-muted">{cols.map((c) => <th key={c.head} scope="col" className={cx("px-4 py-2.5 font-medium xl:px-5", c.right && "text-right")}>{c.head}</th>)}</tr></thead>
      <tbody className="block md:table-row-group">{rows.map((r) => <tr key={rowKey(r)} className={cx("relative flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-3 last:border-0 md:table-row md:p-0", href && "hover:bg-sunken")}>{cols.map((c) => <td key={c.head} className={cx("md:px-4 md:py-3 xl:px-5", c.right && "num whitespace-nowrap md:text-right", c.main && "w-full md:w-auto", c.hideSm && "hidden md:table-cell")}>{go(r, c.cell(r), c.main)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
