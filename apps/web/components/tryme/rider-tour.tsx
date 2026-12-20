"use client";
import Proof from "@/app/app/proofs/[id]/page";
import Rider from "@/app/app/rider/page";
import recording from "./recording/rider.json";
import { rider } from "./scripts/rider";
import type { Recording } from "./recording";
import { Tour } from "./tour";
const params = Promise.resolve({ id: "recorded" }); // the recording answers for any id
const VIEWS = { rider: Rider, proof: () => <Proof params={params} /> };
export const RiderTour = () => <Tour script={rider} recording={recording as unknown as Recording} views={VIEWS} />;
