import { describe, expect, it } from "vitest";
import { generateKeyPair, signEs256 } from "@kiranaq/shared";
import { entryHash, GENESIS_HASH, netPairwise, signingMessage, upiIntent, verifyChain, verifyEntrySignature, type LedgerRecord } from "../src";

const chain = (n: number) => {
  let prev = GENESIS_HASH;
  return Array.from({ length: n }, (_, i) => {
    const record: LedgerRecord = { sequence: i + 1, previous_hash: prev, lane: "l", from_shop: "a", to_shop: "b", amount_paise: 100 * (i + 1), reason: { order_id: "o", sku: "s", qty_milli: 1000, unit_price_paise: 100 * (i + 1) }, timestamp: "2026-12-20T00:00:00.000Z" };
    prev = entryHash(record);
    return { record, hash: prev };
  });
};
describe("hash chain", () => {
  it("accepts an untouched chain", () => expect(verifyChain(chain(20))).toMatchObject({ ok: true, checked: 20 }));
  it("finds an edited amount, even when its own hash was recomputed", () => {
    const c = chain(5); c[2]!.record.amount_paise = 1;
    expect(verifyChain(c).problems).toEqual([{ sequence: 3, problem: "hash" }]);
    c[2]!.hash = entryHash(c[2]!.record);
    expect(verifyChain(c).problems).toEqual([{ sequence: 4, problem: "link" }]);
  });
  it("finds a deleted entry", () => { const c = chain(5); c.splice(2, 1); expect(verifyChain(c).problems.map((p) => p.problem)).toEqual(["gap", "link"]); });
  it("checks shop signatures", () => {
    const k = generateKeyPair(), h = chain(1)[0]!.hash, s = signEs256(signingMessage(h), k.privateKey);
    expect(verifyEntrySignature(h, s, k.publicKey)).toBe(true);
    expect(verifyEntrySignature(GENESIS_HASH, s, k.publicKey)).toBe(false);
  });
});
describe("netting", () => {
  it("nets each pair into one transfer in the right direction", () => {
    const n = netPairwise([{ id: "1", from: "s", to: "l", amountPaise: 5600 }, { id: "2", from: "l", to: "s", amountPaise: 1600 }, { id: "3", from: "s", to: "g", amountPaise: 2000 }]);
    expect(n).toEqual([{ from: "s", to: "l", amountPaise: 4000, grossPaise: 7200, entryIds: ["1", "2"] }, { from: "s", to: "g", amountPaise: 2000, grossPaise: 2000, entryIds: ["3"] }]);
  });
  it("preserves every shop's net position on random ledgers", () => {
    const shops = ["a", "b", "c", "d"], pos = (x: { from: string; to: string; amountPaise: number }[]) => shops.map((s) => x.reduce((t, i) => t + (i.to === s ? i.amountPaise : 0) - (i.from === s ? i.amountPaise : 0), 0));
    for (let k = 0; k < 100; k++) {
      const ious = Array.from({ length: 30 }, (_, i) => { const f = (Math.random() * 4) | 0, t = (f + 1 + ((Math.random() * 3) | 0)) % 4; return { id: String(i), from: shops[f]!, to: shops[t]!, amountPaise: (Math.random() * 1e5) | 0 }; });
      const n = netPairwise(ious);
      expect(pos(n)).toEqual(pos(ious)); expect(n.length).toBeLessThanOrEqual(6);
      expect(n.flatMap((x) => x.entryIds).sort()).toEqual(ious.map((i) => i.id).sort());
    }
  });
  it("closes a pair that cancels out", () => expect(netPairwise([{ id: "1", from: "a", to: "b", amountPaise: 50 }, { id: "2", from: "b", to: "a", amountPaise: 50 }])).toMatchObject([{ amountPaise: 0, entryIds: ["1", "2"] }]));
  it("rejects fractional money", () => expect(() => netPairwise([{ id: "1", from: "a", to: "b", amountPaise: 1.5 }])).toThrow());
});
it("builds a UPI link", () => {
  expect(upiIntent({ payeeUpi: "lakshmi@upi", payeeName: "Lakshmi Provisions", amountPaise: 18405, note: "KiranaQ net 2026-12-20", reference: "ab-12" })).toBe("upi://pay?pa=lakshmi@upi&pn=Lakshmi%20Provisions&am=184.05&cu=INR&tn=KiranaQ%20net%202026-12-20&tr=ab12");
  expect(() => upiIntent({ payeeUpi: "not a upi", payeeName: "x", amountPaise: 1, note: "", reference: "" })).toThrow();
  expect(() => upiIntent({ payeeUpi: "a1@upi", payeeName: "x", amountPaise: 0, note: "", reference: "" })).toThrow();
});
