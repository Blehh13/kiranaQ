"use client";
import { useRef, useState } from "react";
import { Camera, Check, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { ProofBundle } from "@kiranaq/shared";
import { useAct, useSession } from "@/lib/client";
import { locate, signBundle } from "@/lib/device";
import { keep, motionTrace, prepare, type Shot } from "@/lib/photos";
import type { Stop, Trip } from "@/lib/types";
import { Button, Dialog, Note } from "./ui";
/** Capture, sign, send. The record is signed on this device before anything leaves it. */
export function DeliverDialog({ trip, stop, demo, onClose }: { trip: Trip; stop: Stop | null; demo: boolean; onClose: (proofId?: string) => void }) {
  const { me } = useSession(), [shot, setShot] = useState<Shot | null>(null), [doing, setDoing] = useState<string | null>(null), file = useRef<HTMLInputElement>(null), send = useAct("delivery.complete", { done: (r) => (r.proof.status === "verified" ? "Delivered. The proof is signed and verified." : "Delivered. The proof was flagged for a closer look.") });
  const go = async () => {
    if (!stop) return;
    try {
      let gps: ProofBundle["gps"] = null, motion: string | null = null;
      if (demo) gps = { latitude: stop.lat, longitude: stop.lng, accuracy: 8 };
      else { setDoing("Finding your position"); const p = await locate(); if (p) gps = { latitude: Math.round(p.coords.latitude * 1e6) / 1e6, longitude: Math.round(p.coords.longitude * 1e6) / 1e6, accuracy: Math.round(p.coords.accuracy) }; setDoing("Recording movement for two seconds"); motion = await motionTrace(); }
      setDoing("Signing on this device");
      const bundle: ProofBundle = { v: 1, order_id: stop.orderId!, rider_id: trip.riderId, timestamp: new Date().toISOString(), gps, photo_sha256: shot?.sha ?? null, gyro_trace_sha256: motion, app_build: "web-0.1.0", simulated: demo };
      const signed = await signBundle(me.user.id, bundle);
      if (shot) await keep(shot.sha, shot.blob);
      const r = await send.mutateAsync({ stopId: stop.id, body: { bundle, ...signed } });
      setShot(null); onClose(r.proof.id);
    } catch (e) { if (!send.isError) toast.error((e as Error).message); } finally { setDoing(null); }
  };
  return <Dialog open={!!stop} onOpenChange={(o) => { if (!o && !doing) onClose(); }} title={stop ? `Deliver to ${stop.title}` : ""} sub="This device signs a record of the delivery. Anyone with the code can check it later.">
    {demo && <Note className="mb-4">In the demo lane the position is made up and the proof is marked as simulated. A real delivery uses your device&apos;s location.</Note>}
    <input ref={file} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Photo of the delivery" onChange={(e) => { const f = e.target.files?.[0]; if (f) void prepare(f).then(setShot, () => toast.error("That photo could not be read.")); e.target.value = ""; }} />
    {shot ? <div className="relative mb-4"><img src={shot.url} alt="The delivery at the door" className="max-h-64 w-full rounded-control object-cover" /><Button size="sm" variant="outline" className="absolute right-2 bottom-2 bg-bg" onClick={() => file.current?.click()}>Take it again</Button></div> : <button type="button" onClick={() => file.current?.click()} className="mb-4 flex h-36 w-full flex-col items-center justify-center gap-2 rounded-control border border-dashed border-line-strong hover:border-ink"><Camera className="size-6" aria-hidden /><span className="font-medium">Photograph the bag at the door</span><span className="text-sm text-muted">Optional. It stays on this device unless you share it.</span></button>}
    <Button variant="accent" size="lg" className="w-full" disabled={!!doing} icon={doing ? undefined : ShieldCheck} onClick={() => void go()}>{doing ? <><Loader2 className="size-4 animate-spin" aria-hidden />{doing}</> : "Sign and deliver"}</Button>
    <p className="mt-3 flex items-center gap-1.5 text-sm text-muted"><Check className="size-4" aria-hidden />Browser keys are software keys. The Android app can use the phone&apos;s security chip.</p></Dialog>;
}
