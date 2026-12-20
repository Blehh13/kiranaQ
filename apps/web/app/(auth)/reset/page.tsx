"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, ButtonLink, Field, Input } from "@/components/ui";
import { useAct } from "@/lib/client";
function Form() {
  const token = useSearchParams().get("token"), router = useRouter(), [password, set] = useState(""), save = useAct("auth.reset", { quiet: true, then: () => router.replace("/login?reset=1") });
  if (!token) return <><h1 className="text-3xl">This link is incomplete</h1><p className="mt-2 text-muted">Open the link from your email again, or ask for a new one.</p><ButtonLink href="/forgot" className="mt-6">Ask for a new link</ButtonLink></>;
  return <><h1 className="text-3xl">Set a new password</h1><p className="mt-2 mb-7 text-muted">Every device that is signed in will be signed out.</p><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ body: { token, password } }); }}><Field label="New password" hint="At least 10 characters" error={save.error?.message}><Input type="password" required minLength={10} autoComplete="new-password" autoFocus value={password} onChange={(e) => set(e.target.value)} /></Field><Button type="submit" className="w-full" busy={save.isPending}>Save password</Button></form></>;
}
export default function Reset() { return <Suspense><Form /></Suspense>; }
