import { formatPaise } from "@kiranaq/shared";
export { formatPaise as rupees, formatQty as qty } from "@kiranaq/shared";
/* The phone's engine may lack full Intl data, so Indian time is worked out here. */
const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], ist = (d: string | Date) => new Date(new Date(d).getTime() + 330 * 60_000);
export const time = (d: string | Date) => { const t = ist(d), h = t.getUTCHours(); return `${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
export const day = (d: string | Date) => { const t = ist(d); return `${t.getUTCDate()} ${M[t.getUTCMonth()]}`; };
export const dayTime = (d: string | Date) => `${day(d)}, ${time(d)}`;
export const wholeRupees = (p: number) => formatPaise(Math.round(p / 100) * 100, { decimals: false });
export const mins = (m: number | null | undefined) => (m == null ? "No data" : m < 1 ? "under 1 min" : `${m < 10 ? Math.round(m * 10) / 10 : Math.round(m)} min`);
export const pct = (v: number | null | undefined) => (v == null ? "No data" : `${Math.round(v)}%`);
export const metres = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function ago(d: string | Date) { const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : day(d); }
export function until(d: string | Date) { const m = Math.round((new Date(d).getTime() - Date.now()) / 60_000); return m > 0 ? `in ${m} min` : m === 0 ? "now" : `${-m} min late`; }
export const KEY_LABEL: Record<string, string> = { hardware_attested: "Hardware key, attested", hardware_reported: "Hardware key, reported by the phone", software: "Software key", simulated: "Simulated key" };
export const KEY_NOTE: Record<string, string> = {
  hardware_attested: "The key lives in the phone's security chip, and its certificate chain was checked.",
  hardware_reported: "The phone says the key lives in its security chip. The certificate chain has not been checked by the server.",
  software: "The key is held by software on the rider's phone. Someone with full control of that phone could misuse it.",
  simulated: "This is a demo. The server holds the key, so the signature shows how checking works and proves nothing about a real delivery.",
};
