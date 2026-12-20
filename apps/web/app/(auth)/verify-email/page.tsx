"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui";
import { useAct } from "@/lib/client";
/* A button, not an automatic request: mail scanners open links, and would use up the one-time token. */
function Body() {
  const token = useSearchParams().get("token"), go = useAct("auth.verifyEmail", { quiet: true });
  if (go.isSuccess) return <><h1 className="text-3xl">Your email is confirmed</h1><ButtonLink href="/app" className="mt-6">Open the app</ButtonLink></>;
  return <><h1 className="text-3xl">Confirm your email</h1><p className="mt-2 text-muted">{go.error ? go.error.message : token ? "One tap and you are done." : "This link is incomplete. Open the one in your email again."}</p>{token && <Button className="mt-6" busy={go.isPending} onClick={() => go.mutate({ body: { token } })}>Confirm my email</Button>}</>;
}
export default function VerifyEmail() { return <Suspense><Body /></Suspense>; }
