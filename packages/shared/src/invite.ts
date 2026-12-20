import { z } from "zod";
import { b64url, constantTimeEqual, fromB64url, hmacHex } from "./crypto";

const Invite = z.object({ v: z.literal(1), k: z.enum(["lane", "shop"]), id: z.string(), exp: z.number() });
export type Invite = z.infer<typeof Invite>;
const PREFIX = "KQ1.";

/** QR payload: an id, a kind and an expiry, authenticated with the server key. It holds no credentials or personal data. */
export function signInvite(i: Omit<Invite, "v">, secret: string): string {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ v: 1, ...i })));
  return `${PREFIX}${body}.${hmacHex(`invite:${secret}`, body).slice(0, 32)}`;
}
export function readInvite(code: string, secret: string, now = Date.now()): Invite | null {
  const m = code.trim().match(/KQ1\.([\w-]+)\.([0-9a-f]{32})/);
  if (!m || !constantTimeEqual(hmacHex(`invite:${secret}`, m[1]!).slice(0, 32), m[2]!)) return null;
  try {
    const inv = Invite.parse(JSON.parse(new TextDecoder().decode(fromB64url(m[1]!))));
    return inv.exp > now ? inv : null;
  } catch { return null; }
}
