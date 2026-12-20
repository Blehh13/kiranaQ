import { formatPaise } from "@kiranaq/shared";
export { formatPaise as rupees, formatQty as qty } from "@kiranaq/shared";

const TZ = "Asia/Kolkata", f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...o }); return (d: string | Date) => x.format(new Date(d)); };
export const time = f({ hour: "numeric", minute: "2-digit" });
export const day = f({ day: "numeric", month: "short" });
export const dayTime = f({ day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const fullTime = f({ day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
export const wholeRupees = (p: number) => formatPaise(Math.round(p / 100) * 100, { decimals: false });
export const mins = (m: number | null | undefined) => (m == null ? "No data" : m < 1 ? "under 1 min" : `${m < 10 ? Math.round(m * 10) / 10 : Math.round(m)} min`);
export const pct = (v: number | null | undefined) => (v == null ? "No data" : `${Math.round(v)}%`);
export const ms = (v: number | null | undefined) => (v == null ? "No data" : v < 1 ? "under 1 ms" : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(1)} s`);
export const metres = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function ago(d: string | Date) {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : day(d);
}
/** "in 4 min" or "3 min late", for a promised time. */
export function until(d: string | Date) { const m = Math.round((new Date(d).getTime() - Date.now()) / 60_000); return m > 0 ? `in ${m} min` : m === 0 ? "now" : `${-m} min late`; }
export const KEY_LABEL: Record<string, string> = { hardware_attested: "Hardware key, attested", hardware_reported: "Hardware key, reported by the phone", software: "Software key", simulated: "Simulated key" };
export const LANG_LABEL: Record<string, string> = { en: "English", hi: "Hindi", kn: "Kannada", "hi-en": "Hinglish", "kn-en": "Kannada and English", mixed: "Mixed languages" };
export const CHANNEL_LABEL: Record<string, string> = { app: "App", text: "Typed", voice: "Voice", share: "Shared message", counter: "Counter", ondc: "ONDC" };
export const memory = (bytes: number) => (bytes < 1e5 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
