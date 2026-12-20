"use client";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Minus } from "lucide-react";
const ITEMS = ["Amul Taaza, 2 packets", "Maggi, 1 four-pack", "Tomatoes, half a kilo"], HAS: [string, number][] = [["Sharma General", 1], ["Lakshmi Provisions", 0], ["Ganesh Fruits", 2], ["Anand Bakery", -1]];
/** Who on the street can supply what. No row is complete, and the last one is the point. */
export function BasketTable() {
  const still = useReducedMotion();
  return (
    <div className="overflow-x-auto"><table className="min-w-[36rem] text-[0.9375rem]"><thead><tr className="border-b border-ink text-left"><th className="py-3 pr-4 font-medium">Priya&apos;s basket</th>{ITEMS.map((i) => <th key={i} className="w-[24%] px-3 py-3 font-medium">{i}</th>)}</tr></thead>
      <tbody>{HAS.map(([shop, k]) => <tr key={shop} className="border-b border-line"><td className="py-3.5 pr-4">{shop}</td>{ITEMS.map((i, c) => <td key={i} className="px-3">{c === k ? <Check className="size-5" aria-label="In stock" /> : <Minus className="size-5 text-line-strong" aria-label="Not stocked" />}</td>)}</tr>)}
        <tr className="font-semibold"><td className="py-4 pr-4">The lane together</td>{ITEMS.map((i, c) => <td key={i} className="p-0"><motion.span initial={still ? false : { scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true, amount: 0.9 }} transition={{ duration: 0.35, delay: 0.15 + c * 0.18, ease: [0.2, 0, 0, 1] }} className="flex h-14 origin-left items-center bg-accent px-3 text-on-accent"><Check className="size-5" aria-label="In stock" /></motion.span></td>)}</tr></tbody></table></div>
  );
}
