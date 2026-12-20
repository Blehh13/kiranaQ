import { describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import {
  b64url, canonicalJson, capOffer, formatPaise, formatQty, fromB64url, fromLocal, generateKeyPair, haversineM, isValidPublicKey,
  lineTotalPaise, newId, proofHash, proofMessage, readInvite, signEs256, signInvite, toLocal, verifyEs256, verifyProof, type ProofBundle,
} from "../src";

const at = { lat: 12.9969, lng: 77.5701 };
const bundle: ProofBundle = {
  v: 1, order_id: newId(), rider_id: newId(), timestamp: "2026-12-20T14:17:12.000Z",
  gps: { latitude: at.lat, longitude: at.lng, accuracy: 5 }, photo_sha256: "a".repeat(64), gyro_trace_sha256: null, app_build: "test", simulated: false,
};

describe("money and quantity", () => {
  it("prices lines in whole paise", () => {
    expect(lineTotalPaise(2800, 2000)).toBe(5600);
    expect(lineTotalPaise(4000, 500)).toBe(2000);
    expect(lineTotalPaise(333, 500)).toBe(167);
  });
  it("formats with Indian grouping", () => {
    expect(formatPaise(12345678)).toBe("₹1,23,456.78");
    expect(formatPaise(99900)).toBe("₹999");
    expect(formatQty(500, "kg")).toBe("500 g");
    expect(formatQty(2000, "packet")).toBe("2 packets");
  });
});

describe("crypto", () => {
  it("canonicalises independent of key order", () => expect(canonicalJson({ b: 1, a: [true, null], c: undefined })).toBe('{"a":[true,null],"b":1}'));
  it("round-trips base64url at every length", () => {
    for (let n = 0; n < 70; n++) { const b = webcrypto.getRandomValues(new Uint8Array(n)); expect(fromB64url(b64url(b))).toEqual(b); }
  });
  it("makes unique, time-ordered ids", () => {
    expect(newId(1000) < newId(2000)).toBe(true);
    expect(new Set(Array.from({ length: 2000 }, () => newId())).size).toBe(2000);
  });
  it("verifies signatures made by a browser's WebCrypto", async () => {
    const kp = (await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const pub = b64url(new Uint8Array(await webcrypto.subtle.exportKey("raw", kp.publicKey)));
    expect(isValidPublicKey(pub)).toBe(true);
    for (let i = 0; i < 20; i++) { // enough tries to meet both low-S and high-S signatures
      const sig = b64url(new Uint8Array(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode("m" + i))));
      expect(verifyEs256("m" + i, sig, pub)).toBe(true);
      expect(verifyEs256("x" + i, sig, pub)).toBe(false);
    }
  });
  it("rejects junk keys", () => expect(isValidPublicKey("abc")).toBe(false));
});

describe("ASLI proof", () => {
  const k = generateKeyPair();
  const base = { bundle, signature: signEs256(proofMessage(bundle), k.privateKey), publicKey: k.publicKey, storedHash: proofHash(bundle), keyBacking: "software" as const, dropAt: at };
  it("verifies an untouched proof", () => expect(verifyProof(base).status).toBe("verified"));
  it("detects any edited field", () => {
    for (const edit of [{ order_id: newId() }, { timestamp: "2026-12-20T14:00:00.000Z" }, { simulated: true }, { gps: { ...bundle.gps!, latitude: 13 } }])
      expect(verifyProof({ ...base, bundle: { ...bundle, ...edit } }).status).toBe("invalid");
  });
  it("rejects an edit even when the hash was recomputed", () => {
    const edited = { ...bundle, order_id: newId() };
    expect(verifyProof({ ...base, bundle: edited, storedHash: proofHash(edited) }).status).toBe("invalid");
  });
  it("rejects another device's key", () => expect(verifyProof({ ...base, publicKey: generateKeyPair().publicKey }).status).toBe("invalid"));
  it("flags a proof captured far away", () => expect(verifyProof({ ...base, dropAt: fromLocal(at, { x: 400, y: 0 }) }).status).toBe("flagged"));
  it("flags a proof with no location", () => {
    const b = { ...bundle, gps: null };
    expect(verifyProof({ ...base, bundle: b, signature: signEs256(proofMessage(b), k.privateKey), storedHash: proofHash(b) }).status).toBe("flagged");
  });
});

it("caps offers so total stock never leaks", () => { expect(capOffer(2000, 200_000)).toBe(2000); expect(capOffer(2000, 2000)).toBe(2000); expect(capOffer(2000, -5)).toBe(0); });
it("projects to local metres and back", () => {
  const p = fromLocal(at, { x: 120, y: -280 });
  expect(toLocal(at, p).x).toBeCloseTo(120, 3);
  expect(haversineM(at, p)).toBeCloseTo(Math.hypot(120, 280), 0);
});
it("signs invitations and rejects forged or expired ones", () => {
  const c = signInvite({ k: "lane", id: "x", exp: Date.now() + 1000 }, "s");
  expect(readInvite(c, "s")?.id).toBe("x");
  expect(readInvite(`https://host/join?c=${c}`, "s")?.id).toBe("x");
  expect(readInvite(c, "other")).toBeNull();
  expect(readInvite(c, "s", Date.now() + 5000)).toBeNull();
});
