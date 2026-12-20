import type { Script } from "./script";
import { customer } from "./scripts/customer";
import { rider } from "./scripts/rider";
import { shop } from "./scripts/shop";
export const SIDES: readonly Script[] = [shop, customer, rider];
