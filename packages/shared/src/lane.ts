import { z } from "zod";
import { canonicalJson, verifyEs256 } from "./crypto";
import { Unit } from "./enums";
import { ProofBundle } from "./proof";

const Id = z.uuid(), Qty = z.number().int().positive(), Paise = z.number().int().nonnegative(), At = z.number().int(), Lat = z.number().min(-90).max(90), Lng = z.number().min(-180).max(180);

/** Who belongs to the lane and which key speaks for them. Fetched while online; every phone must hold the same version. */
export const Member = z.object({ deviceId: Id, publicKey: z.string(), kind: z.enum(["shop", "rider", "customer"]), id: Id, name: z.string(), lat: Lat.nullable(), lng: Lng.nullable() });
export const LaneSettings = z.object({ promiseMin: z.number(), riderSpeedMPerMin: z.number(), maxOrdersPerTrip: z.number().int() });
export const Roster = z.object({ laneId: Id, version: z.string(), hubShopId: Id.nullable(), demo: z.boolean(), settings: LaneSettings, members: z.array(Member) });
export type Member = z.infer<typeof Member>;
export type Roster = z.infer<typeof Roster>;

const signed = <T extends z.ZodType>(body: T) => z.object({ by: Id, sig: z.string(), body });
export interface Signed<T> { by: string; sig: string; body: T }
const PREFIX = "kiranaq-lane-v1:";
export const messageOf = (laneId: string, by: string, body: unknown) => `${PREFIX}${canonicalJson({ laneId, by, body })}`;
export const checkSigned = (laneId: string, m: Signed<unknown>, publicKey: string) => verifyEs256(messageOf(laneId, m.by, m.body), m.sig, publicKey);

/** A shop's answer to a query, capped at what was asked. Signed, because a plan must carry the consent of each shop it takes goods from. */
export const Offer = z.object({ qid: Id, shopId: Id, expires: At, items: z.array(z.object({ productId: Id, qtyMilli: Qty, pricePaise: Paise })) });
export type Offer = z.infer<typeof Offer>;

export const LaneItem = z.object({ productId: Id, name: z.string(), unit: Unit, qtyMilli: Qty, pricePaise: Paise });
/** The order as the other shops' phones see it: no name, no address, and a position rounded to about 100 metres. */
export const LaneOrderIn = z.object({ id: Id, code: z.string(), originShopId: Id, lat: Lat, lng: Lng, items: z.array(LaneItem).min(1).max(40), placedAt: At, promiseMin: z.number(), priority: z.number().min(1).max(3) });
export type LaneOrderIn = z.infer<typeof LaneOrderIn>;
export const Use = z.object({ orderId: Id, shopId: Id, productId: Id, qtyMilli: Qty, pricePaise: Paise });
export const Stop = z.object({ id: Id, kind: z.enum(["pickup", "drop"]), shopId: Id.nullable(), orderId: Id.nullable(), etaMin: z.number() });
export const TripIn = z.object({ id: Id, riderId: Id, orderIds: z.array(Id).min(1), stops: z.array(Stop), uses: z.array(Use), costMin: z.number(), endMin: z.number() });

/** One line of the shared log. `id` makes a repeat harmless. */
export const Entry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("noop"), id: Id, at: At }),
  z.object({ type: z.literal("order.placed"), id: Id, at: At, order: LaneOrderIn }),
  z.object({ type: z.literal("order.cancelled"), id: Id, at: At, orderId: Id }),
  z.object({ type: z.literal("plan"), id: Id, at: At, qid: Id, replaces: z.array(Id), trips: z.array(TripIn).min(1), offers: z.array(signed(Offer)), solver: z.object({ variables: z.number(), ms: z.number(), proven: z.boolean() }) }),
  z.object({ type: z.literal("trip.packed"), id: Id, at: At, tripId: Id }),
  z.object({ type: z.literal("trip.failed"), id: Id, at: At, tripId: Id, reason: z.string().max(200) }),
  z.object({ type: z.literal("trip.started"), id: Id, at: At, tripId: Id }),
  z.object({ type: z.literal("trip.picked"), id: Id, at: At, tripId: Id, shopId: Id }),
  z.object({ type: z.literal("order.delivered"), id: Id, at: At, tripId: Id, orderId: Id, proofSha256: z.string() }),
]);
export type Entry = z.infer<typeof Entry>;
export const SignedEntry = signed(Entry);
export type SignedEntry = Signed<Entry>;

/** Private to the shop that took the order and the rider who carries it. Never in the log. */
export const Door = z.object({ orderId: Id, name: z.string().max(120), address: z.string().max(300), lat: Lat, lng: Lng, note: z.string().max(300).nullable(), /** Set when the customer ordered from their own phone, so the order reaches their account later. */ customerId: Id.nullable().default(null) });
export type Door = z.infer<typeof Door>;
export const SignedProof = z.object({ orderId: Id, bundle: ProofBundle, signature: z.string(), deviceId: Id });
export type SignedProof = z.infer<typeof SignedProof>;

const Vote = { pre: z.boolean(), term: z.number() }, LogItem = z.object({ term: z.number(), data: SignedEntry });
const RaftMsg = z.discriminatedUnion("k", [
  z.object({ k: z.literal("vote"), ...Vote, lastIndex: z.number(), lastTerm: z.number() }), z.object({ k: z.literal("voted"), ...Vote, ok: z.boolean() }),
  z.object({ k: z.literal("append"), term: z.number(), prevIndex: z.number(), prevTerm: z.number(), items: z.array(LogItem), commit: z.number(), at: z.number() }),
  z.object({ k: z.literal("appended"), term: z.number(), ok: z.boolean(), match: z.number(), at: z.number() }),
]);
/** One phone's contribution after an offline spell: its copy of the log, and the private parts only it holds. */
export const LaneUpload = z.object({ logId: z.string().min(4).max(40), entries: z.array(z.object({ index: z.number().int().positive(), term: z.number().int().positive(), entry: SignedEntry })).max(400), doors: z.array(Door).max(300), proofs: z.array(SignedProof).max(300) });
/** What travels between two phones, inside a signed envelope. */
export const Wire = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), nonce: z.string(), version: z.string() }),
  z.object({ type: z.literal("raft"), m: RaftMsg }),
  z.object({ type: z.literal("submit"), entries: z.array(SignedEntry) }),
  z.object({ type: z.literal("refused"), entryId: Id, reason: z.string() }),
  z.object({ type: z.literal("query"), qid: Id, items: z.array(z.object({ productId: Id, qtyMilli: Qty })), replaces: z.array(Id) }),
  z.object({ type: z.literal("offer"), offer: signed(Offer) }),
  z.object({ type: z.literal("release"), qid: Id }),
  z.object({ type: z.literal("beat"), short: z.array(Id) }),
  z.object({ type: z.literal("trips"), items: z.array(z.object({ orders: z.array(LaneOrderIn), trip: TripIn, planId: Id, at: At, status: z.enum(["assigned", "started"]), packed: z.array(Id), picked: z.array(Id), delivered: z.array(Id) })), done: z.array(Id) }),
  z.object({ type: z.literal("here"), available: z.boolean(), lat: Lat.nullable(), lng: Lng.nullable() }),
  z.object({ type: z.literal("door"), door: Door }),
  z.object({ type: z.literal("got"), what: z.enum(["door", "request"]), id: Id }),
  z.object({ type: z.literal("request"), order: LaneOrderIn, door: Door }),
  z.object({ type: z.literal("status"), orderId: Id, code: z.string(), status: z.string(), rider: z.string().nullable(), at: At }),
]);
export type Wire = z.infer<typeof Wire>;
/** `n` only rises, so an old message cannot be played back. */
export const Envelope = signed(z.object({ to: Id, n: z.number(), msg: Wire }));
