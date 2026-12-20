"use client";
import { useState } from "react";
import { Button, ButtonLink, Field, Input } from "@/components/ui";
import { useAct } from "@/lib/client";
export default function Forgot() {
  const [email, setEmail] = useState(""), [done, setDone] = useState<{ devLink: string | null } | null>(null), send = useAct("auth.forgot", { then: setDone });
  if (done) return <><h1 className="text-3xl">Check your email</h1><p className="mt-2 text-muted">If {email} has an account, a link to set a new password is on its way. It works once, for one hour.</p>{done.devLink && <p className="mt-4 rounded-control bg-sunken p-3 text-sm">Email is not set up on this server. <a href={done.devLink} className="font-medium underline">Open the reset link</a></p>}<ButtonLink href="/login" variant="outline" className="mt-6">Back to sign in</ButtonLink></>;
  return <><h1 className="text-3xl">Reset your password</h1><p className="mt-2 mb-7 text-muted">We will email you a link to set a new one.</p><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate({ body: { email } }); }}><Field label="Email"><Input type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field><Button type="submit" className="w-full" busy={send.isPending}>Email me a link</Button></form></>;
}
