"use client";
import { fromB64url, b64url, proofMessage, type ProofBundle } from "@kiranaq/shared";
import { signingMessage } from "@kiranaq/ledger";
import { api } from "./client";

/**
 * This browser's signing key. The private half is created non-extractable and stays in IndexedDB, so no script, not
 * even ours, can read it out. It is still a software key, and the server records it as one.
 */
const DB = "kiranaq-keys";
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("keys"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> { const db = await open(); return new Promise((ok, no) => { const r = f(db.transaction("keys", mode).objectStore("keys")); r.onsuccess = () => { ok(r.result as T); db.close(); }; r.onerror = () => { no(r.error); db.close(); }; }); }
interface Saved { pair: CryptoKeyPair; deviceId: string }

const ready = new Map<string, Promise<Saved>>();
const load = (userId: string) => { const p = ready.get(userId) ?? make(userId); ready.set(userId, p); p.catch(() => ready.delete(userId)); return p; };
async function make(userId: string): Promise<Saved> {
  const saved = await store<Saved | undefined>("readonly", (s) => s.get(userId));
  if (saved && (await api("devices.list")).some((d) => d.id === saved.deviceId)) return saved;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), ua = navigator.userAgent;
  const d = await api("devices.register", { body: { name: `${/Edg/.test(ua) ? "Edge" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : "Browser"} on ${/Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "this computer"}`, platform: "web", publicKey, keyBacking: "software" } });
  const v = { pair, deviceId: d.id };
  await store("readwrite", (s) => s.put(v, userId));
  return v;
}
async function sign(userId: string, message: string) {
  const k = await load(userId), sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.pair.privateKey, new TextEncoder().encode(message));
  return { signature: b64url(new Uint8Array(sig)), deviceId: k.deviceId };
}
export const signBundle = (userId: string, b: ProofBundle) => sign(userId, proofMessage(b));
export const signEntry = (userId: string, hash: string) => sign(userId, signingMessage(hash));

/** Checks a proof with the browser's own cryptography, so a visitor need not trust our server's answer. */
export async function verifyHere(message: string, signature: string, publicKey: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", fromB64url(publicKey) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64url(signature) as BufferSource, new TextEncoder().encode(message));
}
export const locate = () => new Promise<GeolocationPosition | null>((ok) => { if (!navigator.geolocation) ok(null); else navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5_000 }); });
