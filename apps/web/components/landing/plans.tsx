"use client";
import { Check } from "lucide-react";
import { ButtonLink, Load } from "@/components/ui";
import { useApi } from "@/lib/client";
import { wholeRupees } from "@/lib/format";
/** Prices come from the database, so a change there changes this page. */
export function Plans() {
  const q = useApi("plans.list", {}, { stale: 300_000 });
  return <Load q={q} rows={2}>{(ps) => { const lane = ps.find((p) => p.code.toLowerCase() === "lane"); return <><div className="grid gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-2">{ps.map((p) => <div key={p.code} className="flex flex-col bg-bg p-6"><h3 className="text-lg">{p.name}</h3><p className="mt-2"><span className="text-4xl font-semibold tracking-tight">{wholeRupees(p.pricePaise)}</span>{p.pricePaise > 0 && <span className="ml-1.5 text-muted">per shop, per month</span>}</p><ul className="mt-5 flex-1 space-y-2 text-[0.9375rem]">{p.features.map((f) => <li key={f} className="flex gap-2.5"><Check className="mt-1 size-4 shrink-0" aria-hidden />{f}</li>)}</ul><ButtonLink href="/register" variant={p === lane ? "accent" : "outline"} className="mt-6">{p === lane ? "Start with 30 free days" : "Use it alone"}</ButtonLink></div>)}</div>{lane && <p className="mt-4 text-sm text-muted">As an illustration and not a forecast: a lane of four shops would pay {wholeRupees(lane.pricePaise * 4)} a month between them. This build records what is due and does not take payments.</p>}</>; }}</Load>;
}
