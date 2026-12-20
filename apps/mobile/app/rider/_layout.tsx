import { Bike, History, Map, Settings } from "@/components/icons";
import { TabBar } from "@/components/tabs";
import { useApp } from "@/lib/app";
export default function RiderTabs() { const { data } = useApp(); return <TabBar tabs={[{ name: "index", title: "Trips", icon: Bike, badge: data?.trips.filter((t) => t.status === "assigned").length }, { name: "map", title: "Route", icon: Map }, { name: "history", title: "History", icon: History }, { name: "settings", title: "Settings", icon: Settings }]} />; }
