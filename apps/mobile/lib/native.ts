import { requireOptionalNativeModule, type EventSubscription } from "expo";

/** The app's own Kotlin module, in modules/kiranaq-native. It is null in the browser preview, and every caller has a fallback. */
interface Events { onLink: (e: { id: string; up: boolean }) => void; onData: (e: { id: string; text: string }) => void; onRadioProblem: (e: { message: string }) => void; onBeat: () => void; onSpeech: (e: SpeechEvent) => void }
export interface SpeechEvent { type: "ready" | "partial" | "final" | "end" | "error"; text?: string; confidence?: number | null; onDevice?: boolean; reason?: "nothing" | "network" | "permission" | "language" | "other" }
export interface KiranaqNative {
  ensureKey(alias: string): Promise<{ publicKey: string; backing: "strongbox" | "tee" | "software"; chain: string[] }>; sign(alias: string, message: string): Promise<string>; removeKey(alias: string): Promise<void>;
  startRadio(serviceId: string, name: string): Promise<void>; stopRadio(): Promise<void>; send(id: string, text: string): Promise<void>;
  speechAvailable(): { any: boolean; onDevice: boolean }; startListening(language: string, offline: boolean): Promise<void>; finishListening(): Promise<void>; cancelListening(): Promise<void>;
  addListener<K extends keyof Events>(name: K, f: Events[K]): EventSubscription;
}
export const native = requireOptionalNativeModule<KiranaqNative>("KiranaqNative");
