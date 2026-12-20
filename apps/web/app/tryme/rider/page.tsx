import type { Metadata } from "next";
import { RiderTour } from "@/components/tryme/rider-tour";
export const metadata: Metadata = { title: "Guided tour for riders", description: "Ride one loop with two orders, from four shops to two doors, and sign the delivery. No sign-up, sample data." };
export default function Page() { return <RiderTour />; }
