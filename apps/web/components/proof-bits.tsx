import { Check, Minus, X } from "lucide-react";
import type { Proof } from "@/lib/types";
const NAME: Record<string, string> = { hash: "Unchanged since signing", signature: "Signature", time: "Capture time", distance: "Distance", photo: "Photo", motion: "Motion trace" };
export const CheckList = ({ checks }: { checks: Proof["checks"] }) => <ul className="divide-y divide-line">{checks.map((c) => <li key={c.id} className="flex gap-3 py-3"><span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${c.ok === true ? "bg-inverse text-on-inverse" : c.ok === false ? "bg-accent text-on-accent" : "bg-sunken text-muted"}`}>{c.ok === true ? <Check className="size-3" aria-label="Passed" /> : c.ok === false ? <X className="size-3.5" aria-label="Failed" /> : <Minus className="size-3" aria-label="Not checked" />}</span><span><span className="block text-sm font-medium">{NAME[c.id] ?? c.id}</span><span className="block text-sm text-muted">{c.detail}</span></span></li>)}</ul>;
export const KEY_NOTE: Record<string, string> = {
  hardware_attested: "The key lives in the phone's security chip, and its certificate chain was checked.",
  hardware_reported: "The phone says the key lives in its security chip. The certificate chain has not been checked by the server.",
  software: "The key is held by software on the rider's device. Someone with full control of that device could misuse it.",
  simulated: "This is a demo. The server holds the key, so the signature shows how checking works and proves nothing about a real delivery.",
};
