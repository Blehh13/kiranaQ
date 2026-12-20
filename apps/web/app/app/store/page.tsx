"use client";
import { OrderBuilder } from "@/components/order-builder";
import { NeedLane } from "@/components/shell";
import { useSession } from "@/lib/client";
export default function Page() { const { lane } = useSession(); return <NeedLane><OrderBuilder key={lane?.id} /></NeedLane>; }
