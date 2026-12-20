import { z } from "zod";
import type { KeyBacking } from "./enums";
import { canonicalJson, sha256Hex, verifyEs256 } from "./crypto";
import { haversineM, type LatLng } from "./geo";

const Sha = z.string().regex(/^[0-9a-f]{64}$/);

/** ASLI: what a rider's device signs at the doorstep. Photo and gyroscope data stay on the device; only hashes travel. */
export const ProofBundle = z.object({
  v: z.literal(1),
  order_id: z.uuid(),
  rider_id: z.uuid(),
  timestamp: z.iso.datetime(),
  gps: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().nonnegative() }).nullable(),
  photo_sha256: Sha.nullable(),
  gyro_trace_sha256: Sha.nullable(),
  app_build: z.string().max(60),
  /** Set by demo mode. It is inside the signed bundle, so it cannot be stripped from a simulated proof. */
  simulated: z.boolean(),
});
export type ProofBundle = z.infer<typeof ProofBundle>;

export const proofMessage = (b: ProofBundle) => canonicalJson(b);
export const proofHash = (b: ProofBundle) => sha256Hex(proofMessage(b));

export interface ProofCheck { id: "hash" | "signature" | "time" | "distance" | "photo" | "motion"; ok: boolean | null; detail: string }
export interface ProofVerdict { status: "verified" | "flagged" | "invalid"; checks: ProofCheck[]; distanceM: number | null }

/**
 * Verifies a proof. `invalid` means tampered or wrongly signed. `flagged` means the signature holds but something
 * needs a human look. A verified proof shows that this key signed this data; it is strong evidence, not certainty.
 */
export function verifyProof(input: {
  bundle: ProofBundle; signature: string; publicKey: string; storedHash: string; keyBacking: KeyBacking;
  receivedAt?: Date; dropAt?: LatLng | null; maxDistanceM?: number; maxSkewMs?: number;
}): ProofVerdict {
  const { bundle } = input;
  const checks: ProofCheck[] = [];
  const hashOk = proofHash(bundle) === input.storedHash;
  checks.push({ id: "hash", ok: hashOk, detail: hashOk ? "The record matches its fingerprint" : "The record was changed after it was signed" });
  const sigOk = verifyEs256(proofMessage(bundle), input.signature, input.publicKey);
  checks.push({ id: "signature", ok: sigOk, detail: sigOk ? "Signed by the rider's registered device key" : "The signature does not match the rider's device key" });

  if (input.receivedAt) {
    const skew = new Date(bundle.timestamp).getTime() - input.receivedAt.getTime();
    // Proofs captured offline legitimately arrive late; a timestamp from the future does not.
    const ok = skew <= (input.maxSkewMs ?? 120_000);
    checks.push({ id: "time", ok, detail: ok ? "Captured before it was received" : "The capture time is later than the time it was received" });
  }
  let distanceM: number | null = null;
  if (bundle.gps && input.dropAt) {
    distanceM = haversineM({ lat: bundle.gps.latitude, lng: bundle.gps.longitude }, input.dropAt);
    const allowed = (input.maxDistanceM ?? 75) + Math.min(bundle.gps.accuracy, 100);
    const ok = distanceM <= allowed;
    checks.push({ id: "distance", ok, detail: `${Math.round(distanceM)} m from the delivery point, accuracy ±${Math.round(bundle.gps.accuracy)} m` });
  } else {
    checks.push({ id: "distance", ok: null, detail: "No location was captured" });
  }
  checks.push({ id: "photo", ok: bundle.photo_sha256 ? true : null, detail: bundle.photo_sha256 ? "A photo fingerprint is included" : "No photo was captured" });
  checks.push({ id: "motion", ok: bundle.gyro_trace_sha256 ? true : null, detail: bundle.gyro_trace_sha256 ? "A motion-trace fingerprint is included" : "No motion trace was captured" });

  const status = !hashOk || !sigOk ? "invalid" : checks.some((c) => c.ok === false) || !bundle.gps ? "flagged" : "verified";
  return { status, checks, distanceM };
}
