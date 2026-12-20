import { p256 } from "@noble/curves/nist.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export type Json = string | number | boolean | null | undefined | Json[] | { [k: string]: Json };

/** RFC 8785-style canonical JSON for our payloads: sorted keys, no whitespace, undefined dropped, finite numbers only. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new TypeError("canonicalJson: non-finite number");
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x === undefined ? null : x)).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
  }
  throw new TypeError(`canonicalJson: unsupported ${typeof v}`);
}

export const sha256Hex = (data: string | Uint8Array) => bytesToHex(sha256(typeof data === "string" ? utf8ToBytes(data) : data));
export const hmacHex = (key: string, msg: string) => bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(msg)));
export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function b64url(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[n >> 18]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "") + (i + 2 < b.length ? B64[n & 63]! : "");
  }
  return s;
}
export function fromB64url(s: string): Uint8Array {
  const clean = s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0, bits = 0, o = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new TypeError("invalid base64url");
    buf = ((buf << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
  }
  return out;
}

/** Time-ordered UUID (v7): unique across devices without coordination, and index-friendly. */
export function newId(now = Date.now()): string {
  const b = randomBytes(16);
  let t = now;
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/* ES256 (ECDSA P-256 + SHA-256). Public keys travel as base64url SEC1 uncompressed points and signatures as
 * base64url r||s, which is what WebCrypto emits. Android Keystore emits DER; the native module converts. */
export interface KeyPair { publicKey: string; privateKey: string }

export function generateKeyPair(): KeyPair {
  const sk = p256.utils.randomSecretKey();
  return { publicKey: b64url(p256.getPublicKey(sk, false)), privateKey: b64url(sk) };
}
/** A key pair fixed by a secret seed. Used only for simulated people in demo lanes. */
export function keyPairFromSeed(seedHex: string): KeyPair {
  const sk = sha256(utf8ToBytes(seedHex));
  return { publicKey: b64url(p256.getPublicKey(sk, false)), privateKey: b64url(sk) };
}
export const signEs256 = (message: string, privateKey: string) => b64url(p256.sign(utf8ToBytes(message), fromB64url(privateKey)));
export function verifyEs256(message: string, signature: string, publicKey: string): boolean {
  try {
    return p256.verify(fromB64url(signature), utf8ToBytes(message), fromB64url(publicKey), { lowS: false });
  } catch {
    return false;
  }
}
export function isValidPublicKey(publicKey: string): boolean {
  try { p256.Point.fromBytes(fromB64url(publicKey)).assertValidity(); return true; } catch { return false; }
}
/** Short, human-comparable key identifier. */
export const keyFingerprint = (publicKey: string) => sha256Hex(publicKey).slice(0, 16);
