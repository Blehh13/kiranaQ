import type { z } from "zod";
import type { Role } from "@kiranaq/shared";

export interface Endpoint {
  method: "GET" | "POST" | "PATCH" | "DELETE"; path: string; summary: string;
  /** false: public. true: any signed-in person. Role[]: one of these roles. Lane and shop membership is checked again in the handler. */
  auth: boolean | readonly Role[];
  query?: z.ZodType; body?: z.ZodType; res: z.ZodType;
  /** Requests allowed per minute, per person (or per address when signed out). */
  rate?: number;
  /** Accepts an Idempotency-Key: a retried request returns the first result instead of acting twice. */
  idempotent?: boolean;
}
export const ep = <const E extends Endpoint>(e: E): E => e;

type Params<P extends string> = P extends `${string}:${infer N}/${infer Rest}` ? { [K in N | keyof Params<`/${Rest}`>]: string } : P extends `${string}:${infer N}` ? { [K in N]: string } : unknown;
type In<S> = S extends z.ZodType ? z.input<S> : never;
type Out<S> = S extends z.ZodType ? z.output<S> : never;
/** What a caller passes: path params, plus `query` and `body` when the endpoint has them. */
export type Args<E extends Endpoint> = Params<E["path"]> & (E extends { query: infer Q } ? { query?: In<Q> } : unknown) & (E extends { body: infer B } ? { body: In<B> } : unknown);
/** What a handler receives, after validation. */
export type HandlerArgs<E extends Endpoint> = { params: Params<E["path"]>; query: E extends { query: infer Q } ? Out<Q> : undefined; body: E extends { body: infer B } ? Out<B> : undefined };
export type Result<E extends Endpoint> = Out<E["res"]>;
/** What a handler returns. It is parsed by `res` before sending, so fields outside the schema never leave the server. */
export type HandlerResult<E extends Endpoint> = In<E["res"]>;
