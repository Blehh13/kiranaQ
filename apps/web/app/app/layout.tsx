import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell";
import { currentUser } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  if (!me) redirect("/login?expired=1");
  return <AppShell me={me}>{children}</AppShell>;
}
