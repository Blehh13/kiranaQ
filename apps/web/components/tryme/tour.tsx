"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronDown, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Mark, ThemeToggle } from "@/components/shell";
import { Button, ButtonLink, cx, IconButton, Menu, MenuItem } from "@/components/ui";
import { plural } from "@/lib/format";
import { find, play } from "./play";
import type { Recording } from "./recording";
import { count, minutes, type Place, type Script, type Stop } from "./script";
import { SIDES } from "./sides";
import { Stage } from "./stage";

type Step = { kind: "intro" | "outro" | "stop"; s: number; i: number; n: number; stop: Stop | null };
interface Box { left: number; top: number; width: number; height: number }
const GAP = 16, EDGE = 12, PAD = 9;

const flatten = (t: Script): Step[] => { let n = 0; return [{ kind: "intro", s: 0, i: -1, n: 0, stop: null }, ...t.screens.flatMap((x, s) => x.stops.map((stop, i): Step => ({ kind: "stop", s, i, n: ++n, stop }))), { kind: "outro", s: t.screens.length - 1, i: t.screens.at(-1)!.stops.length - 1, n, stop: null }]; };
const same = (a: Box, b: Box) => (["left", "top", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.5);
/** The part of the target that the frame shows. */
function clip(r: DOMRect, f: DOMRect): Box { const left = Math.max(r.left - PAD, f.left + 3), top = Math.max(r.top - PAD, f.top + 3); return { left, top, width: Math.max(0, Math.min(r.right + PAD, f.right - 3) - left), height: Math.max(0, Math.min(r.bottom + PAD, f.bottom - 3) - top) }; }
function reveal(el: HTMLElement, stage: HTMLElement) {
  let box = el.parentElement; while (box && box !== stage && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box || box === stage) return;
  const b = box.getBoundingClientRect(), e = el.getBoundingClientRect(), room = box.clientHeight, at = e.top - b.top + box.scrollTop, top = Math.max(0, Math.min(e.height + 120 > room ? at - 72 : at - (room - e.height) / 2, box.scrollHeight - room));
  if (Math.abs(top - box.scrollTop) > 2) box.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
/** Beside the target where there is room, and over its corner where there is not. */
function place(r: Box | null, w: number, h: number, want: Place | undefined, vw: number, vh: number) {
  const x = (v: number) => Math.max(EDGE, Math.min(v, vw - EDGE - w)), y = (v: number) => Math.max(56 + EDGE, Math.min(v, vh - EDGE - h));
  if (!r) return { left: x((vw - w) / 2), top: y(vh - h - 48) };
  const right = r.left + r.width, bottom = r.top + r.height, mx = x((r.left + right - w) / 2), my = y((r.top + bottom - h) / 2);
  const at: Record<Place, { ok: boolean; left: number; top: number }> = { right: { ok: right + GAP + w <= vw - EDGE, left: right + GAP, top: my }, left: { ok: r.left - GAP - w >= EDGE, left: r.left - GAP - w, top: my }, bottom: { ok: bottom + GAP + h <= vh - EDGE, left: mx, top: bottom + GAP }, top: { ok: r.top - GAP - h >= 56 + EDGE, left: mx, top: r.top - GAP - h } };
  const side = [...(want ? [want] : []), "right", "left", "bottom", "top"].find((s) => at[s as Place].ok) as Place | undefined;
  return side ? { left: at[side].left, top: at[side].top } : { left: x(right - w - 20), top: y(bottom - h - 20) };
}

/** Walks through real screens one note at a time. The order of things follows MastryHub's /tryme; see THIRD_PARTY.md. */
export function Tour({ script, recording, views }: { script: Script; recording: Recording; views: Record<string, ComponentType> }) {
  const steps = useMemo(() => flatten(script), [script]), total = count(script), router = useRouter(), [idx, setIdx] = useState(0), [on, setOn] = useState(false), [mount, setMount] = useState(0), [rect, setRect] = useState<Box | null>(null), [lost, setLost] = useState(false), [nudge, setNudge] = useState(0), [size, setSize] = useState({ w: 368, h: 230 }), [view, setView] = useState({ w: 1280, h: 800 });
  const step = steps[idx]!, screen = script.screens[step.s]!, key = `${screen.id}:${mount}`, chapter = script.chapters.findIndex((c) => c.id === screen.chapter), phone = view.w < 768;
  const stage = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null), focus = useRef<HTMLElement | null>(null), seen = useRef({ key: "", upto: -1, idx: 0 }), work = useRef(Promise.resolve()), alive = useRef("");
  const go = useCallback((n: number) => { setNudge(0); setIdx(Math.max(0, Math.min(steps.length - 1, n))); }, [steps.length]), next = useCallback(() => go(idx + 1), [go, idx]), back = useCallback(() => go(idx - 1), [go, idx]);
  const first = (c: string) => steps.findIndex((x) => x.kind === "stop" && script.screens[x.s]!.chapter === c);

  /* Where you are lives in the address, so a refresh or a shared link opens the same note. */
  useEffect(() => { const n = Number(new URLSearchParams(location.search).get("step")); if (Number.isInteger(n) && n > 1 && n <= steps.length) setIdx(n - 1); setOn(true); }, [steps.length]);
  useEffect(() => { if (!on) return; const u = new URL(location.href); if (idx) u.searchParams.set("step", String(idx + 1)); else u.searchParams.delete("step"); if (u.href !== location.href) history.replaceState(history.state, "", u); }, [idx, on]);
  useEffect(() => { const f = () => setView({ w: innerWidth, h: innerHeight }); f(); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.target as Element | null)?.closest?.("input,textarea,select,[role=menu]")) return; if (e.key === "ArrowRight") { e.preventDefault(); next(); } else if (e.key === "ArrowLeft") { e.preventDefault(); back(); } };
    addEventListener("keydown", f); return () => removeEventListener("keydown", f);
  }, [next, back]);

  /* Bring the screen to where this note needs it. Going back past something that was pressed starts the screen again. */
  useEffect(() => {
    if (!on || step.i < 0 || !stage.current) return;
    const s = seen.current, stops = screen.stops, behind = idx < s.idx; s.idx = idx;
    if (s.key === key && s.upto > step.i && stops.slice(step.i + 1, s.upto + 1).some((x) => x.run)) { setMount((m) => m + 1); return; }
    if (s.key !== key) { s.key = key; s.upto = -1; alive.current = key; work.current = Promise.resolve(); }
    const calm = behind || matchMedia("(prefers-reduced-motion: reduce)").matches, root = stage.current;
    for (let i = s.upto + 1; i <= step.i; i++) { const acts = stops[i]!.run; if (acts) work.current = work.current.then(() => play(root, acts, calm || i < step.i, () => alive.current === key)); }
    s.upto = Math.max(s.upto, step.i);
  }, [idx, on, key, step.i, screen]);
  useEffect(() => () => { alive.current = ""; seen.current.key = ""; }, []);

  /* Follow the target. This runs only while something moves, with a slow check for screens that change by themselves. */
  const at = step.stop?.at;
  useEffect(() => { setRect(null); if (scroller.current) scroller.current.scrollTop = 0; }, [key]);
  useEffect(() => {
    setLost(false); if (!on || !at) { setRect(null); return; }
    const root = stage.current!, late = setTimeout(() => setLost(true), 4_000); let raf = 0, still = 0, last: Box | null = null, held: HTMLElement | null = null;
    const look = () => {
      const e = find(root, at); if (!e) return true;
      if (e !== held) { if (held) ro.unobserve(held); ro.observe(e); held = e; reveal(e, root); clearTimeout(late); }
      const b = clip(e.getBoundingClientRect(), root.getBoundingClientRect()); if (last && same(last, b)) return false;
      last = b; setRect(b); setLost(false); return true;
    };
    const tick = () => { raf = 0; still = look() ? 0 : still + 1; if (still < 20) raf = requestAnimationFrame(tick); }, wake = () => { still = 0; if (!raf) raf = requestAnimationFrame(tick); };
    const ro = new ResizeObserver(() => { if (held) reveal(held, root); wake(); }); ro.observe(root); root.addEventListener("scroll", wake, { passive: true, capture: true }); wake();
    const beat = setInterval(() => { if (!raf && look()) wake(); }, 400);
    return () => { cancelAnimationFrame(raf); clearInterval(beat); clearTimeout(late); ro.disconnect(); root.removeEventListener("scroll", wake, { capture: true }); };
  }, [on, at, key]);

  useLayoutEffect(() => { const e = card.current; if (!e) return; const f = () => setSize({ w: e.offsetWidth, h: e.offsetHeight }), ro = new ResizeObserver(f); f(); ro.observe(e); return () => ro.disconnect(); }, [idx]);
  useEffect(() => { const t = setTimeout(() => focus.current?.focus({ preventScroll: true }), 60); return () => clearTimeout(t); }, [idx, on]);
  const hold = useCallback((e: HTMLElement | null) => { focus.current = e; }, []), reading = step.kind === "stop", ready = reading && (rect || lost), pos = place(rect, size.w, size.h, step.stop?.place, view.w, view.h);

  return (
    <div className="fixed inset-0 flex flex-col bg-sunken">
      <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-bg px-3 sm:px-4">
        <Link href="/tryme" aria-label="All sides of the tour" className="inline-flex size-9 items-center justify-center"><Mark /></Link>
        <h1 className="sr-only">KiranaQ guided tour: {script.role}. Sample data.</h1>
        <Menu trigger={<button type="button" className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-control px-2 text-sm font-medium hover:bg-sunken"><span className="truncate">{script.person}<span className="hidden font-normal text-muted sm:inline">, {script.role.toLowerCase()}</span></span><ChevronDown className="size-4 shrink-0 text-muted" aria-hidden /><span className="sr-only">Switch sides</span></button>}>{SIDES.map((x) => <MenuItem key={x.id} checked={x.id === script.id} onSelect={() => { if (x.id !== script.id) router.push(x.href); }}>{x.person}, {x.role.toLowerCase()}</MenuItem>)}</Menu>
        <nav aria-label="Chapters" className="mx-auto hidden md:block"><ol className="flex items-center">{script.chapters.map((c, i) => { const a = first(c.id), b = i + 1 < script.chapters.length ? first(script.chapters[i + 1]!.id) : steps.length - 1, done = idx >= b, now = reading && i === chapter; return <li key={c.id} className="flex items-center"><button type="button" onClick={() => go(a)} aria-current={now ? "step" : undefined} className={cx("flex h-9 items-center gap-2 rounded-control px-2 text-sm hover:bg-sunken", now ? "font-medium" : "text-muted")}><span aria-hidden className={cx("num grid size-6 place-items-center rounded-[6px] text-xs font-semibold", done ? "bg-inverse text-on-inverse" : now ? "bg-accent text-on-accent ring-1 ring-ink" : "border border-line-strong text-ink")}>{done ? <Check className="size-3.5" /> : i + 1}</span><span className="hidden lg:inline">{c.label}</span></button>{i + 1 < script.chapters.length && <span aria-hidden className="mx-1 block h-[5px] w-6 overflow-hidden rounded-full border border-line-strong lg:w-12"><span className="block h-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(1, (idx - a + 1) / (b - a))) * 100}%` }} /></span>}</li>; })}</ol></nav>
        <div className="ml-auto flex items-center md:ml-0"><ThemeToggle /><Link href="/tryme" aria-label="Leave the tour" title="Leave the tour" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-sunken"><X className="size-[1.125rem]" aria-hidden /></Link></div>
      </header>

      <div className="min-h-0 flex-1 p-2 md:p-5"><div className="flex h-full flex-col overflow-hidden rounded-card border border-line-strong bg-bg"><div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-line bg-card px-3 text-xs text-muted"><span className="truncate font-mono">{screen.path}</span><span className="shrink-0 rounded-full border border-line-strong px-2 py-0.5">Sample data</span></div>
        {on ? <Stage key={script.id} screen={screen} scene={recording[screen.scene]!} view={views[screen.view]!} mount={key} stage={stage} scroller={scroller} onStray={() => { if (reading) setNudge((n) => n + 1); }} /> : <div className="flex-1" />}</div></div>

      {reading && rect && <button type="button" tabIndex={-1} aria-hidden onClick={next} onWheel={(e) => scroller.current?.scrollBy({ top: e.deltaY })} className="kq-spot" style={rect}><span className="num absolute -top-4 -left-4 grid size-7 place-items-center rounded-full border-2 border-[#0b0b0b] bg-accent text-xs font-semibold text-on-accent">{step.n}</span></button>}
      {!reading && <div aria-hidden className="absolute inset-x-0 top-14 bottom-0 z-25 bg-[#090909]/55" />}
      {step.kind === "intro" && <Centre label={script.intro.title}><Intro script={script} total={total} phone={phone} onStart={next} hold={hold} /></Centre>}
      {step.kind === "outro" && <Centre label={script.outro.title}><Outro script={script} total={total} onBack={back} onAgain={() => go(0)} hold={hold} /></Centre>}

      {reading && <div ref={card} role="dialog" aria-label={step.stop!.title} className={cx("z-30 flex flex-col border-line-strong bg-raised", phone ? "relative h-[15rem] shrink-0 border-t" : "fixed w-[23rem] rounded-card border shadow-xl transition-opacity duration-150", !phone && !ready && "opacity-0")} style={phone ? undefined : pos}>
        <div key={idx} aria-live="polite" className="kq-fade-in min-h-0 flex-1 overflow-y-auto px-5 pt-4"><p className="flex justify-between gap-3 text-xs text-muted"><span>{screen.name}</span><span className="num">{step.n} of {total}</span></p><h2 className="mt-1.5 text-lg">{step.stop!.title}</h2><p className="mt-1.5 text-[0.9375rem] text-muted">{step.stop!.body}</p></div>
        <div className="flex items-center justify-between gap-3 px-5 pt-3 pb-4"><span aria-hidden className="flex gap-1.5">{screen.stops.map((_, i) => <span key={i} className={cx("size-2 rounded-full border border-ink", i <= step.i && "bg-accent")} />)}</span><span className="flex items-center gap-1"><IconButton icon={ArrowLeft} label="Back" className="size-9" onClick={back} /><button key={nudge} ref={hold} type="button" onClick={next} className={cx("inline-flex h-10 items-center gap-2 rounded-control bg-accent px-5 font-medium text-on-accent hover:brightness-95", nudge > 0 && "kq-nudge")}>Next<ArrowRight className="size-4" aria-hidden /></button></span></div>
      </div>}
    </div>
  );
}

const Centre = ({ label, children }: { label: string; children: ReactNode }) => <div role="dialog" aria-label={label} className="fixed inset-x-0 top-14 bottom-0 z-30 flex overflow-y-auto p-4"><div className="kq-fade-in m-auto w-full max-w-[34rem] rounded-card border border-line-strong bg-raised">{children}</div></div>;
/** The tour set out like a shop's bill: what you get, how many of each, and the total. */
const Bill = ({ script, total, done }: { script: Script; total: number; done?: boolean }) => <dl className="num border-y border-dashed border-line-strong py-3 text-sm">{script.chapters.map((c) => <div key={c.id} className="flex items-baseline gap-2 py-1"><dt className="flex items-center gap-2">{done && <Check className="size-4" aria-label="Seen" />}{c.label}</dt><span aria-hidden className="flex-1 border-b border-dotted border-line-strong" /><dd className="text-muted">{plural(script.screens.filter((s) => s.chapter === c.id).reduce((n, s) => n + s.stops.length, 0), "stop")}</dd></div>)}<div className="mt-2 flex justify-between pt-1 font-semibold"><dt>{done ? "Total, all seen" : "Total"}</dt><dd>{plural(total, "stop")}, about {minutes(script)} min</dd></div></dl>;

function Intro({ script, total, phone, onStart, hold }: { script: Script; total: number; phone: boolean; onStart: () => void; hold: (e: HTMLElement | null) => void }) {
  return <div className="p-6 sm:p-8"><p className="text-sm text-muted">You are {script.person}, {script.place}</p><h2 className="mt-2 text-3xl">{script.intro.title}</h2><p className="mt-3 text-muted">{script.intro.body}</p><div className="my-6"><Bill script={script} total={total} /></div>
    <button ref={hold} type="button" onClick={onStart} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-control bg-accent px-6 font-medium text-on-accent hover:brightness-95">{script.cta}<ArrowRight className="size-4" aria-hidden /></button>
    <p className="mt-4 text-sm text-muted">{phone ? "Each note explains the part inside the yellow line. Tap Next, or tap inside the line, to go on." : "Each note explains the part inside the yellow line. Press Next, click inside the line, or use the left and right arrow keys."}</p></div>;
}
function Outro({ script, total, onBack, onAgain, hold }: { script: Script; total: number; onBack: () => void; onAgain: () => void; hold: (e: HTMLElement | null) => void }) {
  const others = SIDES.filter((x) => x.id !== script.id);
  return <div className="p-6 sm:p-8"><h2 className="text-3xl">{script.outro.title}</h2><p className="mt-3 text-muted">{script.outro.body}</p><div className="my-6"><Bill script={script} total={total} done /></div>
    <div className="grid gap-2 sm:grid-cols-2"><ButtonLink ref={hold} href={`/register?role=${script.outro.as}`} size="lg" variant="accent">{script.outro.join}</ButtonLink><ButtonLink href="/demo" size="lg" variant="outline">Try it with live buttons</ButtonLink></div>
    <p className="mt-6 text-sm text-muted">See the same evening as</p><ul className="mt-2 grid gap-2 sm:grid-cols-2">{others.map((x) => <li key={x.id}><Link href={x.href} className="flex items-center justify-between gap-3 rounded-control border border-line px-4 py-3 text-sm hover:border-ink"><span><span className="block font-medium">{x.person}</span><span className="text-muted">{x.role}</span></span><ArrowRight className="size-4" aria-hidden /></Link></li>)}</ul>
    <div className="mt-5 flex justify-between"><Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>Back</Button><Button size="sm" variant="ghost" icon={RotateCcw} onClick={onAgain}>Start over</Button></div></div>;
}
