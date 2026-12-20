import type { Metadata } from "next";
import { LoginForm } from "./form";
export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { const q = await searchParams; return <LoginForm next={q.next} expired={!!q.expired} reset={!!q.reset} />; }
