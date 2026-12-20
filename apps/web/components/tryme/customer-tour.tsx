"use client";
import Order from "@/app/app/orders/[id]/page";
import Proof from "@/app/app/proofs/[id]/page";
import Store from "@/app/app/store/page";
import { PublicProofView } from "@/app/verify/[id]/view";
import recording from "./recording/customer.json";
import { customer } from "./scripts/customer";
import type { Recording } from "./recording";
import { Tour } from "./tour";
const params = Promise.resolve({ id: "recorded" }); // the recording answers for any id
const VIEWS = { store: Store, order: () => <Order params={params} />, proof: () => <Proof params={params} />, verify: () => <PublicProofView id="recorded" /> };
export const CustomerTour = () => <Tour script={customer} recording={recording as unknown as Recording} views={VIEWS} />;
