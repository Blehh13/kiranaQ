"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight, Plus } from "lucide-react";
import { NeedLane } from "@/components/shell";
import { Speak, speechFor } from "@/components/speech";
import { Button, Card, Failed, IconButton, Loading, Note, PageHead } from "@/components/ui";
import { useAct, useApi, useSession } from "@/lib/client";
import { ago, ms } from "@/lib/format";
import type { Msg } from "@/lib/types";
const ASK = ["Which orders are at risk?", "What is running low in my shop?", "Why did the last rider get that trip?", "What do I owe my neighbours?"];
const TOOL = (t: string) => t.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
function Trace({ m, onDone }: { m: Msg; onDone: () => void }) {
  const go = useAct("ai.confirm", { then: onDone }); if (!m.trace.length) return null;
  return <div className="mt-3 space-y-2">{m.trace.filter((t) => t.needsConfirmation).map((t) => <div key={t.id} className="rounded-control border-2 border-ink p-3"><p className="text-sm font-medium">Munshi wants to {TOOL(t.tool)}. Nothing happens until you agree.</p><Button size="sm" variant="accent" className="mt-3" busy={go.isPending} onClick={() => go.mutate({ id: t.id! })}>Yes, do it</Button></div>)}<details className="group text-sm text-muted"><summary className="inline-flex list-none items-center gap-1 [&::-webkit-details-marker]:hidden"><ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />Where this came from</summary><ul className="mt-2 space-y-2">{m.trace.map((t, i) => <li key={i}><p>{TOOL(t.tool)}, {t.ok ? ms(t.ms) : `did not work: ${t.error}`}</p><pre className="mt-1 max-h-40 overflow-auto rounded-control bg-sunken p-2 font-mono text-xs">{JSON.stringify({ asked: t.input, answered: t.output }, null, 1)}</pre></li>)}</ul></details></div>;
}
function Body() {
  const { lane, me } = useSession(), [id, setId] = useState<string | null>(null), [text, setText] = useState(""), [sent, setSent] = useState<string | null>(null), list = useApi("ai.conversations"), conv = useApi("ai.conversation", id ? { id } : null), health = useApi("health", {}, { stale: 300_000 }), end = useRef<HTMLDivElement>(null), chat = useAct("ai.chat", { then: (r) => setId(r.conversationId) }), msgs = id && conv.data?.id === id ? conv.data.messages : [];
  const ask = (m: string) => { if (!m.trim() || chat.isPending) return; setSent(m.trim()); setText(""); chat.mutate({ body: { laneId: lane!.id, conversationId: id ?? undefined, message: m.trim() } }, { onSettled: () => setSent(null), onError: () => setText(m) }); };
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs.length, sent]);
  return (
    <><PageHead title="Munshi AI" sub="Ask about orders, stock, trips or what is owed. Munshi looks things up with the same permissions you have."><Button variant="outline" icon={Plus} onClick={() => { setId(null); setSent(null); }}>New conversation</Button></PageHead>
      <div className="grid items-start gap-6 lg:grid-cols-[15rem_1fr]">
        <nav aria-label="Conversations" className="order-2 lg:order-1"><ul className="space-y-0.5">{list.data?.map((c) => <li key={c.id}><button type="button" onClick={() => setId(c.id)} aria-current={c.id === id ? "true" : undefined} className={`w-full rounded-control px-3 py-2 text-left text-sm ${c.id === id ? "bg-sunken font-medium" : "text-muted hover:bg-sunken"}`}><span className="block truncate">{c.title}</span><span className="text-xs text-faint">{ago(c.updatedAt)}</span></button></li>)}</ul></nav>
        <Card className="order-1 flex min-h-[60dvh] flex-col lg:order-2"><div className="flex-1 space-y-6 p-5" aria-live="polite">
          {health.data?.ai === "rules" && !msgs.length && !sent && <Note>No language model is connected on this server, so Munshi answers with fixed rules. It understands common questions, but not everything.</Note>}
          {!id && !sent && <div><p className="mb-3 text-muted">Try one of these</p><div className="flex flex-wrap gap-2">{ASK.map((a) => <Button key={a} variant="outline" size="sm" onClick={() => ask(a)}>{a}</Button>)}</div></div>}
          {id && conv.isPending && <Loading rows={3} />}{id && conv.error && !conv.data && <Failed error={conv.error} retry={() => void conv.refetch()} />}
          {msgs.map((m) => m.role === "user" ? <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-card bg-inverse px-4 py-2.5 text-on-inverse">{m.content}</p> : <div key={m.id} className="max-w-[46rem]"><p className="whitespace-pre-wrap">{m.content}</p><Trace m={m} onDone={() => void conv.refetch()} /></div>)}
          {sent && <><p className="ml-auto w-fit max-w-[85%] rounded-card bg-inverse px-4 py-2.5 text-on-inverse">{sent}</p><p role="status" className="text-muted">Looking it up</p></>}<div ref={end} /></div>
          <form className="flex items-center gap-2 rounded-b-card border-t border-line bg-card p-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}><input aria-label="Ask Munshi" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Ask in any language" className="h-11 min-w-0 flex-1 rounded-control bg-transparent px-2 focus:outline-none" /><span className="hidden sm:block"><Speak lang={speechFor(me.user.language)} onText={(t) => setText(t)} /></span><IconButton type="submit" icon={ArrowUp} label="Send" disabled={!text.trim() || chat.isPending} className="bg-accent text-on-accent hover:bg-accent" /></form></Card>
      </div><p className="mt-3 text-sm text-faint">Munshi can be wrong. It never changes stock, amounts, trips or payments without asking you first.</p></>
  );
}
export default function Page() { const { lane } = useSession(); return <NeedLane><Body key={lane?.id} /></NeedLane>; }
