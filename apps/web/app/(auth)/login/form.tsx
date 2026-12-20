"use client";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button, Field, Input, Note } from "@/components/ui";
import { api } from "@/lib/client";
import { safeNext } from "@/lib/nav";

const Form = z.object({ email: z.email("Enter your email address"), password: z.string().min(1, "Enter your password") });
export function LoginForm({ next, expired, reset }: { next?: string; expired?: boolean; reset?: boolean }) {
  const f = useForm({ resolver: zodResolver(Form), defaultValues: { email: "", password: "" } }), e = f.formState.errors;
  const go = f.handleSubmit(async (v) => { try { await api("auth.login", { body: { ...v, client: "web" } }); location.href = safeNext(next); } catch (x) { f.setError("root", { message: (x as Error).message }); } });
  return (
    <>
      <h1 className="text-3xl">Sign in</h1><p className="mt-2 mb-7 text-muted">New here? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-ink underline underline-offset-4">Create an account</Link></p>
      {expired && <Note className="mb-5">Your session ended. Sign in to carry on.</Note>}{reset && <Note className="mb-5">Your password is changed, and every device was signed out.</Note>}
      <form onSubmit={go} noValidate className="space-y-4">
        <Field label="Email" error={e.email?.message}><Input type="email" autoComplete="email" autoFocus aria-invalid={!!e.email} {...f.register("email")} /></Field>
        <Field label="Password" error={e.password?.message}><Input type="password" autoComplete="current-password" aria-invalid={!!e.password} {...f.register("password")} /></Field>
        {e.root && <p role="alert" className="text-sm font-medium">{e.root.message}</p>}
        <Button type="submit" className="w-full" busy={f.formState.isSubmitting}>Sign in</Button>
      </form>
      <p className="mt-5 flex justify-between text-sm"><Link href="/forgot" className="text-muted underline-offset-4 hover:underline">Forgot your password?</Link><Link href="/demo" className="text-muted underline-offset-4 hover:underline">Try the demo lane</Link></p>
    </>
  );
}
