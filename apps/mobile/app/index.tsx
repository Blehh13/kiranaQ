import { Redirect } from "expo-router";
import { useApp } from "@/lib/app";
/** Where each person starts. Someone without a shop, a rider profile or a lane finishes that first. */
export default function Index() {
  const { phase, me, mode, laneId } = useApp(); if (phase === "boot") return null; if (phase === "out" || !me) return <Redirect href="/welcome" />;
  if ((mode === "shop" && !me.shops.length) || (mode === "rider" && !me.riderId)) return <Redirect href="/setup" />;
  if (!laneId) return <Redirect href="/join" />; return <Redirect href={mode === "shop" ? "/shop" : mode === "rider" ? "/rider" : "/customer"} />;
}
