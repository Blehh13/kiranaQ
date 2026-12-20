import type { Contract, Result, View } from "@kiranaq/api-client";
export type Snapshot = Result<Contract["sync.pull"]>;
/** Where a record lives. "lane" means the shops' phones hold it between themselves and the server has not seen it yet. */
export type Source = "cloud" | "lane";
export type Trip = View<"AssignmentView"> & { source: Source }; export type Stop = Trip["stops"][number]; export type Pick = View<"PickList"> & { source: Source }; export type Order = View<"OrderSummary"> & { source: Source };
export type Item = View<"InventoryItem">; export type Product = View<"ProductView">; export type Lane = View<"LaneView">; export type Me = View<"MeView">; export type Entry = View<"LedgerEntryView">; export type Settlement = View<"SettlementView">;
export type Intent = View<"PaymentIntentView">; export type OrderFull = View<"OrderView">; export type Parsed = View<"ParsedOrderView">; export type Msg = View<"MessageView">; export type Proof = View<"ProofView">;
export type StoreItem = Snapshot["catalogue"][number];
/** What the screens read: the server's copy, with this phone's unsent work and the lane's own work laid over it. */
export interface Data extends Omit<Snapshot, "trips" | "pickLists" | "orders"> { trips: Trip[]; pickLists: Pick[]; orders: Order[]; laneDues: { shopId: string; shop: string; paise: number }[] }
export type Mode = "shop" | "rider" | "customer";
