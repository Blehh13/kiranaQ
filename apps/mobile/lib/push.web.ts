import type { Core } from "./core";
export const screenFor = (_: string | null | undefined): string | null => null; export const projectId = () => undefined; export const registerPush = async (_: Core): Promise<"on" | "denied" | "not_set_up"> => "not_set_up"; export const onPushTap = () => () => undefined;
