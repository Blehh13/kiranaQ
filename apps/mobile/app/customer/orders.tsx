import { OPEN_ORDER_STATUSES } from "@kiranaq/shared";
import { OrderRow } from "@/components/bits";
import { Empty, List, Screen, Section } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
import type { Order } from "@/lib/types";
export default function Orders() {
  const { data, laneId, online } = useApp(), mine = data?.orders ?? [], older = useApi("orders.list", { query: { laneId: laneId ?? undefined, mine: "true", limit: 50 } }, { enabled: online && !!laneId });
  const open = mine.filter((o) => OPEN_ORDER_STATUSES.includes(o.status)), past: Order[] = [...mine.filter((o) => !OPEN_ORDER_STATUSES.includes(o.status)), ...(older.data?.items ?? []).filter((o) => !mine.some((m) => m.id === o.id)).map((o) => ({ ...o, source: "cloud" as const }))];
  return <Screen title="My orders" tabs>{!open.length && !past.length && <Empty title="No orders yet">Say or search for what you need, and the lane will fill it.</Empty>}{open.length > 0 && <List>{open.map((o, i) => <OrderRow key={o.id} o={o} first={!i} customer />)}</List>}{past.length > 0 && <Section title="Earlier"><List>{past.map((o, i) => <OrderRow key={o.id} o={o} first={!i} customer />)}</List></Section>}</Screen>;
}
