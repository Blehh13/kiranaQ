"use client";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { IntentDialog } from "@/components/intent";
import { usePager } from "@/components/pager";
import { NeedLane } from "@/components/shell";
import { Button, Card, Confirm, Empty, Load, Note, PageHead, Status } from "@/components/ui";
import { useAct, useApi, useSession } from "@/lib/client";
import { day, dayTime, plural, rupees } from "@/lib/format";
import type { Intent } from "@/lib/types";
function Body() {
  const { lane, has } = useSession(), laneId = lane!.id, p = usePager(), q = useApi("settlements.list", { query: { laneId, cursor: p.cursor, limit: 25 } }), [intent, setIntent] = useState<{ i: Intent; id: string } | null>(null);
  const run = useAct("settlements.run", { done: (r) => (r.created ? `${plural(r.entries, "entry", "entries")} became ${plural(r.created, "transfer")}` : r.entries ? "Everything cancelled out. Nobody needs to pay." : "Nothing is ready. Both shops must sign entries first.") }), open = useAct("settlements.intent"), paid = useAct("settlements.markPaid", { done: "Noted. Your neighbour will confirm when it arrives.", then: () => setIntent(null) }), got = useAct("settlements.confirm", { done: (r) => (r.status === "settled" ? "Settled" : "Your neighbour has been told") });
  return (
    <><PageHead title="Settlements" sub="Each night at ten, entries that both shops signed are netted into one transfer per pair of shops.">{has("lane_admin") && <Button variant="outline" busy={run.isPending} onClick={() => run.mutate({ body: { laneId } })}>Net the signed entries now</Button>}</PageHead>
      <Note className="mb-5">KiranaQ never holds this money. A transfer counts as settled only after the shop that was paid confirms it.</Note>
      <Card><Load q={q} rows={6}>{(d) => !d.items.length ? <Empty title="No settlements yet">Sign your ledger entries and tonight&apos;s netting will do the sums.</Empty> : <><ul className="divide-y divide-line">{d.items.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4"><div className="min-w-56 flex-1"><p className="flex flex-wrap items-center gap-2 font-medium">{x.iAmPayer ? "You" : x.fromShop}<ArrowRight className="size-4" aria-label="pays" />{x.iAmPayee ? "You" : x.toShop}</p><p className="text-sm text-muted">{day(x.businessDate)}, {plural(x.entryCount, "entry", "entries")} worth {rupees(x.grossPaise)}{x.payerReference && `, UPI ${x.payerReference}`}{x.settledAt && `, settled ${dayTime(x.settledAt)}`}</p></div><span className="num text-xl font-semibold">{rupees(x.amountPaise)}</span><Status s={x.status} />{x.iAmPayer && ["open", "intent_opened", "disputed"].includes(x.status) && <Button size="sm" variant="accent" busy={open.isPending && open.variables?.id === x.id} onClick={() => open.mutate({ id: x.id }, { onSuccess: (i) => setIntent({ i, id: x.id }) })}>Pay by UPI</Button>}{x.iAmPayee && x.status === "payer_marked_paid" && <span className="flex gap-2"><Confirm title={`Did ${rupees(x.amountPaise)} arrive from ${x.fromShop}?`} action="Yes, it arrived" body={`Look for UPI reference ${x.payerReference} in your account first. This closes the settlement and cannot be undone.`} onConfirm={() => got.mutateAsync({ id: x.id, body: { received: true } })} trigger={(o) => <Button size="sm" onClick={o}>It arrived</Button>} /><Button size="sm" variant="ghost" onClick={() => got.mutate({ id: x.id, body: { received: false } })}>It did not</Button></span>}</li>)}</ul>{p.bar(d.nextCursor)}</>}</Load></Card>
      <IntentDialog refRequired demo={lane!.isDemo} intent={intent?.i ?? null} onClose={() => setIntent(null)} busy={paid.isPending} onPaid={(reference) => paid.mutate({ id: intent!.id, body: { reference } })} /></>
  );
}
export default function Page() { return <NeedLane shop><Body /></NeedLane>; }
