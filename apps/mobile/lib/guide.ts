import { haversineM, toLocal, type LatLng } from "@kiranaq/shared";
import type { Stop, Trip } from "./types";

/** Spoken help for riders. It says where the next stop is and when it is close, so nobody has to look at the phone while moving. */
export type GuideLang = "en" | "hi" | "kn";
const WORDS = {
  en: {
    dirs: ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"], pickup: (s: string) => `Collect at ${s}.`, drop: (s: string) => `Deliver to ${s}.`, way: (m: string, d: string) => `It is ${m} away, to the ${d}.`, near: (s: string) => `${s} is close.`,
    here: (s: string) => `You have reached ${s}. Stop safely before you touch the phone.`, done: "That was the last stop. Well done.", m: (n: number) => (n < 1000 ? `${n} metres` : `${(n / 1000).toFixed(1)} kilometres`),
  },
  hi: {
    dirs: ["उत्तर", "उत्तर-पूर्व", "पूर्व", "दक्षिण-पूर्व", "दक्षिण", "दक्षिण-पश्चिम", "पश्चिम", "उत्तर-पश्चिम"], pickup: (s: string) => `${s} से सामान लेना है।`, drop: (s: string) => `${s} को देना है।`, way: (m: string, d: string) => `${d} की तरफ़, ${m} दूर।`, near: (s: string) => `${s} पास ही है।`,
    here: (s: string) => `${s} आ गया। फ़ोन छूने से पहले गाड़ी सुरक्षित रोकिए।`, done: "यह आख़िरी स्टॉप था। शाबाश।", m: (n: number) => (n < 1000 ? `${n} मीटर` : `${(n / 1000).toFixed(1)} किलोमीटर`),
  },
  kn: {
    dirs: ["ಉತ್ತರ", "ಈಶಾನ್ಯ", "ಪೂರ್ವ", "ಆಗ್ನೇಯ", "ದಕ್ಷಿಣ", "ನೈಋತ್ಯ", "ಪಶ್ಚಿಮ", "ವಾಯವ್ಯ"], pickup: (s: string) => `${s} ನಿಂದ ಸಾಮಾನು ತೆಗೆದುಕೊಳ್ಳಿ.`, drop: (s: string) => `${s} ಗೆ ತಲುಪಿಸಿ.`, way: (m: string, d: string) => `${d} ದಿಕ್ಕಿನಲ್ಲಿ, ${m} ದೂರ.`, near: (s: string) => `${s} ಹತ್ತಿರದಲ್ಲಿದೆ.`,
    here: (s: string) => `${s} ಬಂದಿದೆ. ಫೋನ್ ಮುಟ್ಟುವ ಮೊದಲು ಸುರಕ್ಷಿತವಾಗಿ ನಿಲ್ಲಿಸಿ.`, done: "ಇದು ಕೊನೆಯ ನಿಲ್ದಾಣ. ಶಾಬಾಶ್.", m: (n: number) => (n < 1000 ? `${n} ಮೀಟರ್` : `${(n / 1000).toFixed(1)} ಕಿಲೋಮೀಟರ್`),
  },
} as const;
export const nextStop = (t: Trip): Stop | null => t.stops.find((s) => !s.doneAt) ?? null;
/** Rounded so it is easy to hear. */
export const roughly = (m: number) => (m < 100 ? Math.max(10, Math.round(m / 10) * 10) : m < 1000 ? Math.round(m / 50) * 50 : Math.round(m / 100) * 100);
/** 0 is north, then clockwise in eighths. */
export function direction(from: LatLng, to: LatLng): number { const p = toLocal(from, to); return (Math.round((Math.atan2(p.x, p.y) * 4) / Math.PI) + 8) % 8; }
export function legPrompt(s: Stop, at: LatLng | null, lang: GuideLang) { const w = WORDS[lang], head = s.kind === "pickup" ? w.pickup(s.title) : w.drop(s.title); return at ? `${head} ${w.way(w.m(roughly(haversineM(at, s))), w.dirs[direction(at, s)]!)}` : head; }

/** Remembers what was said for each stop, so every line is spoken once. */
export class Guide {
  private said = new Set<string>();
  constructor(public lang: GuideLang) {}
  /** What to say now, if anything. */
  next(trip: Trip | null, at: (LatLng & { accuracy: number }) | null): string | null {
    if (trip?.status !== "started" && trip?.status !== "completed") return null;
    const s = nextStop(trip), w = WORDS[this.lang]; if (!s) return this.once(`${trip.id}/done`, w.done);
    if (at) {
      const m = haversineM(at, s);
      if (m <= 25 + Math.min(at.accuracy, 25)) { this.said.add(`${s.id}/go`).add(`${s.id}/near`); return this.once(`${s.id}/here`, w.here(s.title)); }
      if (m <= 120 && this.said.has(`${s.id}/go`)) return this.once(`${s.id}/near`, w.near(s.title));
    }
    return this.once(`${s.id}/go`, legPrompt(s, at, this.lang));
  }
  private once(k: string, text: string) { if (this.said.has(k)) return null; this.said.add(k); return text; }
}
