"use client";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Bike, ShoppingBasket, Store } from "lucide-react";
import { SELF_SERVE_ROLES } from "@kiranaq/shared";
import { Button, cx, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/client";
import { safeNext } from "@/lib/nav";

const Form = z.object({ role: z.enum(SELF_SERVE_ROLES), name: z.string().trim().min(2, "Enter your name"), email: z.email("Enter your email address"), password: z.string().min(10, "Use at least 10 characters"), language: z.enum(["en", "hi", "kn"]) });
const ROLES = [["shopkeeper", "I run a shop", Store], ["rider", "I deliver", Bike], ["customer", "I order", ShoppingBasket]] as const;
export function RegisterForm({ next, role }: { next?: string; role?: string }) {
  const f = useForm({ resolver: zodResolver(Form), defaultValues: { role: (SELF_SERVE_ROLES as readonly string[]).includes(role ?? "") ? (role as "shopkeeper") : "shopkeeper", name: "", email: "", password: "", language: "en" as const } }), e = f.formState.errors, picked = f.watch("role");
  const go = f.handleSubmit(async (v) => { try { await api("auth.register", { body: { ...v, client: "web" } }); location.href = next ? safeNext(next) : "/app/onboarding"; } catch (x) { f.setError("root", { message: (x as Error).message }); } });
  return (
    <>
      <h1 className="text-3xl">Create an account</h1><p className="mt-2 mb-7 text-muted">Have one already? <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-ink underline underline-offset-4">Sign in</Link></p>
      <form onSubmit={go} noValidate className="space-y-4">
        <fieldset><legend className="mb-1.5 text-sm font-medium">What will you do first?</legend><div className="grid grid-cols-3 gap-2">{ROLES.map(([id, label, Icon]) => <label key={id} className={cx("flex flex-col items-center gap-2 rounded-control border px-2 py-3 text-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink", picked === id ? "border-ink bg-accent text-on-accent" : "border-line-strong/60 hover:border-ink")}><input type="radio" value={id} className="sr-only" {...f.register("role")} /><Icon className="size-5" aria-hidden />{label}</label>)}</div><p className="mt-1.5 text-sm text-muted">You can add the others later from Settings.</p></fieldset>
        <Field label="Your name" error={e.name?.message}><Input autoComplete="name" aria-invalid={!!e.name} {...f.register("name")} /></Field>
        <Field label="Email" error={e.email?.message}><Input type="email" autoComplete="email" aria-invalid={!!e.email} {...f.register("email")} /></Field>
        <Field label="Password" error={e.password?.message} hint="At least 10 characters"><Input type="password" autoComplete="new-password" aria-invalid={!!e.password} {...f.register("password")} /></Field>
        <Field label="Language you speak at the counter" hint="Used for voice orders and spoken directions"><Select {...f.register("language")}><option value="en">English</option><option value="hi">हिन्दी (Hindi)</option><option value="kn">ಕನ್ನಡ (Kannada)</option></Select></Field>
        {e.root && <p role="alert" className="text-sm font-medium">{e.root.message}</p>}
        <Button type="submit" className="w-full" busy={f.formState.isSubmitting}>Create account</Button>
      </form>
    </>
  );
}
