import type { z } from "zod";
import * as views from "./views";
export * from "./endpoint";
export * from "./contract";
export * from "./client";
export { views };
type Schemas = { [N in keyof typeof views as (typeof views)[N] extends z.ZodType ? N : never]: (typeof views)[N] };
/** `View<"OrderView">` is the type that schema produces. */
export type View<K extends keyof Schemas> = z.output<Extract<Schemas[K], z.ZodType>>;
