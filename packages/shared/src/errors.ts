export type ErrorCode =
  | "bad_request" | "unauthenticated" | "forbidden" | "not_found" | "conflict" | "validation"
  | "rate_limited" | "insufficient_stock" | "plan_required" | "not_configured" | "upstream" | "internal";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400, unauthenticated: 401, plan_required: 402, forbidden: 403, not_found: 404, conflict: 409,
  insufficient_stock: 409, validation: 422, rate_limited: 429, internal: 500, upstream: 502, not_configured: 503,
};

/** An error that is safe to show to the person who caused it. */
export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code];
  }
}
