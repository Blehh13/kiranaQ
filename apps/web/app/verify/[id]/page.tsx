import type { Metadata } from "next";
import { PublicProofView } from "./view";
export const metadata: Metadata = { title: "Check a delivery proof", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <PublicProofView id={(await params).id} />; }
