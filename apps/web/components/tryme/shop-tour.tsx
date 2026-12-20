"use client";
import Billing from "@/app/app/billing/page";
import Plan from "@/app/app/dispatch/[id]/page";
import Dispatch from "@/app/app/dispatch/page";
import Inventory from "@/app/app/inventory/page";
import Lane from "@/app/app/lane/page";
import Ledger from "@/app/app/ledger/page";
import Munshi from "@/app/app/munshi/page";
import Overview from "@/app/app/overview/page";
import Settlements from "@/app/app/settlements/page";
import Shop from "@/app/app/shop/page";
import recording from "./recording/shop.json";
import { shop } from "./scripts/shop";
import type { Recording } from "./recording";
import { Tour } from "./tour";
const params = Promise.resolve({ id: "recorded" }); // the recording answers for any id
const VIEWS = { overview: Overview, inventory: Inventory, billing: Billing, shop: Shop, dispatch: Dispatch, plan: () => <Plan params={params} />, munshi: Munshi, ledger: Ledger, settlements: Settlements, lane: Lane };
export const ShopTour = () => <Tour script={shop} recording={recording as unknown as Recording} views={VIEWS} />;
