import { z } from "zod";

/** Stock protocol between the lane hub and each shop. A shop only ever answers for itself. */
export const HOLD_TTL_MS = 180_000;

export const StockLine = z.object({ productId: z.string(), qtyMilli: z.number().int().positive() });
export type StockLine = z.infer<typeof StockLine>;

export const QueryMsg = z.object({ type: z.literal("QUERY"), qid: z.string(), items: z.array(StockLine).min(1), neededBy: z.number() });
export const OfferMsg = z.object({
  type: z.literal("OFFER"), qid: z.string(), shopId: z.string(), holdId: z.string(), holdExpires: z.number(),
  items: z.array(z.object({ productId: z.string(), qtyAvailableUpToRequested: z.number().int().nonnegative(), pricePaise: z.number().int().nonnegative() })),
});
export const CommitMsg = z.object({ type: z.literal("COMMIT"), holdId: z.string(), orderId: z.string(), riderId: z.string(), items: z.array(StockLine), pickupEtaMin: z.number() });
export const ReleaseMsg = z.object({ type: z.literal("RELEASE"), holdId: z.string() });
export type OfferMsg = z.infer<typeof OfferMsg>;

/**
 * The privacy rule, in one place: an offer is capped at what was asked for. "I have 2" and "I have 200" look the
 * same to a hub that asked for 2, so total stock never leaves the shop.
 */
export const capOffer = (requestedMilli: number, availableMilli: number) => Math.max(0, Math.min(requestedMilli, availableMilli));
