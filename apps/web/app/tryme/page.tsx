import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bike, ChevronDown, Home, Store } from "lucide-react";
import { Logo, ThemeToggle } from "@/components/shell";
import { ButtonLink } from "@/components/ui";
import { count, minutes, type Script, type SideId } from "@/components/tryme/script";
import { SIDES } from "@/components/tryme/sides";
import { plural } from "@/lib/format";

export const metadata: Metadata = { title: "Try KiranaQ", description: "A guided tour of the real KiranaQ screens, as a shopkeeper, a customer or a rider. A few minutes, no sign-up, sample data." };

const wrap = "mx-auto max-w-[78rem] px-5 sm:px-8", h2 = "max-w-[22ch] text-3xl sm:text-[2.5rem]", side = (id: SideId) => SIDES.find((s) => s.id === id)!;
/** The address that opens a side at one of its screens. The intro card is step 1. */
const open = (s: Script, screen: string) => `${s.href}?step=${2 + s.screens.slice(0, s.screens.findIndex((x) => x.id === screen)).reduce((n, x) => n + x.stops.length, 0)}`;
/* The same marks the lane map uses: a shop is a square, a home is a circle and a rider is a yellow pill. */
const Marker = ({ id }: { id: SideId }) => { const [Icon, shape] = { shop: [Store, "w-9 rounded-[8px] bg-inverse text-on-inverse"], customer: [Home, "w-9 rounded-full border-2 border-ink bg-bg"], rider: [Bike, "w-12 rounded-full border border-ink bg-accent text-on-accent"] }[id] as [typeof Store, string]; return <span aria-hidden className={`grid h-9 shrink-0 place-items-center ${shape}`}><Icon className="size-[1.125rem]" /></span>; };

const MOMENTS = [
  ["customer", "store", "Asks for dinner", "Milk, noodles and tomatoes, in one sentence"],
  ["shop", "packing", "Packs one part of it", "The lane finds the rest next door"],
  ["rider", "ready", "Collects the whole bag", "Four shops and two orders in one loop"],
  ["customer", "proof", "Checks the signature", "In the browser, without trusting anyone"],
  ["shop", "netting", "Pays the neighbour once", "Three ledger entries become one transfer"],
] as const;
const ROWS: SideId[] = ["customer", "shop", "rider"];
const FAQ = [
  ["Is this the real KiranaQ?", "Yes. These are the same screens that shops, customers and riders use. We played one evening through KiranaQ in a sample lane, recorded what it answered, and the tour replays that. The people, shops and payments are invented."],
  ["Do I need an account?", "No. Nothing you do in the tour is sent to a shop, and nobody will deliver anything."],
  ["Can I press the buttons myself?", "Not here, because the tour presses them for you. The demo lane is the place for that. It gives you a private copy of the street, where you can step into the app as any of its people."],
  ["Does it work on a phone?", "Yes. The notes sit at the bottom of the screen and the app stays in view above them."],
  ["Can I stop and come back?", "Yes. The address remembers which note you are on, so you can refresh the page, bookmark it or send it to someone."],
] as const;

function Evening() {
  const x = (i: number) => 10 + i * 20, y = (id: SideId) => (ROWS.indexOf(id) + 0.32) * (100 / 3), d = MOMENTS.map(([id], i) => (i ? `H${x(i) - 10}V${y(id)}H${x(i)}` : `M${x(0)} ${y(id)}`)).join("");
  return (
    <>
      <div className="mt-12 hidden grid-cols-[9rem_1fr] lg:grid">
        <ul>{ROWS.map((id) => <li key={id} className="h-44 border-t border-line pt-8 first:border-t-0"><span className="block font-medium">{side(id).person}</span><span className="block text-sm text-muted">{side(id).role}</span></li>)}</ul>
        <div className="relative h-[33rem]">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">{[1, 2].map((i) => <path key={i} d={`M0 ${(i * 100) / 3}H100`} stroke="var(--kq-line)" vectorEffect="non-scaling-stroke" />)}<path d={d} className="kq-route-case" strokeWidth={9} vectorEffect="non-scaling-stroke" /><path d={d} className="kq-route" strokeWidth={6} vectorEffect="non-scaling-stroke" /></svg>
          <ol>{MOMENTS.map(([id, screen, title, text], i) => <li key={screen} className="absolute w-[17%] -translate-x-1/2 text-center" style={{ left: `${x(i)}%`, top: `calc(${y(id)}% - 1.125rem)` }}><Link href={open(side(id), screen)} className="group flex flex-col items-center"><Marker id={id} /><span className="mt-2 text-sm font-medium group-hover:underline"><span className="sr-only">{side(id).person}: </span>{title}</span><span className="mt-0.5 text-[0.8125rem] leading-snug text-muted">{text}</span></Link></li>)}</ol>
        </div>
      </div>
      <ol className="mt-10 lg:hidden">{MOMENTS.map(([id, screen, title, text], i) => <li key={screen} className="relative flex gap-4 pb-8 last:pb-0">{i < MOMENTS.length - 1 && <span aria-hidden className="absolute top-4 -bottom-5 left-[21px] w-[6px] border-x border-ink bg-accent dark:border-transparent" />}<span className="relative flex w-12 shrink-0 justify-center"><Marker id={id} /></span><Link href={open(side(id), screen)} className="min-w-0"><span className="block text-sm text-muted">{side(id).person}</span><span className="block font-medium underline decoration-line-strong underline-offset-4">{title}</span><span className="block text-sm text-muted">{text}</span></Link></li>)}</ol>
    </>
  );
}

export default function TryMe() {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-bg"><div className={`${wrap} flex h-16 items-center justify-between gap-4`}><Logo /><div className="flex items-center gap-1"><ThemeToggle /><ButtonLink href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">Sign in</ButtonLink><ButtonLink href="/register" size="sm">Get Started</ButtonLink></div></div></header>
      <main>
        <section className={`${wrap} pt-12 pb-20 sm:pt-16`}>
          <h1 className="max-w-[17ch] text-[clamp(2.2rem,4.7vw,3.75rem)] leading-[1.05] tracking-[-0.04em]">See one order from every side of the counter</h1>
          <p className="mt-5 max-w-[58ch] text-lg text-muted">Pick someone on the street and follow their evening through the real KiranaQ screens, one short note at a time. You do not need an account.</p>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">{SIDES.map((s) => <Link key={s.id} href={s.href} className="group flex flex-col rounded-card border border-line-strong/60 bg-card p-6 transition-colors hover:border-ink"><span className="flex items-center gap-3"><Marker id={s.id} /><span><span className="block font-semibold">{s.person}</span><span className="block text-sm text-muted">{s.role}, {s.place}</span></span></span><p className="mt-5">{s.pitch}</p><ul className="mt-5 mb-6 flex-1 divide-y divide-line border-y border-line text-sm text-muted">{s.does.map((x) => <li key={x} className="py-2">{x}</li>)}</ul><span className="flex items-center justify-between gap-3"><span className="inline-flex h-11 items-center gap-2 rounded-control bg-accent px-4 font-medium text-on-accent group-hover:brightness-95">{s.cta}<ArrowRight className="size-4" aria-hidden /></span><span className="num text-right text-sm text-muted">{plural(count(s), "stop")}<br />about {minutes(s)} min</span></span></Link>)}</div>
        </section>

        <section className="border-y border-line bg-sunken"><div className={`${wrap} py-20`}><h2 className={h2}>It is the same order all the way through</h2><p className="mt-4 max-w-[58ch] text-lg text-muted">Each tour shows its own part of one evening. Follow the yellow line across them, or open a tour at the part you care about.</p><Evening /></div></section>

        <section className={`${wrap} grid gap-10 py-20 lg:grid-cols-[1fr_1.6fr]`}><h2 className={h2}>Before you start</h2><div className="border-t border-ink">{FAQ.map(([q, a]) => <details key={q} className="group border-b border-line"><summary className="flex list-none items-center justify-between gap-4 py-5 text-lg font-medium [&::-webkit-details-marker]:hidden">{q}<ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden /></summary><p className="max-w-[65ch] pb-6 text-muted">{a}</p></details>)}</div></section>

        <section className="bg-accent text-on-accent"><div className={`${wrap} flex flex-wrap items-center justify-between gap-8 py-16`}><h2 className="max-w-[20ch] text-3xl sm:text-[2.5rem]">Rather press the buttons yourself?</h2><div className="flex flex-wrap gap-3"><Link href="/demo" className="inline-flex h-12 items-center rounded-control bg-on-accent px-6 font-medium text-accent">Open the demo lane</Link><Link href="/register" className="inline-flex h-12 items-center rounded-control border border-on-accent px-6 font-medium">Get Started</Link></div></div></section>
      </main>
      <footer className={`${wrap} flex flex-wrap items-center justify-between gap-4 py-10 text-sm text-muted`}><p>The lane, its people and its orders are made up.</p><Link href="/" className="hover:text-ink">KiranaQ home</Link></footer>
    </>
  );
}
