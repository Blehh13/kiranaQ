"use client";
import { useId, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table2 } from "lucide-react";
import { cx } from "./ui";

/* Series are told apart by fill, outline and hatching, so they survive greyscale print and colour blindness. */
export type Ink = "accent" | "ink" | "hatch" | "grey";
export const Swatch = ({ ink }: { ink: Ink }) => <svg width="12" height="12" aria-hidden className="shrink-0"><rect x="0.75" y="0.75" width="10.5" height="10.5" rx="2" fill={ink === "accent" ? "var(--kq-accent)" : ink === "ink" ? "var(--kq-ink)" : ink === "grey" ? "var(--kq-line-strong)" : "var(--kq-card)"} stroke="var(--kq-ink)" strokeWidth="1.2" />{ink === "hatch" && <path d="M2 10 10 2M2 6 6 2M6 10l4-4" stroke="var(--kq-ink)" strokeWidth="1.1" />}</svg>;
export interface Series<T> { key: keyof T & string; label: string; ink: Ink }
const axis = { stroke: "var(--kq-line-strong)", tick: { fill: "var(--kq-muted)", fontSize: 12 }, tickLine: false } as const;
type P = { active?: boolean; label?: string | number; payload?: ReadonlyArray<{ payload?: Record<string, number | string | null> }> };

/** A chart with its source and period written on it, a legend when needed, and the same numbers as a table. */
export function ChartFrame<T extends object>({ title, sub, source, data, x, xLabel, series, fmt, children, right }: { title: string; sub?: string; source: string; data: T[]; x: (r: T) => string; xLabel: string; series: Series<T>[]; fmt: (v: number, key: string) => string; children: ReactNode; right?: ReactNode }) {
  const [table, setTable] = useState(false);
  return (
    <figure className="rounded-card border border-line bg-card p-5">
      <figcaption className="mb-4 flex items-start justify-between gap-3"><div><h2 className="text-base">{title}</h2>{sub && <p className="mt-0.5 max-w-[60ch] text-sm text-muted">{sub}</p>}{series.length > 1 && <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">{series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><Swatch ink={s.ink} />{s.label}</li>)}</ul>}</div><div className="flex items-center gap-2">{right}<button type="button" aria-pressed={table} onClick={() => setTable(!table)} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 text-sm text-muted hover:bg-sunken hover:text-ink"><Table2 className="size-4" aria-hidden />{table ? "Show chart" : "Show table"}</button></div></figcaption>
      {!data.length ? <p className="grid h-52 place-content-center text-center text-sm text-muted">Nothing was recorded in this period.</p> : table ? <div className="max-h-72 overflow-auto"><table className="text-sm"><thead><tr className="border-b border-line text-left text-muted"><th className="py-2 pr-4 font-medium">{xLabel}</th>{series.map((s) => <th key={s.key} className="py-2 pl-4 text-right font-medium">{s.label}</th>)}</tr></thead><tbody>{data.map((r, i) => <tr key={i} className="border-b border-line last:border-0"><td className="py-2 pr-4">{x(r)}</td>{series.map((s) => { const v = r[s.key] as number | null; return <td key={s.key} className="num py-2 pl-4 text-right">{v == null ? "No data" : fmt(v, s.key)}</td>; })}</tr>)}</tbody></table></div> : children}
      <p className="mt-3 text-xs text-faint">{source}</p>
    </figure>
  );
}
function Tipbox<T>({ p, x, series, fmt }: { p: P; x: (r: T) => string; series: Series<T>[]; fmt: (v: number, key: string) => string }) {
  const row = p.payload?.[0]?.payload as T | undefined;
  if (!p.active || !row) return null;
  return <div className="rounded-control border border-line bg-raised px-3 py-2 text-sm"><p className="mb-1 font-medium">{x(row)}</p>{series.map((s) => { const v = (row as Record<string, number | null>)[s.key]; return <p key={s.key} className="flex items-center gap-2 text-muted"><Swatch ink={s.ink} />{s.label}<span className="num ml-auto pl-4 font-medium text-ink">{v == null ? "No data" : fmt(v, s.key)}</span></p>; })}</div>;
}
interface PlotProps<T> { data: T[]; x: (r: T) => string; series: Series<T>[]; fmt: (v: number, key: string) => string; height?: number; whole?: boolean }
export function Bars<T extends object>({ data, x, series, fmt, height = 224, stacked, whole }: PlotProps<T> & { stacked?: boolean }) {
  const id = useId().replace(/:/g, "");
  return <div style={{ height }}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%" barGap={2}><defs><pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--kq-card)" /><line x1="0" y1="0" x2="0" y2="6" stroke="var(--kq-ink)" strokeWidth="2.2" /></pattern></defs><CartesianGrid vertical={false} stroke="var(--kq-line)" /><XAxis dataKey={(r: T) => x(r)} {...axis} axisLine={{ stroke: "var(--kq-line-strong)" }} minTickGap={18} /><YAxis {...axis} axisLine={false} width={46} allowDecimals={!whole} tickFormatter={(v: number) => fmt(v, "axis")} /><Tooltip cursor={{ fill: "var(--kq-sunken)" }} isAnimationActive={false} content={(p) => <Tipbox p={p as unknown as P} x={x} series={series} fmt={fmt} />} />{series.map((s, i) => <Bar key={s.key} dataKey={(r: T) => r[s.key] as number} isAnimationActive={false} maxBarSize={24} stackId={stacked ? "a" : undefined} radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0} fill={s.ink === "accent" ? "var(--kq-accent)" : s.ink === "ink" ? "var(--kq-ink)" : s.ink === "grey" ? "var(--kq-line-strong)" : `url(#${id})`} stroke={s.ink === "hatch" || s.ink === "accent" ? "var(--kq-ink)" : "none"} strokeWidth={s.ink === "hatch" || s.ink === "accent" ? 1 : 0} />)}</BarChart></ResponsiveContainer></div>;
}
/** One measure over time. The yellow line has a dark edge in light mode, where yellow alone is too faint to read. */
export function Trend<T extends object>({ data, x, series, fmt, height = 224, mark, whole }: PlotProps<T> & { mark?: { y: number; label: string } }) {
  const s = series[0]!;
  return <div style={{ height }}><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--kq-line)" /><XAxis dataKey={(r: T) => x(r)} {...axis} axisLine={{ stroke: "var(--kq-line-strong)" }} minTickGap={18} /><YAxis {...axis} axisLine={false} width={46} allowDecimals={!whole} domain={[0, mark ? (m: number) => Math.max(Math.ceil(m * 1.1), mark.y + 2) : "auto"]} tickFormatter={(v: number) => fmt(v, "axis")} /><Tooltip isAnimationActive={false} cursor={{ stroke: "var(--kq-line-strong)" }} content={(p) => <Tipbox p={p as unknown as P} x={x} series={series} fmt={fmt} />} />{mark && <Line dataKey={() => mark.y} stroke="var(--kq-line-strong)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />}<Line dataKey={(r: T) => r[s.key] as number} stroke="var(--kq-ink)" strokeWidth={4} className="dark:hidden" dot={{ r: 5, fill: "var(--kq-ink)", strokeWidth: 0 }} activeDot={false} connectNulls={false} isAnimationActive={false} /><Line dataKey={(r: T) => r[s.key] as number} stroke="var(--kq-accent)" strokeWidth={2} dot={{ r: 4, fill: "var(--kq-accent)", strokeWidth: 0 }} activeDot={{ r: 6, fill: "var(--kq-accent)", stroke: "var(--kq-ink)", strokeWidth: 1.5 }} connectNulls={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>{mark && <p className="-mt-1 text-right text-xs text-muted">Dashed line: {mark.label}</p>}</div>;
}
/** Ranked values. The number sits beside its bar, so no axis is needed. */
export function RankBars({ rows, empty = "Nothing was recorded in this period." }: { rows: { label: ReactNode; value: number; text: string; strong?: boolean; note?: string }[]; empty?: string }) {
  const top = Math.max(1e-9, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted">{empty}</p>;
  return <ul className="space-y-3">{rows.map((r, i) => <li key={i}><div className="mb-1 flex items-baseline justify-between gap-3 text-sm"><span className={cx("min-w-0 truncate", r.strong && "font-semibold")}>{r.label}</span><span className="num shrink-0"><span className="font-medium">{r.text}</span>{r.note && <span className="ml-2 text-muted">{r.note}</span>}</span></div><div className="h-2 rounded-r-[4px]"><div className={cx("h-full rounded-r-[4px]", r.strong ? "border border-ink bg-accent" : "bg-line-strong")} style={{ width: `${Math.max(1.5, (100 * r.value) / top)}%` }} /></div></li>)}</ul>;
}
