"use client";
import { useState } from "react";
import { Button, Dialog, Field, Input, Note } from "./ui";
import { CopyButton, Qr } from "./qr";
import { rupees } from "@/lib/format";
import type { Intent } from "@/lib/types";
/** Opening a UPI app proves nothing about payment, so the two steps stay apart. */
export function IntentDialog({ intent, onClose, onPaid, busy, refRequired, demo }: { intent: Intent | null; onClose: () => void; onPaid: (ref: string) => void; busy: boolean; refRequired?: boolean; demo?: boolean }) {
  const [ref, setRef] = useState("");
  return <Dialog open={!!intent} onOpenChange={(o) => { if (!o) onClose(); }} title={intent ? `Pay ${rupees(intent.amountPaise)} to ${intent.payeeName}` : ""} sub="The money goes straight to the shop. KiranaQ only prepares the link.">{intent && <div className="space-y-5"><div className="flex flex-col items-center gap-3"><Qr value={intent.uri} label={`UPI code for ${intent.payeeName}`} /><p className="text-sm">{intent.payeeUpi}</p><div className="flex gap-2"><a href={intent.uri} className="inline-flex h-9 items-center rounded-control bg-inverse px-3 text-sm font-medium text-on-inverse">Open a UPI app</a><CopyButton text={intent.payeeUpi} label="Copy UPI ID" /></div></div>{demo && <Note>This UPI ID does not exist. No money can move in a demo lane.</Note>}<form className="space-y-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); onPaid(ref.trim()); }}><Field label={refRequired ? "UPI reference number" : "UPI reference number (optional)"} hint="The receiver checks this against their account, then confirms."><Input value={ref} onChange={(e) => setRef(e.target.value)} required={refRequired} minLength={refRequired ? 4 : undefined} maxLength={40} /></Field><Button type="submit" className="w-full" busy={busy}>I have paid</Button></form></div>}</Dialog>;
}
