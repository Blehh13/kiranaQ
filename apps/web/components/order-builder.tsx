"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Minus, Plus, ShoppingBasket } from "lucide-react";
import { isLoose, lineTotalPaise, type LatLng } from "@kiranaq/shared";
import { useAct, useApi, useSession } from "@/lib/client";
import { LANG_LABEL, ms, plural, qty, rupees } from "@/lib/format";
import type { Parsed, StoreItem } from "@/lib/types";
import { Speak, speechFor, SPEECH_LANGS, SPEECH_NOTE } from "./speech";
import { PlaceField } from "./street-map";
import { Button, Card, cx, Dialog, Empty, Field, IconButton, Input, Load, Note, PageHead, SearchInput, Segmented, Select, Textarea } from "./ui";

type Basket = Record<string, { p: StoreItem; q: number }>;
const step = (p: { unit: StoreItem["unit"] }) => (isLoose(p.unit) ? 250 : 1000);
export function Stepper({ q, unit, onChange, min = 0 }: { q: number; unit: StoreItem["unit"]; onChange: (q: number) => void; min?: number }) {
  const s = step({ unit });
  return <span className="inline-flex items-center rounded-control border border-line-strong/60"><IconButton icon={Minus} label="Less" className="size-10" disabled={q <= min} onClick={() => onChange(Math.max(min, q - s))} /><span className="num min-w-16 text-center text-sm font-medium">{qty(q, unit)}</span><IconButton icon={Plus} label="More" className="size-10" onClick={() => onChange(q + s)} /></span>;
}

/** Say or type an order. What comes back is a draft: every line is shown, and unclear ones must be settled by the person. */
function Talk({ laneId, store, onAdd }: { laneId: string; store: StoreItem[]; onAdd: (lines: { p: StoreItem; q: number }[], envelopeId: string | null, channel: "text" | "voice") => void }) {
  const { me } = useSession(), [text, setText] = useState(""), [lang, setLang] = useState(speechFor(me.user.language)), [voice, setVoice] = useState(false), [r, setR] = useState<Parsed | null>(null), [pick, setPick] = useState<Record<number, { id: string; q: number; off: boolean }>>({});
  const read = useAct("orders.parse", { then: (x) => { setR(x); setPick(Object.fromEntries(x.lines.map((l, i) => [i, { id: l.match?.productId ?? "", q: l.qtyMilli ?? 1000, off: false }]))); } });
  const lines = r ? r.lines.flatMap((l, i) => { const c = pick[i]!, p = store.find((x) => x.id === c.id); return c.off || !p ? [] : [{ p, q: c.q }]; }) : [], open = r?.lines.filter((l, i) => !pick[i]?.off && (!pick[i]?.id || !store.some((x) => x.id === pick[i]!.id))).length ?? 0;
  return (
    <Card className="p-5">
      <h2 className="text-lg">Say it or type it</h2><p className="mt-0.5 text-sm text-muted">Hindi, Kannada, English or a mix. For example: do Amul Taaza, ek Maggi 4-pack aur aadha kilo tamatar.</p>
      <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) read.mutate({ body: { laneId, text: text.trim(), channel: voice ? "voice" : "text" } }); }}>
        <Textarea value={text} onChange={(e) => { setText(e.target.value); setVoice(false); }} placeholder="What do you need?" aria-label="Your order" className="min-h-20" maxLength={1500} />
        <div className="flex flex-wrap items-center gap-2"><Segmented label="Language you will speak" value={lang} onChange={setLang} options={SPEECH_LANGS} /><Speak lang={lang} onText={(t) => { setText(t); setVoice(true); }} /><Button type="submit" busy={read.isPending} disabled={!text.trim()}>Read my order</Button></div>
        <p className="text-xs text-faint">{SPEECH_NOTE}</p>
      </form>
      {r && <div className="mt-5 border-t border-line pt-4"><p className="text-sm text-muted">{r.lines.length ? `Read as ${LANG_LABEL[r.lang] ?? r.lang} in ${ms(r.ms)}${r.parser === "llm" ? ", with a language model" : ""}. Check each line.` : "I could not find any items in that. Try naming the things you need."}</p>
        <ul className="divide-y divide-line">{r.lines.map((l, i) => { const c = pick[i]!, p = store.find((x) => x.id === c.id), opts = [...(l.match ? [l.match] : []), ...l.alternatives].filter((o, k, a) => store.some((x) => x.id === o.productId) && a.findIndex((x) => x.productId === o.productId) === k), set = (v: Partial<typeof c>) => setPick({ ...pick, [i]: { ...c, ...v } }); return (
          <li key={i} className={cx("flex flex-wrap items-center gap-3 py-3", c.off && "opacity-50")}><div className="min-w-48 flex-1"><p className="text-sm text-muted">“{l.text}”</p>{opts.length > 1 || !p ? <Select aria-label={`Product for ${l.text}`} value={c.id} onChange={(e) => set({ id: e.target.value })} className="mt-1"><option value="">{opts.length ? "Choose the product" : "Not sold on this lane"}</option>{opts.map((o) => <option key={o.productId} value={o.productId}>{o.name}</option>)}</Select> : <p className="font-medium">{p.name}</p>}{l.review && !c.off && <p className="mt-1 flex items-center gap-1.5 text-sm"><AlertTriangle className="size-3.5" aria-hidden />{l.review}</p>}</div>{p && !c.off && <Stepper q={c.q} unit={p.unit} min={step(p)} onChange={(q) => set({ q })} />}<Button size="sm" variant="ghost" onClick={() => set({ off: !c.off })}>{c.off ? "Put back" : "Leave out"}</Button></li>); })}</ul>
        {r.lines.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3"><Button variant="accent" disabled={!lines.length || open > 0} onClick={() => { onAdd(lines, r.envelopeId, voice ? "voice" : "text"); setR(null); setText(""); }}>Add {plural(lines.length, "item")} to the basket</Button>{open > 0 && <span className="text-sm text-muted">Choose a product or leave out {plural(open, "line")} first.</span>}</div>}</div>}
    </Card>
  );
}

/** Browse, talk, review and place. Shopkeepers use the same screen to take an order at the counter. */
export function OrderBuilder({ counter }: { counter?: boolean }) {
  const { lane, me, shop } = useSession(), laneId = lane!.id, router = useRouter(), full = useApi("lanes.get", { id: laneId }), [q, setQ] = useState(""), [cat, setCat] = useState("all"), store = useApi("products.store", { query: { laneId, q: "" } }), key = `kq-basket:${counter ? "c" : "p"}:${laneId}`, [basket, setBasket] = useState<Basket>({}), [open, setOpen] = useState(false), [env, setEnv] = useState<{ id: string | null; channel: "text" | "voice" } | null>(null);
  useEffect(() => { try { setBasket(JSON.parse(localStorage.getItem(key) ?? "{}") as Basket); } catch { /* an unreadable basket starts empty */ } }, [key]);
  const save = (b: Basket) => { setBasket(b); localStorage.setItem(key, JSON.stringify(b)); }, set = (p: StoreItem, n: number) => { const b = { ...basket }; if (n > 0) b[p.id] = { p, q: n }; else delete b[p.id]; save(b); };
  const all = useMemo(() => store.data?.products ?? [], [store.data]), live = Object.values(basket).map((b) => ({ ...b, p: all.find((x) => x.id === b.p.id) ?? b.p, gone: !!store.data && !all.some((x) => x.id === b.p.id) })), good = live.filter((b) => !b.gone), total = good.reduce((t, b) => t + lineTotalPaise(b.p.pricePaise, b.q), 0);
  const shown = useMemo(() => { const n = q.trim().toLowerCase(); return all.filter((p) => (cat === "all" || p.category === cat) && (!n || `${p.name} ${p.brand ?? ""} ${p.categoryName ?? ""}`.toLowerCase().includes(n))); }, [all, q, cat]);
  const shops = full.data?.shops ?? [], [origin, setOrigin] = useState(""), [address, setAddress] = useState(counter ? "" : (me.user.address ?? "")), [place, setPlace] = useState<LatLng | null>(!counter && me.user.lat != null && me.user.lng != null ? { lat: me.user.lat, lng: me.user.lng } : null), [note, setNote] = useState(""), [name, setName] = useState("");
  const put = useAct("orders.create", { then: (o) => { localStorage.removeItem(key); router.push(`/app/orders/${o.id}`); } }), from = counter ? shop?.id : origin || shops.find((s) => s.open)?.id || shops[0]?.id;
  return (
    <>
      <PageHead title={counter ? "Take an order" : `Order from ${lane!.name}`} sub={counter ? "For a customer at the counter or on the phone. Your shop takes the order, and the lane fills what you do not have." : "Everything the lane can supply right now, in one basket."} />
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_21rem]">
        <div className="min-w-0 space-y-6">
          <Talk laneId={laneId} store={all} onAdd={(ls, id, channel) => { const b = { ...basket }; for (const l of ls) b[l.p.id] = { p: l.p, q: (b[l.p.id]?.q ?? 0) + l.q }; save(b); setEnv({ id, channel }); setOpen(true); }} />
          <div><div className="mb-3 flex flex-wrap gap-2"><SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the lane" aria-label="Search the lane" className="min-w-52 flex-1" /><Select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)} className="w-48"><option value="all">All categories</option>{store.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Select></div>
            <Card><Load q={store} rows={6}>{() => !shown.length ? <Empty title={q ? `Nothing matches “${q}”` : "No shop in this lane is open"}>{q ? "Check the spelling, or say it in your own words above." : "Products appear when a shop opens and has stock."}</Empty> : <ul className="divide-y divide-line">{shown.map((p) => { const n = basket[p.id]?.q ?? 0; return <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-3"><div className="min-w-0"><p className="truncate font-medium">{p.name}</p><p className="num text-sm text-muted">{rupees(p.pricePaise)}{isLoose(p.unit) ? ` a ${p.unit}` : p.size ? `, ${p.size}` : ""}</p></div>{n ? <Stepper q={n} unit={p.unit} onChange={(v) => set(p, v)} /> : <Button variant="outline" size="sm" icon={Plus} aria-label={`Add ${p.name}`} onClick={() => set(p, isLoose(p.unit) ? 500 : 1000)}>Add</Button>}</li>; })}</ul>}</Load></Card></div>
        </div>
        <Card className="hidden p-5 lg:sticky lg:top-20 lg:block"><h2 className="mb-2 text-base">Basket</h2><Lines rows={live} set={set} /><Button variant="accent" className="mt-4 w-full" disabled={!good.length} onClick={() => setOpen(true)}>Check out, {rupees(total)}</Button></Card>
      </div>
      {live.length > 0 && <button type="button" onClick={() => setOpen(true)} className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex h-13 items-center justify-between rounded-control bg-accent px-4 font-medium text-on-accent lg:hidden"><span className="flex items-center gap-2"><ShoppingBasket className="size-5" aria-hidden />{plural(live.length, "item")}</span><span className="num">Check out, {rupees(total)}</span></button>}
      <Dialog side open={open} onOpenChange={setOpen} title="Check your order" sub="Nothing is ordered until you press the button at the end.">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (!place) return; put.mutate({ body: { laneId, originShopId: from, items: good.map((b) => ({ productId: b.p.id, qtyMilli: b.q })), drop: { ...place, address: address.trim() }, channel: counter ? "counter" : (env?.channel ?? "app"), note: note.trim() || undefined, envelopeId: env?.id ?? undefined, customerName: counter ? name.trim() : undefined } }); }}>
          <Lines rows={live} set={set} />
          {counter ? <Field label="Customer's name"><Input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field> : shops.length > 1 && <Field label="Your shop" hint="This shop takes your order and your payment"><Select value={from} onChange={(e) => setOrigin(e.target.value)}>{shops.map((s) => <option key={s.id} value={s.id}>{s.name}{s.open ? "" : " (closed)"}</option>)}</Select></Field>}
          <Field label="Deliver to"><Input required minLength={3} maxLength={300} autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House number, street, landmark" /></Field>
          <PlaceField label="Where is the door?" value={place} onChange={setPlace} />
          <Field label="Note for the rider (optional)"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {lane!.isDemo && <Note>This order goes to a demo lane. Nobody will deliver it and no money will move.</Note>}
          <Button type="submit" variant="accent" size="lg" className="w-full" busy={put.isPending} disabled={!good.length || !place || !from}>Place order, {rupees(total)}</Button>{!place && <p className="text-center text-sm text-muted">Set the delivery point on the map first.</p>}
        </form>
      </Dialog>
    </>
  );
}
function Lines({ rows, set }: { rows: { p: StoreItem; q: number; gone: boolean }[]; set: (p: StoreItem, q: number) => void }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted">Nothing here yet. Say your order, or add items from the list.</p>;
  return <ul className="divide-y divide-line">{rows.map((b) => <li key={b.p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><div><p className="text-sm font-medium">{b.p.name}</p><p className="num text-sm text-muted">{b.gone ? "No longer available" : rupees(lineTotalPaise(b.p.pricePaise, b.q))}</p></div>{b.gone ? <Button size="sm" variant="ghost" onClick={() => set(b.p, 0)}>Remove</Button> : <Stepper q={b.q} unit={b.p.unit} onChange={(v) => set(b.p, v)} />}</li>)}</ul>;
}
