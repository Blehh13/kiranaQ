import type { Metadata } from "next";
import { DemoView } from "./view";
export const metadata: Metadata = { title: "Walk through one order", description: "Follow one mixed basket from a spoken order to a signed proof and a settled ledger, in a private demo lane." };
export default function Page() { return <DemoView />; }
