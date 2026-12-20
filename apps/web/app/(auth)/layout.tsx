import { Logo, ThemeToggle } from "@/components/shell";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh flex-col"><header className="flex items-center justify-between px-5 py-3 sm:px-8"><Logo /><ThemeToggle /></header><main className="mx-auto w-full max-w-sm flex-1 px-5 pt-[8vh] pb-16">{children}</main></div>;
}
