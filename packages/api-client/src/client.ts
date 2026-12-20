import { AppError, newId, type ErrorCode } from "@kiranaq/shared";
import { contract, type Contract, type Name } from "./contract";
import type { Args, Endpoint, Result } from "./endpoint";

export interface ClientOptions { baseUrl?: string; fetch?: typeof fetch; token?: () => string | null | undefined | Promise<string | null | undefined>; timeoutMs?: number }
type Rest<A> = object extends A ? [args?: A] : [args: A];
/** `key` sets the Idempotency-Key, so a queued retry is recognised as the same request. */
export type CallArgs<N extends Name> = Rest<Args<Contract[N]> & { key?: string }>;

/** Raised when no response arrived at all, so callers can queue the action instead of showing a failure. */
export class OfflineError extends Error { constructor() { super("You are offline"); this.name = "OfflineError"; } }

export function createClient(o: ClientOptions = {}) {
  return async function call<N extends Name>(name: N, ...rest: CallArgs<N>): Promise<Result<Contract[N]>> {
    const e: Endpoint = contract[name], a = (rest[0] ?? {}) as Record<string, unknown>;
    let path = e.path.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(String(a[k])));
    const q = Object.entries((a.query ?? {}) as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== "");
    if (q.length) path += `?${new URLSearchParams(q.map(([k, v]) => [k, String(v)]))}`;
    const token = await o.token?.();
    let res: Response;
    try {
      res = await (o.fetch ?? fetch)(`${o.baseUrl ?? ""}/api${path}`, {
        method: e.method, credentials: "same-origin", signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
        headers: { ...(e.body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(e.idempotent ? { "idempotency-key": (a.key as string) ?? newId() } : {}) },
        ...(e.body ? { body: JSON.stringify(a.body ?? {}) } : {}),
      });
    } catch { throw new OfflineError(); }
    const data = (await res.json().catch(() => null)) as { error?: { code: ErrorCode; message: string; details?: unknown } } | null;
    if (!res.ok) throw new AppError(data?.error?.code ?? "internal", data?.error?.message ?? `Request failed (${res.status})`, data?.error?.details);
    return data as Result<Contract[N]>;
  };
}
export type Client = ReturnType<typeof createClient>;
