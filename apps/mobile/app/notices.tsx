import { router } from "expo-router";
import { useEffect } from "react";
import { Empty, List, Load, Row, Screen, T } from "@/components/ui";
import { useApi, useApp, useDo } from "@/lib/app";
import { ago } from "@/lib/format";
import { screenFor } from "@/lib/push";
export default function Notices() {
  const { core } = useApp(), q = useApi("notifications.list"), read = useDo(() => core.call("notifications.read")), unread = q.data?.unread ?? 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change
  useEffect(() => { if (unread) read.mutate(); }, [unread]); // opening the list is reading it
  return <Screen title="Notices" back><Load q={q}>{(d) => (d.items.length ? <List>{d.items.map((n, i) => { const to = screenFor(n.href); return <Row key={n.id} first={!i} title={<T weight={n.readAt ? "regular" : "semi"}>{n.title}</T>} sub={`${n.body} ${ago(n.createdAt)}`} onPress={to ? () => router.push(to as never) : undefined} />; })}</List> : <Empty title="Nothing yet">Orders, trips and settlements that need you will be listed here.</Empty>)}</Load></Screen>;
}
