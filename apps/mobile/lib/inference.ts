import type { LocalInferenceProvider } from "@kiranaq/ai-core";
/**
 * The place where an on-device model plugs in. None is chosen or shipped. Until one is registered, the phone reads orders
 * and answers questions with fixed rules. Whatever is registered can only suggest: it has no way to change stock, money or trips.
 */
let provider: LocalInferenceProvider | null = null;
export const registerLocalInference = (p: LocalInferenceProvider | null) => { provider = p; };
export async function localInference(): Promise<LocalInferenceProvider | null> { try { if (!provider) return null; if (!(await provider.isReady())) await provider.load(); return provider; } catch { return null; } }
export const localInferenceName = () => provider?.name ?? null;
