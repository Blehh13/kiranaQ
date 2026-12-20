"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Bike, Check, FastForward, Link2, RotateCcw, ShoppingBasket, Store } from "lucide-react";
import { toast } from "sonner";
import { formatQty, type Unit } from "@kiranaq/shared";
import { Logo, ThemeToggle } from "@/components/shell";
import { Badge, Button, Card, cx, IconButton, Note, Status } from "@/components/ui";
import { CheckList } from "@/components/proof-bits";
import { LanePlan, type PlanRoute } from "@/components/lane-plan";
import { SolverTable } from "@/components/solver-table";
import { api, useApi } from "@/lib/client";
import { HOMES, HUB, SHOPS } from "@/lib/demo-lane";
import { LANG_LABEL, ms, plural, rupees, time } from "@/lib/format";
import type { Demo, Proof, Strategy } from "@/lib/types";

const KEY = "kq-demo";
type L = { name: string; qtyMilli: number; unit: Unit };
const q = (l: { qtyMilli: number | null; unit: Unit | null }) => (l.qtyMilli && l.unit ? formatQty(l.qtyMilli, l.unit) : "");
const Rows = ({ rows }: { rows: [ReactNode, ReactNode][] }) => <ul className="divide-y divide-line">{rows.map(([a, b], i) => <li key={i} className="flex items-baseline justify-between gap-4 py-2.5 text-sm"><span>{a}</span><span className="num shrink-0 text-right font-medium">{b}</span></li>)}</ul>;
const Hash = ({ h }: { h: string }) => <code className="font-mono text-xs text-muted">{h.slice(0, 10)}…{h.slice(-4)}</code>;

/* Every panel below shows what the server returned for that step. */
const PANEL: Record<string, (d: any) => ReactNode> = { // eslint-disable-line @typescript-eslint/no-explicit-any -- each step returns its own shape
  speak: (d: { text: string; lang: string; parseMs: number; lines: { heard: string; product: string; qtyMilli: number; unit: Unit; confidence: number }[] }) => <><blockquote className="text-xl leading-snug font-medium">“{d.text}”</blockquote><p className="mt-2 mb-4 text-sm text-muted">Read as {LANG_LABEL[d.lang] ?? d.lang} in {ms(d.parseMs)}, with rules and no language model.</p><Rows rows={d.lines.map((l) => [<><span className="text-muted">“{l.heard}”</span> is {l.product}</>, `${q(l)} · ${Math.round(l.confidence * 100)}% sure`])} /></>,
  confirm: (d: { code: string; totalPaise: number; needsPooling: boolean; items: (L & { totalPaise: number })[] }) => <><Rows rows={[...d.items.map((l) => [<>{q(l)} {l.name}</>, rupees(l.totalPaise)] as [ReactNode, ReactNode]), [<strong key="t">Order {d.code}</strong>, rupees(d.totalPaise)]]} />{d.needsPooling && <p className="mt-3 text-sm text-muted">No single shop has everything, so the lane has to fill this together.</p>}</>,
  query: (d: { shops: { shop: string; offers: L[] }[]; note: string }) => <><Rows rows={d.shops.map((s) => [s.shop, s.offers.length ? s.offers.map((o) => `${q(o)} ${o.name}`).join(", ") : <span key="n" className="font-normal text-muted">Nothing to offer</span>])} /><p className="mt-3 text-sm text-muted">{d.note}</p></>,
  hold: (d: { holds: (L & { shop: string; expiresAt: string })[] }) => <><Rows rows={d.holds.map((h) => [<>{h.shop}: {q(h)} {h.name}</>, `until ${time(h.expiresAt)}`])} /><p className="mt-3 text-sm text-muted">If the order does not go ahead, the stock goes back on the shelf by itself.</p></>,
  rush: (d: { orders: { customer: string; text: string; code: string; items: number; totalPaise: number }[] }) => <ul className="space-y-4">{d.orders.map((o) => <li key={o.code}><p className="font-medium">{o.customer}: “{o.text}”</p><p className="text-sm text-muted">Order {o.code}, {plural(o.items, "item")}, {rupees(o.totalPaise)}</p></li>)}</ul>,
  plan: (d: { orders: number; trips: number; strategies: Strategy[]; assignments: { rider: string; orders: string[]; shops: string[]; costMin: number }[] }) => <><Rows rows={d.assignments.map((a) => [<>{a.rider} visits {a.shops.join(", ")}</>, plural(a.orders.length, "order")])} /><div className="mt-5"><SolverTable rows={d.strategies} /></div></>,
  pack: (d: { packed: { shop: string; rider: string; lines: (L & { order: string })[] }[] }) => <ul className="space-y-4">{d.packed.map((p, i) => <li key={i}><p className="font-medium">{p.shop}, for {p.rider}</p><p className="text-sm text-muted">{p.lines.map((l) => `${q(l)} ${l.name}`).join(", ")}</p></li>)}</ul>,
  start: (d: { trips: { rider: string; stops: { kind: string; title: string }[] }[] }) => <div className="space-y-5">{d.trips.map((t) => <div key={t.rider}><p className="font-medium">{t.rider}</p><ol className="mt-1 text-sm text-muted">{t.stops.map((s, i) => <li key={i}>{i + 1}. {s.kind === "pickup" ? "Collect at" : "Deliver to"} {s.title}</li>)}</ol></div>)}</div>,
  pickup: (d: { entries: { sequence: number; from: string; to: string; amountPaise: number; hash: string; previousHash: string }[] }) => !d.entries.length ? <p className="text-muted">Every item came from the shop that took the order, so nobody owes anybody.</p> : <ul className="divide-y divide-line">{d.entries.map((e) => <li key={e.sequence} className="py-3"><div className="flex justify-between gap-4 text-sm"><span>{e.from} owes {e.to}</span><span className="num font-medium">{rupees(e.amountPaise)}</span></div><p className="mt-1 flex flex-wrap items-center gap-1.5"><Hash h={e.previousHash} /><Link2 className="size-3.5" aria-label="links to" /><Hash h={e.hash} /></p></li>)}</ul>,
  deliver: (d: { proofs: { order: string; rider: string; status: string; distanceM: number | null; proofId: string }[] }) => <ul className="divide-y divide-line">{d.proofs.map((p) => <li key={p.proofId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span>{p.order}, by {p.rider}{p.distanceM != null && `, ${Math.round(p.distanceM)} m from the door`}</span><Status s={p.status} /></li>)}</ul>,
  verify: (d: { proofId: string; status: string; checks: Proof["checks"]; tampered: { change: string; status: string; checks: Proof["checks"] } }) => <div className="grid gap-x-8 gap-y-5 md:grid-cols-2"><div><p className="mb-1 flex items-center gap-2 font-medium">As signed <Status s={d.status} /></p><CheckList checks={d.checks} /><a className="text-sm font-medium underline underline-offset-4" href={`/verify/${d.proofId}`} target="_blank" rel="noreferrer">Open the public check</a></div><div><p className="mb-1 flex items-center gap-2 font-medium">Altered <Status s={d.tampered.status} /></p><p className="text-sm text-muted">{d.tampered.change}.</p><CheckList checks={d.tampered.checks} /></div></div>,
  sign: (d: { signed: number; chain: { ok: boolean; checked: number } }) => <p>{plural(d.signed, "entry", "entries")} signed by both shops. {d.chain.ok ? `The whole chain of ${d.chain.checked} still checks out.` : "The chain has a problem."}</p>,
  net: (d: { entries: number; grossPaise: number; netPaise: number; transfers: { from: string; to: string; amountPaise: number; entries: number; uri: string }[]; note: string }) => <><Rows rows={d.transfers.map((t) => [<>{t.from} pays {t.to}</>, rupees(t.amountPaise)])} /><p className="mt-3 text-sm text-muted">{plural(d.entries, "entry", "entries")} worth {rupees(d.grossPaise)} became {plural(d.transfers.length, "transfer")} worth {rupees(d.netPaise)}. {d.note}</p></>,
  settle: (d: { settled: { from: string; to: string; amountPaise: number }[]; note: string }) => <><Rows rows={d.settled.map((t) => [<>{t.from} paid {t.to}</>, <span key="a" className="inline-flex items-center gap-2">{rupees(t.amountPaise)}<Status s="settled" /></span>])} /><p className="mt-3 text-sm text-muted">{d.note}</p></>,
};

function routes(d: Demo): { routes: PlanRoute[]; on: Set<string> } {
  const get = (id: string) => d.steps.find((s) => s.id === id && s.done)?.detail as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- same reason as PANEL
  const plan = get("plan"), offers = get("hold") as { holds: { shop: string }[] } | undefined, home = new Map<string, string>();
  if (get("confirm")) home.set(get("confirm").code, "priya");
  for (const o of (get("rush")?.orders ?? []) as { customer: string; code: string }[]) home.set(o.code, o.customer.split(" ")[0]!.toLowerCase());
  const shop = (n: string) => SHOPS.find((s) => s.name === n), rs = ((plan?.assignments ?? []) as { rider: string; shops: string[]; orders: string[] }[]).map((a, i) => ({ id: a.rider, second: i > 0, points: [HUB, ...a.shops.map(shop), ...a.orders.map((c) => HOMES.find((h) => h.id === home.get(c)))].filter((p) => !!p).filter((p, k, all) => !k || p.lat !== all[k - 1]!.lat || p.lng !== all[k - 1]!.lng) }));
  return { routes: rs, on: new Set(plan ? SHOPS.map((s) => s.id) : (offers?.holds ?? []).map((h) => shop(h.shop)?.id ?? "")) };
}

export function DemoView() {
  const [demo, setDemo] = useState<Demo | null>(null), [busy, setBusy] = useState(true), [at, setAt] = useState(0), health = useApi("health");
  const fresh = async () => { setBusy(true); try { const d = await api("demo.start"); localStorage.setItem(KEY, d.sandboxId); setDemo(d); setAt(0); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  useEffect(() => { const id = localStorage.getItem(KEY); if (!id) { setBusy(false); return; } api("demo.state", { id }).then((d) => { setDemo(d); setAt(Math.max(0, d.step - 1)); }, () => localStorage.removeItem(KEY)).finally(() => setBusy(false)); }, []);
  const next = async (all?: boolean) => {
    if (!demo) return;
    setBusy(true);
    try { let d = demo; do { d = await api("demo.step", { id: d.sandboxId }); setDemo(d); setAt(d.step - 1); if (all) await new Promise((r) => setTimeout(r, 650)); } while (all && d.step < d.steps.length); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const be = async (key: string) => { setBusy(true); try { await api("demo.persona", { id: demo!.sandboxId, body: { key, client: "web" } }); localStorage.setItem("kq-lane", demo!.laneId); location.href = "/app"; } catch (e) { toast.error((e as Error).message); setBusy(false); } };
  const step = demo?.steps[at], ended = demo && demo.step >= demo.steps.length, map = demo ? routes(demo) : null;
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg px-4 sm:px-8"><Logo /><div className="flex items-center gap-1">{demo && <IconButton icon={RotateCcw} label="Start a new demo lane" disabled={busy} onClick={() => void fresh()} />}<ThemeToggle /></div></header>
      <main className="mx-auto max-w-[78rem] px-4 py-8 sm:px-8">
        {!demo ? (
          <div className="mx-auto grid max-w-5xl items-center gap-10 pt-[4vh] lg:grid-cols-2"><div><h1 className="text-4xl sm:text-5xl">Follow one order from a sentence to a settled ledger</h1><p className="mt-5 text-lg text-muted">Priya wants milk, noodles and tomatoes. No shop on her street sells all three. You get a private copy of the lane and move it forward one step at a time.</p><p className="mt-4 text-muted">The parsing, planning, signing and netting all really run on the server. The people, signatures and payments are simulated, and say so everywhere. Your copy is deleted after 24 hours.</p>{health.data && !health.data.demo ? <Note className="mt-7">Demo mode is switched off on this server.</Note> : <Button size="lg" variant="accent" className="mt-7" busy={busy} onClick={() => void fresh()}>Start the walkthrough</Button>}<p className="mt-5 text-sm"><Link href="/tryme" className="font-medium underline decoration-accent decoration-2 underline-offset-[6px]">Or take the guided tour of the app, as a shopkeeper, customer or rider</Link></p></div><LanePlan label="Four shops and three homes around 8th Cross, Malleshwaram" className="h-[24rem]" shops={SHOPS} drops={HOMES} /></div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[19rem_1fr]">
            <ol className="order-2 lg:order-1" aria-label="Steps">{demo.steps.map((s, i) => <li key={s.id}><button type="button" disabled={!s.done} onClick={() => setAt(i)} aria-current={i === at ? "step" : undefined} className={cx("flex w-full gap-3 rounded-control px-2 py-2 text-left text-sm", i === at && s.done ? "bg-sunken font-medium" : "", s.done ? "hover:bg-sunken" : "text-faint")}><span className={cx("num grid size-6 shrink-0 place-items-center rounded-full text-xs", s.done ? "bg-inverse text-on-inverse" : i === demo.step ? "border-2 border-ink text-ink" : "border border-line-strong")}>{s.done ? <Check className="size-3.5" aria-label="Done" /> : i + 1}</span><span className="pt-0.5">{s.title}</span></button></li>)}</ol>
            <div className="order-1 min-w-0 space-y-5 lg:order-2">
              <div className="flex flex-wrap items-center gap-2"><Badge tone="accent">Simulated people, signatures and money</Badge><span className="text-sm text-muted">Step {Math.min(demo.step, demo.steps.length)} of {demo.steps.length}</span></div>
              <Card className="p-5 sm:p-6" aria-live="polite">{demo.step === 0 ? <><h1 className="text-2xl">The lane is ready</h1><p className="mt-2 max-w-[60ch] text-muted">Four shops have opened, two riders are waiting and stock is on the shelves. Press Next step and Priya will speak her order.</p></> : step && <><p className="text-sm text-muted">{step.actor}{step.ms != null && `, done in ${ms(step.ms)} on the server`}</p><h1 className="mt-1 mb-5 text-2xl">{step.title}</h1>{PANEL[step.id]?.(step.detail)}</>}</Card>
              <div className="sticky bottom-3 z-10 flex flex-wrap gap-2 rounded-card border border-line bg-raised p-2">{!ended ? <><Button variant="accent" className="flex-1 sm:flex-none" busy={busy} icon={ArrowRight} onClick={() => void next()}>Next step</Button><Button variant="ghost" icon={FastForward} disabled={busy} onClick={() => void next(true)}>Run to the end</Button></> : <><p className="flex-1 self-center px-2 text-sm">That is the whole loop. Step into the lane as any of its people below, or start again.</p><Button busy={busy} icon={RotateCcw} onClick={() => void fresh()}>Start again</Button></>}</div>
              {map && <LanePlan label={map.routes.length ? "The planned trips on the lane" : "The demo lane"} animate={step?.id === "plan"} key={step?.id === "plan" ? "plan" : "lane"} className="h-[22rem]" shops={SHOPS.map((s) => ({ ...s, dim: demo.step > 2 && !map.on.has(s.id) }))} drops={HOMES} routes={map.routes} />}
              <Card className="p-5"><h2 className="text-base">Step into the lane</h2><p className="mt-1 mb-4 max-w-[62ch] text-sm text-muted">Open the real app as one of these people. If you are signed in with your own account in this browser, you will be signed out of it.</p><div className="flex flex-wrap gap-2">{demo.personas.map((p) => <Button key={p.key} variant="outline" size="sm" disabled={busy} icon={p.role === "rider" ? Bike : p.role === "customer" ? ShoppingBasket : Store} onClick={() => void be(p.key)}>{p.shop ?? p.name}</Button>)}</div></Card>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
