import type { Metadata } from "next";
import { CustomerTour } from "@/components/tryme/customer-tour";
export const metadata: Metadata = { title: "Guided tour for customers", description: "Order in your own words, follow one rider past three shops and check the delivery proof yourself. No sign-up, sample data." };
export default function Page() { return <CustomerTour />; }
