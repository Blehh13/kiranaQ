"use client";
import { Logo, ThemeToggle } from "@/components/shell";
import { Badge, Card, Load, Status } from "@/components/ui";
import { CheckList, KEY_NOTE } from "@/components/proof-bits";
import { useApi } from "@/lib/client";
import { fullTime, KEY_LABEL } from "@/lib/format";
const HEAD = { verified: "This delivery proof checks out", flagged: "The signature is good, but something needs a look", invalid: "This proof does not verify" };
export function PublicProofView({ id }: { id: string }) {
  const q = useApi("proofs.verify", { id });
  return (
    <div className="min-h-dvh"><header className="flex items-center justify-between px-5 py-3 sm:px-8"><Logo /><ThemeToggle /></header>
      <main className="mx-auto max-w-xl px-5 pt-8 pb-16"><Load q={q} rows={5}>{(p) => (
        <><div className="mb-3 flex flex-wrap gap-2"><Status s={p.status} />{p.simulated && <Badge tone="accent">Simulated delivery</Badge>}</div>
          <h1 className="text-3xl">{HEAD[p.status]}</h1><p className="mt-2 text-muted">Order {p.orderCode} from {p.laneName}. Captured {fullTime(p.capturedAt)}, received {fullTime(p.receivedAt)}. It was checked again just now.</p>
          <Card className="mt-6 px-5"><CheckList checks={p.checks} /></Card>
          <dl className="mt-6 space-y-4 text-sm"><div><dt className="font-medium">{KEY_LABEL[p.keyBacking]}</dt><dd className="text-muted">{KEY_NOTE[p.keyBacking]}</dd></div><div><dt className="font-medium">Key fingerprint</dt><dd className="font-mono break-all text-muted">{p.keyFingerprint}</dd></div><div><dt className="font-medium">SHA-256 of the signed record</dt><dd className="font-mono break-all text-muted">{p.bundleHash}</dd></div></dl>
          <p className="mt-6 text-sm text-muted">A verified proof is strong evidence that this rider&apos;s device signed this record. It is not certainty about everything that happened at the door. Names, addresses and locations are left out of this public page.</p></>
      )}</Load></main></div>
  );
}
