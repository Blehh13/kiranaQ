"use client";
import { sha256Hex } from "@kiranaq/shared";
/** Doorstep photos stay in this browser. Only the fingerprint is signed and sent, until the rider chooses to share the picture. */
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("kiranaq-photos", 1); r.onupgradeneeded = () => r.result.createObjectStore("photos"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async <T,>(m: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest) => { const db = await open(); return new Promise<T>((ok, no) => { const r = f(db.transaction("photos", m).objectStore("photos")); r.onsuccess = () => { ok(r.result as T); db.close(); }; r.onerror = () => { no(r.error); db.close(); }; }); };
export interface Shot { blob: Blob; sha: string; url: string }
/** Shrinks the picture first, so the file that is signed is the same file that can be shared later. Re-encoding also drops its location tag. */
export async function prepare(file: File): Promise<Shot> {
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The photo could not be read."))), "image/jpeg", 0.8));
  return { blob, sha: sha256Hex(new Uint8Array(await blob.arrayBuffer())), url: URL.createObjectURL(blob) };
}
export const keep = (sha: string, b: Blob) => run("readwrite", (s) => s.put(b, sha));
export const find = (sha: string) => run<Blob | undefined>("readonly", (s) => s.get(sha));
export async function base64(b: Blob) { const bytes = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); }
/** Two seconds of device movement, reduced to a fingerprint. Returns null on a device without sensors. */
export async function motionTrace(ms = 2000): Promise<string | null> {
  const D = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  if (!D) return null;
  if (D.requestPermission && (await D.requestPermission().catch(() => "denied")) !== "granted") return null;
  const rows: string[] = [], on = (e: DeviceMotionEvent) => { const r = e.rotationRate; if (r?.alpha != null) rows.push([Math.round(e.timeStamp), r.alpha, r.beta, r.gamma].map((v) => Number(v ?? 0).toFixed(3)).join(",")); };
  addEventListener("devicemotion", on); await new Promise((r) => setTimeout(r, ms)); removeEventListener("devicemotion", on);
  return rows.length > 5 ? sha256Hex(rows.join(";")) : null;
}
