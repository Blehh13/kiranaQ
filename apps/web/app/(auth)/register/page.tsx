import type { Metadata } from "next";
import { RegisterForm } from "./form";
export const metadata: Metadata = { title: "Create an account" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { const q = await searchParams; return <RegisterForm next={q.next} role={q.role} />; }
