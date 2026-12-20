import { Boxes, ClipboardCheck, House, Menu, ReceiptText } from "@/components/icons";
import { TabBar } from "@/components/tabs";
import { useApp } from "@/lib/app";
export default function ShopTabs() { const { data } = useApp(); return <TabBar tabs={[{ name: "index", title: "Home", icon: House }, { name: "orders", title: "Orders", icon: ReceiptText, badge: data?.orders.filter((o) => o.status === "needs_action").length }, { name: "pack", title: "Pack", icon: ClipboardCheck, badge: data?.pickLists.filter((p) => !p.packed && !p.collected).length }, { name: "stock", title: "Stock", icon: Boxes }, { name: "more", title: "More", icon: Menu }]} hidden={["take"]} />; }
