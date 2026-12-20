import { ReceiptText, Search, Settings, Store } from "@/components/icons";
import { TabBar } from "@/components/tabs";
import { useApp } from "@/lib/app";
import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
export default function CustomerTabs() { const { data } = useApp(); return <TabBar tabs={[{ name: "index", title: "Home", icon: Store }, { name: "search", title: "Search", icon: Search }, { name: "orders", title: "Orders", icon: ReceiptText, badge: data?.orders.filter((o) => OPEN_ORDER_STATUSES.includes(o.status)).length }, { name: "settings", title: "Settings", icon: Settings }]} />; }
