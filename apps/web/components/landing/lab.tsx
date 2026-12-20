"use client";
import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Shuffle } from "lucide-react";
import { DEFAULT_CONFIG, DEFAULT_PARAMS, makeQubo, makeTrips, planDispatch, randomLane, simulateRush, solveGreedy, type Lane, type Pt, type RushResult, type StrategyMetrics, type Trip } from "@kiranaq/dispatch-engine";
import { LanePlan, offset } from "@/components/lane-plan";
import { Button, Segmented } from "@/components/ui";
import { SolverTable } from "@/components/solver-table";
import { HUB } from "@/lib/demo-lane";

type Mode = "greedy" | "kiranaq";
interface Run { lane: Lane; trips: Record<Mode, Trip[]>; rows: StrategyMetrics[]; variables: number; rush: Record<"one_by_one" | "greedy" | "kiranaq", RushResult> }
const CFG = { ...DEFAULT_CONFIG, exactLimitMs: 250 };
function solve(seed: number, orders: number, riders: number): Run {
  const lane = randomLane(seed, orders, riders, 4), r = planDispatch(lane, CFG), all = makeTrips(lane, DEFAULT_PARAMS), g = solveGreedy(lane, all, makeQubo(lane, DEFAULT_PARAMS, all));
  return { lane, trips: { kiranaq: r.chosen.map((i) => r.trips[i]!), greedy: g.plans.map((i) => all[i]!) }, rows: r.strategies, variables: r.qubo.variables, rush: { one_by_one: simulateRush(lane, "one_by_one"), greedy: simulateRush(lane, "greedy"), kiranaq: simulateRush(lane, "kiranaq") } };
}
const NAMES = ["Corner store", "Provisions", "Fruit stall", "Bakery"], stretch = (p: Pt) => offset(HUB, p.x - 65, p.y - 10);
interface Leg { at: number; p: Pt }
/** The test lane's shops stand within 130 m, too close to label, so the drawing spaces them out in the same order. Times come from the planner. */
const SPOTS: Pt[] = [{ x: -125, y: 45 }, { x: -5, y: -25 }, { x: 125, y: 45 }, { x: 245, y: -25 }];
const spot = (l: Lane, i: number) => SPOTS[l.shops.map((p, k) => [p.x, k] as const).sort((a, b) => a[0] - b[0]).findIndex((x) => x[1] === i)]!;
const yard = (p: Pt): Pt => ({ x: (p.x - 65) * 2.4 + 60, y: 10 });
function legs(l: Lane, t: Trip): Leg[] { return [{ at: l.riders[t.rider]!.ready, p: yard(l.riders[t.rider]!.at) }, ...t.shopSeq.map((s, i) => ({ at: t.shopEta[i]!, p: spot(l, s) })), ...t.dropSeq.map((o, i) => ({ at: t.eta[i]!, p: l.orders[o]!.at }))]; }
/** Where a rider is at minute `m`, turning the same corners as the drawn route. */
function where(ls: Leg[], m: number): Pt {
  const i = ls.findIndex((x) => x.at > m);
  if (i === -1) return ls.at(-1)!.p;
  if (i === 0) return ls[0]!.p;
  const a = ls[i - 1]!, b = ls[i]!, dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, total = Math.abs(dx) + Math.abs(dy) || 1, go = Math.min(1, Math.max(0, (m - a.at) / (b.at - a.at || 1))) * total, hFirst = i % 2 === 1, first = Math.abs(hFirst ? dx : dy);
  const f = Math.min(1, go / (first || 1)), s = Math.max(0, go - first) / ((hFirst ? Math.abs(dy) : Math.abs(dx)) || 1);
  return hFirst ? { x: a.p.x + dx * (first ? f : 1), y: a.p.y + dy * s } : { x: a.p.x + dx * s, y: a.p.y + dy * (first ? f : 1) };
}

/** Runs the real planner in the visitor's browser on a made-up lane. */
export function LaneLab() {
  const [seed, setSeed] = useState(1003), [orders, setOrders] = useState(8), [riders, setRiders] = useState(3), [mode, setMode] = useState<Mode>("kiranaq"), [run, setRun] = useState<Run | null>(null), [t, setT] = useState(0), [play, setPlay] = useState(false);
  useEffect(() => { const h = setTimeout(() => { setRun(solve(seed, orders, riders)); setT(0); }, 60); return () => clearTimeout(h); }, [seed, orders, riders]);
  const trips = run?.trips[mode] ?? [], end = Math.ceil(Math.max(10, ...trips.map((x) => x.end)));
  useEffect(() => {
    if (!play) return;
    let last = performance.now(), id = requestAnimationFrame(function tick(now) { const dt = (now - last) / 1000; last = now; setT((v) => { const n = v + dt * 1.6; if (n >= end) { setPlay(false); return end; } return n; }); id = requestAnimationFrame(tick); });
    return () => cancelAnimationFrame(id);
  }, [play, end]);
  const view = useMemo(() => run && { shops: run.lane.shops.map((_, i) => ({ id: `s${i}`, name: NAMES[i] ?? `Shop ${i + 1}`, ...stretch(spot(run.lane, i)), side: "bottom" as const })) }, [run]);
  if (!run || !view) return <div className="h-[34rem] rounded-card bg-sunken" aria-busy="true" />;
  const served = new Set(trips.flatMap((x) => x.dropSeq)), arrive = new Map(trips.flatMap((x) => x.dropSeq.map((o, i) => [o, x.eta[i]!] as const)));
  const drops = run.lane.orders.map((o, i) => ({ id: `o${i}`, ...stretch(o.at), label: !served.has(i) ? "next wave" : arrive.get(i)! <= t ? "delivered" : `${Math.round(arrive.get(i)!)} min` }));
  const r1 = run.rush.one_by_one, r3 = run.rush.kiranaq, share = (r: RushResult) => `${r.onTime} of ${r.orders}`;
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[1.35fr_1fr]">
      <div className="min-w-0">
        <LanePlan label={`${trips.length} trips on a made-up lane at minute ${Math.round(t)}`} className="h-[26rem] sm:h-[30rem]" shops={view.shops} drops={drops} routes={trips.map((x, i) => ({ id: `${mode}${i}`, second: i % 2 === 1, points: legs(run.lane, x).map((l) => stretch(l.p)) }))} riders={trips.map((x, i) => ({ id: `r${i}`, name: `R${x.rider + 1}`, ...stretch(where(legs(run.lane, x), t)) }))} />
        <div className="mt-4 flex items-center gap-4"><Button variant="accent" icon={play ? Pause : Play} onClick={() => { if (t >= end) setT(0); setPlay(!play); }}>{play ? "Pause" : "Send the riders"}</Button><input type="range" min={0} max={end} step={0.1} value={t} aria-label="Minute" onChange={(e) => { setPlay(false); setT(Number(e.target.value)); }} className="h-11 min-w-0 flex-1 accent-[var(--kq-accent)]" /><span className="num w-16 text-right text-sm font-medium">{Math.floor(t)} min</span></div>
      </div>
      <div className="min-w-0 space-y-6">
        <div className="space-y-4">{([["Orders waiting", orders, setOrders, 3, 12], ["Riders free", riders, setRiders, 1, 5]] as const).map(([label, v, set, lo, hi]) => <label key={label} className="block"><span className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className="num font-medium">{v}</span></span><input type="range" min={lo} max={hi} value={v} onChange={(e) => set(Number(e.target.value))} className="h-9 w-full accent-[var(--kq-accent)]" /></label>)}<div className="flex flex-wrap items-center gap-3"><Segmented label="Show the plan from" value={mode} onChange={setMode} options={[{ id: "greedy", label: "Greedy" }, { id: "kiranaq", label: "KiranaQ" }]} /><Button variant="ghost" icon={Shuffle} onClick={() => setSeed((s) => s + 1)}>Another lane</Button></div></div>
        <SolverTable rows={run.rows} />
        <div className="border-t border-line pt-4"><p className="font-medium">Until every order is out, {share(r3)} arrive within 10 minutes.</p><p className="mt-1 text-sm text-muted">Sending one order at a time, {share(r1)} do.</p><p className="mt-3 text-sm text-muted">Shops are drawn further apart than they are. Computed in your browser just now, on a made-up lane (seed {seed}) with {run.variables} possible trips. Riders are assumed to cover 250 m a minute on a street grid. Real traffic will differ.</p></div>
      </div>
    </div>
  );
}
