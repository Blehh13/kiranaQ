"use client";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Copy, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { Button, Dialog, Input } from "./ui";

/** Always dark on white, because scanners struggle with inverted codes. */
export function Qr({ value, size = 208, label }: { value: string; size?: number; label: string }) {
  const [svg, set] = useState("");
  useEffect(() => { let live = true; void QRCode.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0B0B0B", light: "#FFFFFF" } }).then((s) => { if (live) set(s); }); return () => { live = false; }; }, [value]);
  return <div role="img" aria-label={label} className="inline-block rounded-card border border-line bg-[#fff] p-4" style={{ width: size + 34, height: size + 34 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
export const CopyButton = ({ text, label = "Copy" }: { text: string; label?: string }) => <Button variant="outline" size="sm" icon={Copy} onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast.error("Copying is blocked in this browser."))}>{label}</Button>;

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
/** Reads a code with the camera where the browser can, and always accepts typing as well. */
export function ScanButton({ formats, onCode, label, title, placeholder }: { formats: string[]; onCode: (c: string) => void; label: string; title: string; placeholder: string }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [cam, setCam] = useState<"off" | "on" | "none">("off"), video = useRef<HTMLVideoElement>(null);
  const done = (c: string) => { setOpen(false); setText(""); onCode(c); };
  useEffect(() => {
    if (!open) return;
    const D = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!D || !navigator.mediaDevices) { setCam("none"); return; }
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); } catch { setCam("none"); return; }
      if (stop || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.current.srcObject = stream; await video.current.play().catch(() => undefined); setCam("on");
      const d = new D({ formats });
      while (!stop) { const hit = (await d.detect(video.current).catch(() => []))[0]; if (hit && !stop) { navigator.vibrate?.(40); done(hit.rawValue); return; } await new Promise((r) => setTimeout(r, 180)); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); setCam("off"); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  }, [open]); // the callback closes the dialog, which tears this down
  return <><Button variant="outline" icon={ScanLine} onClick={() => setOpen(true)}>{label}</Button><Dialog open={open} onOpenChange={setOpen} title={title}>{cam !== "none" && <video ref={video} muted playsInline className="mb-4 aspect-[4/3] w-full rounded-control bg-sunken object-cover" />}{cam === "none" && <p className="mb-3 text-sm text-muted">This browser cannot scan with the camera, so type or paste the code.</p>}<form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) done(text.trim()); }}><Input autoFocus={cam === "none"} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} /><Button type="submit" disabled={!text.trim()}>Use</Button></form></Dialog></>;
}
