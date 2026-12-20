import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Providers } from "@/lib/client";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: { default: "KiranaQ: four kiranas, one phone, a 10-minute store", template: "%s · KiranaQ" },
  description: "Your neighbourhood already has everything your customers need. KiranaQ connects the shops, coordinates the riders and makes every basket possible.",
  applicationName: "KiranaQ",
  openGraph: { title: "KiranaQ", description: "Four kiranas. One phone. A 10-minute store.", type: "website", locale: "en_IN" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#FFFFFF" }, { media: "(prefers-color-scheme: dark)", color: "#090909" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}><body><Providers>{children}</Providers></body></html>;
}
