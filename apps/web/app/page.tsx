import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { LanePlan } from "@/components/lane-plan";
import { BasketTable } from "@/components/landing/basket";
import { LaneLab } from "@/components/landing/lab";
import { Plans } from "@/components/landing/plans";
import { Logo, ThemeToggle } from "@/components/shell";
import { ButtonLink } from "@/components/ui";
import { HOMES, SHOPS } from "@/lib/demo-lane";

const [sharma, lakshmi, ganesh, anand] = SHOPS as [(typeof SHOPS)[0], (typeof SHOPS)[0], (typeof SHOPS)[0], (typeof SHOPS)[0]];
const priya = HOMES[0]!;
const wrap = "mx-auto max-w-[78rem] px-5 sm:px-8", section = `${wrap} py-20 sm:py-28`, h2 = "max-w-[20ch] text-3xl sm:text-[2.75rem]", lead = "mt-5 max-w-[60ch] text-lg text-muted";

const STAGES = [
  ["Understand", "A message becomes a basket", "Typed, spoken or pasted, in Hindi, Kannada, English or a mix. Rules read it first. A language model helps only if you switch it on, and anything uncertain goes back to a person."],
  ["Find", "The lane is asked, not searched", "Each shop says what it can spare for this order, never more than was asked. What it offers is held for three minutes, so two orders can never take the same packet."],
  ["Plan", "Every order is planned together", "Which shops, which rider, in what order. Trips are chosen so that none share stock or a rider, then checked again before anyone moves."],
  ["Prove", "The door is signed for", "The rider's device signs the time, place and photo fingerprint. Change one digit later and the check fails, for anyone who scans the code."],
  ["Settle", "One transfer, not twenty", "When one shop fills another's order, both sign what is owed. Each night it nets down to one UPI transfer per pair, shop to shop. KiranaQ never holds the money."],
] as const;
const PEOPLE = [
  ["For shopkeepers", "Stop sending customers away", ["Say yes to baskets you cannot fill alone", "Bill by voice while your hands are busy", "Keep your stock and sales to yourself", "See exactly what each neighbour owes you"]],
  ["For riders", "One clear trip at a time", ["Numbered stops, read aloud", "Several orders in one sensible loop", "Nothing to tap while moving", "A signed record of every drop"]],
  ["For customers", "Your own shop, with more on its shelf", ["Order the way you already talk", "One basket and one delivery", "An arrival time that is planned, not guessed", "A proof you can check yourself"]],
] as const;
const FAQ = [
  ["Is this a quantum computer?", "No. The planner uses simulated bifurcation, a classical method inspired by quantum physics, and it runs on ordinary phones and servers. On small batches an exact search then proves the plan is the best one, or improves it. We make no claim of a quantum advantage."],
  ["Can other shops see my stock?", "No. When an order needs something, your shop is asked about that item only, and the answer is capped at the amount requested. Neighbours never see your full stock, your sales or your customers."],
  ["What works without internet?", "The Android app keeps its own copy of stock, trips and the ledger, and queues changes until there is a connection. Phones in a lane are designed to talk to each other directly over Nearby Connections. A web browser cannot do that, so this website needs a connection to send or receive orders."],
  ["Who handles the money?", "You do. Customers pay the shop, and shops pay each other, through their own UPI apps. KiranaQ prepares the link. A payment counts as settled only when the person receiving it confirms that it arrived."],
  ["Can a delivery proof be faked?", "It can be made much harder, not impossible. A proof shows that a registered device signed a record, and that the record has not changed since. Where the phone has a security chip the key lives there, and every proof says which kind of key was used."],
  ["Does AI make decisions about my shop?", "No. Language models can read a message or explain a report. Stock counts, amounts, rider assignments, signatures and payments are all decided by ordinary code, and any change an assistant suggests waits for you to confirm it."],
] as const;

export default function Landing() {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-bg"><div className={`${wrap} flex h-16 items-center justify-between gap-4`}><Logo /><nav aria-label="Sections" className="hidden gap-7 text-[0.9375rem] text-muted md:flex">{[["#how", "How it works"], ["#dispatch", "Dispatch"], ["#privacy", "Privacy"], ["#pricing", "Pricing"]].map(([h, l]) => <a key={h} href={h} className="hover:text-ink">{l}</a>)}<Link href="/tryme" className="hover:text-ink">Guided tour</Link></nav><div className="flex items-center gap-1"><ThemeToggle /><ButtonLink href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">Sign in</ButtonLink><ButtonLink href="/register" size="sm">Get Started</ButtonLink></div></div></header>
      <main>
        <section className={`${wrap} grid items-center gap-10 pt-12 pb-16 lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[1fr_1.1fr] lg:gap-14 lg:py-10`}>
          <div>
            <h1 className="text-[clamp(2.2rem,4.7vw,4.1rem)] leading-[1.04] tracking-[-0.04em]">KiranaQ {["Four kiranas.", "One phone.", "A 10-minute store."].map((l) => <span key={l} className="block whitespace-nowrap text-muted">{l} </span>)}</h1>
            <p className="mt-6 max-w-[48ch] text-lg text-muted">Your neighbourhood already has everything your customers need. KiranaQ connects the shops, coordinates the riders and makes every basket possible.</p>
            <div className="mt-8 flex flex-wrap gap-3"><ButtonLink href="/register" size="lg" variant="accent">Get Started</ButtonLink><ButtonLink href="/demo" size="lg" variant="outline">Explore the Platform</ButtonLink><ButtonLink href="#how" size="lg" variant="ghost">See How It Works</ButtonLink></div>
          </div>
          <LanePlan animate label="A yellow route leaves Sharma General, collects from Ganesh Fruits, Lakshmi Provisions and Anand Bakery, and ends at Priya's home" className="h-[22rem] sm:h-[30rem] lg:h-[min(40rem,calc(100dvh-8rem))]" drops={[{ ...priya, label: "Priya, one delivery", side: "top" }]} routes={[{ id: "hero", points: [sharma, ganesh, lakshmi, anand, priya] }]}
            shops={[{ ...sharma, side: "left", note: "Takes the order" }, { ...ganesh, side: "right", note: "Tomatoes" }, { ...lakshmi, side: "right", note: "Milk" }, { ...anand, side: "left", note: "Bread" }]} />
        </section>

        <section className="border-y border-line bg-sunken"><div className={section}><h2 className={h2}>Every shop on the street says no to part of this basket</h2><p className={lead}>Two packets of milk, noodles and tomatoes. It is an ordinary order, and Priya takes it to an app with a warehouse because no single kirana has all three. Together, four shops within a few minutes&apos; walk do.</p><div className="mt-12"><BasketTable /></div></div></section>

        <section id="how" className={section}>
          <h2 className={h2}>One order, five stages</h2><p className={lead}>The customer talks to the shop they already know. Everything below happens behind that one conversation.</p>
          <ol className="mt-14 border-t border-ink">{STAGES.map(([name, title, text], i) => <li key={name} className="grid gap-x-8 gap-y-2 border-b border-line py-7 md:grid-cols-[3rem_11rem_1fr_1.5fr] md:items-baseline"><span className="num text-muted">{i + 1}</span><h3 className="text-2xl">{name}</h3><p className="text-lg font-medium">{title}</p><p className="text-muted">{text}</p></li>)}</ol>
          <p className="mt-8"><Link href="/demo" className="font-medium underline decoration-accent decoration-2 underline-offset-[6px]">Walk through all five with a real order in the demo lane</Link></p>
        </section>

        <section id="dispatch" className="border-t border-line"><div className={section}><h2 className={h2}>Send fewer riders, and send them smarter</h2><p className={lead}>Sending a rider out for each order as it comes works until the third order. KiranaQ looks at the whole rush at once. It lists every workable trip, then uses quantum-inspired search to pick a set that fits together. Change the lane and watch.</p><div className="mt-12"><LaneLab /></div></div></section>

        <section className="border-t border-line bg-sunken"><div className={section}><h2 className={h2}>Better for everyone on the street</h2><div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-10">{PEOPLE.map(([who, title, points]) => <div key={who}><p className="text-sm text-muted">{who}</p><h3 className="mt-1 text-xl">{title}</h3><ul className="mt-5 divide-y divide-line border-t border-line">{points.map((p) => <li key={p} className="py-3">{p}</li>)}</ul></div>)}</div></div></section>

        <section id="privacy" className={`${section} grid gap-12 lg:grid-cols-[1fr_1.3fr]`}><div><h2 className={h2}>Neighbours, not one big shop</h2><p className={lead}>Shops on the same street compete, and they should be able to. So the lane shares only what an order needs.</p></div>
          <div className="grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2">{[["What neighbours can see", ["That your shop is open", "What you offer for one order, when asked", "What you and they owe each other"]], ["What they never see", ["Your stock list or prices you pay", "Your sales, or who your customers are", "Any ledger entry that is not theirs"]]].map(([t, ps]) => <div key={t as string} className="bg-bg p-6"><h3 className="text-lg">{t}</h3><ul className="mt-4 space-y-3 text-muted">{(ps as string[]).map((p) => <li key={p}>{p}</li>)}</ul></div>)}<p className="bg-bg p-6 text-muted sm:col-span-2">Money never passes through KiranaQ. Ledger entries are signed by both shops and chained together, so a changed amount shows up the next time anyone checks.</p></div>
        </section>

        <section id="pricing" className="border-t border-line"><div className={section}><h2 className={h2}>Free alone. A small fee together.</h2><p className={lead}>No commission on sales and no listing fee. Distributor and commerce integrations may come later.</p><div className="mt-12"><Plans /></div></div></section>

        <section className="border-t border-line"><div className={`${section} grid gap-10 lg:grid-cols-[1fr_1.6fr]`}><h2 className={h2}>Fair questions</h2><div className="border-t border-ink">{FAQ.map(([q, a]) => <details key={q} className="group border-b border-line"><summary className="flex list-none items-center justify-between gap-4 py-5 text-lg font-medium [&::-webkit-details-marker]:hidden">{q}<ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden /></summary><p className="max-w-[65ch] pb-6 text-muted">{a}</p></details>)}</div></div></section>

        <section className="bg-accent text-on-accent"><div className={`${wrap} flex flex-wrap items-center justify-between gap-8 py-16 sm:py-20`}><h2 className="max-w-[18ch] text-3xl sm:text-[2.75rem]">Your street is already a store. Open it.</h2><div className="flex flex-wrap gap-3"><Link href="/register" className="inline-flex h-12 items-center rounded-control bg-on-accent px-6 font-medium text-accent">Get Started</Link><Link href="/demo" className="inline-flex h-12 items-center rounded-control border border-on-accent px-6 font-medium">Explore the Platform</Link></div></div></section>
      </main>
      <footer className={`${wrap} flex flex-wrap items-start justify-between gap-8 py-12 text-sm text-muted`}><div><Logo /><p className="mt-3 max-w-[40ch]">Shared fulfilment for independent kirana shops. The demo lane, its people and its orders are made up.</p></div><nav aria-label="Footer" className="flex gap-10"><ul className="space-y-2">{[["#how", "How it works"], ["#dispatch", "Dispatch"], ["#privacy", "Privacy"], ["#pricing", "Pricing"]].map(([h, l]) => <li key={h}><a href={h} className="hover:text-ink">{l}</a></li>)}</ul><ul className="space-y-2">{[["/tryme", "Guided tour"], ["/demo", "Demo lane"], ["/register", "Create an account"], ["/login", "Sign in"]].map(([h, l]) => <li key={h}><Link href={h!} className="hover:text-ink">{l}</Link></li>)}</ul></nav></footer>
    </>
  );
}
