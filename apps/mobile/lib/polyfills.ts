/* The shared packages use a few web-standard functions that the phone's JavaScript engine may lack. */
import { getRandomValues } from "expo-crypto";
const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown }; structuredClone?: unknown };
if (!g.crypto?.getRandomValues) g.crypto = { ...g.crypto, getRandomValues };
g.structuredClone ??= (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
(AbortSignal as { timeout?: (ms: number) => AbortSignal }).timeout ??= (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
