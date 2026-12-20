import type { Metadata } from "next";
import { ShopTour } from "@/components/tryme/shop-tour";
export const metadata: Metadata = { title: "Guided tour for shopkeepers", description: "Bill by voice, pack for a neighbour's order and settle up with one payment per shop. No sign-up, sample data." };
export default function Page() { return <ShopTour />; }
