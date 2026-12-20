"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui";

interface Rec extends EventTarget { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onerror: (e: { error: string }) => void; onend: () => void }
const ctor = () => (typeof window === "undefined" ? undefined : ((window as unknown as Record<string, new () => Rec>).SpeechRecognition ?? (window as unknown as Record<string, new () => Rec>).webkitSpeechRecognition));
const WHY: Record<string, string> = { "not-allowed": "The microphone is blocked. Allow it in your browser's site settings.", "no-speech": "I did not hear anything. Try again closer to the phone.", network: "Speech recognition needs a connection in this browser. You can type instead.", "audio-capture": "No microphone was found." };

/** Turns speech into text with the browser's own recogniser. Nothing is ordered or sold until the person confirms the text. */
export function Speak({ lang, onText, label = "Speak" }: { lang: string; onText: (t: string, final: boolean) => void; label?: string }) {
  const [has, setHas] = useState<boolean | null>(null), [on, setOn] = useState(false), rec = useRef<Rec | null>(null);
  useEffect(() => { setHas(!!ctor()); return () => rec.current?.abort(); }, []);
  if (has === false) return <p className="text-sm text-muted">This browser has no speech recognition. Type the order, or use Chrome or Edge to speak it.</p>;
  const start = () => {
    const C = ctor(); if (!C) return;
    const r = new C(); rec.current = r; r.lang = lang; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => { const all = Array.from(e.results); onText(all.map((x) => x[0]!.transcript).join(" ").trim(), all.every((x) => x.isFinal)); };
    r.onerror = (e) => { if (e.error !== "aborted") toast.error(WHY[e.error] ?? "Speech recognition stopped. You can type instead."); };
    r.onend = () => setOn(false);
    r.start(); setOn(true);
  };
  return <Button variant={on ? "accent" : "outline"} icon={on ? Square : Mic} onClick={on ? () => rec.current?.stop() : start} aria-pressed={on}>{on ? "Listening. Tap to stop" : label}</Button>;
}
export const SPEECH_LANGS = [{ id: "hi-IN", label: "हिन्दी" }, { id: "kn-IN", label: "ಕನ್ನಡ" }, { id: "en-IN", label: "English" }];
export const speechFor = (l: string) => (l === "hi" ? "hi-IN" : l === "kn" ? "kn-IN" : "en-IN");
export const SPEECH_NOTE = "Your browser turns speech into text, and some browsers send the audio to their maker to do that. KiranaQ receives only the text.";
/** Reads an instruction aloud, so a rider does not have to look at the screen. */
export function say(text: string, lang = "en-IN") { if (!("speechSynthesis" in window)) return false; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = lang; speechSynthesis.speak(u); return true; }
