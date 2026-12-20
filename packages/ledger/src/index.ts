import { canonicalJson, sha256Hex, verifyEs256 } from "@kiranaq/shared";

/** The part of a ledger entry that is hashed and signed. Status changes and signatures live outside it. */
export interface LedgerRecord {
  sequence: number; previous_hash: string; lane: string; from_shop: string; to_shop: string; amount_paise: number;
  reason: { order_id: string; sku: string; qty_milli: number; unit_price_paise: number }; timestamp: string;
}
export const GENESIS_HASH = "0".repeat(64);
export const entryMessage = (r: LedgerRecord) => canonicalJson(r);
export const entryHash = (r: LedgerRecord) => sha256Hex(entryMessage(r));
/** A shop signs the hash, not a paraphrase of it, so a signature covers the amount, both parties and the whole history before it. */
export const signingMessage = (hash: string) => `kiranaq-ledger-v1:${hash}`;
export const verifyEntrySignature = (hash: string, signature: string, publicKey: string) => verifyEs256(signingMessage(hash), signature, publicKey);

export interface ChainProblem { sequence: number; problem: "hash" | "link" | "gap" }
export function verifyChain(entries: { record: LedgerRecord; hash: string }[]): { ok: boolean; checked: number; problems: ChainProblem[] } {
  const problems: ChainProblem[] = [];
  let prev = GENESIS_HASH, seq = 0;
  for (const { record, hash } of [...entries].sort((a, b) => a.record.sequence - b.record.sequence)) {
    if (record.sequence !== seq + 1) problems.push({ sequence: record.sequence, problem: "gap" });
    if (record.previous_hash !== prev) problems.push({ sequence: record.sequence, problem: "link" });
    if (entryHash(record) !== hash) problems.push({ sequence: record.sequence, problem: "hash" });
    prev = hash; seq = record.sequence;
  }
  return { ok: problems.length === 0, checked: entries.length, problems };
}

export interface Iou { id: string; from: string; to: string; amountPaise: number }
export interface NetTransfer { from: string; to: string; amountPaise: number; grossPaise: number; entryIds: string[] }

/** Nightly netting: at most one transfer per pair of shops. A pair that cancels out exactly still closes its entries, at zero. */
export function netPairwise(ious: Iou[]): NetTransfer[] {
  const pairs = new Map<string, { a: string; b: string; net: number; gross: number; ids: string[] }>();
  for (const i of ious) {
    if (!Number.isInteger(i.amountPaise) || i.amountPaise < 0) throw new RangeError("amounts must be whole, non-negative paise");
    if (i.from === i.to) throw new RangeError("a shop cannot owe itself");
    const [a, b] = i.from < i.to ? [i.from, i.to] : [i.to, i.from], key = `${a}|${b}`;
    const p = pairs.get(key) ?? { a, b, net: 0, gross: 0, ids: [] };
    p.net += i.from === a ? i.amountPaise : -i.amountPaise; p.gross += i.amountPaise; p.ids.push(i.id);
    pairs.set(key, p);
  }
  return [...pairs.values()].map((p) => ({ from: p.net >= 0 ? p.a : p.b, to: p.net >= 0 ? p.b : p.a, amountPaise: Math.abs(p.net), grossPaise: p.gross, entryIds: p.ids }));
}

const UPI_ID = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const isUpiId = (s: string) => UPI_ID.test(s);

/** `upi://pay` link for the payer's own app. KiranaQ never sees or holds the money, and opening the link proves nothing. */
export function upiIntent(i: { payeeUpi: string; payeeName: string; amountPaise: number; note: string; reference: string }): string {
  if (!isUpiId(i.payeeUpi)) throw new RangeError("invalid UPI ID");
  if (!Number.isInteger(i.amountPaise) || i.amountPaise <= 0) throw new RangeError("the amount must be a positive number of paise");
  const am = `${Math.floor(i.amountPaise / 100)}.${String(i.amountPaise % 100).padStart(2, "0")}`;
  const q: [string, string][] = [["pa", i.payeeUpi], ["pn", i.payeeName.slice(0, 50)], ["am", am], ["cu", "INR"], ["tn", i.note.slice(0, 80)], ["tr", i.reference.replace(/[^a-zA-Z0-9]/g, "").slice(0, 35)]];
  return `upi://pay?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`).join("&")}`;
}
