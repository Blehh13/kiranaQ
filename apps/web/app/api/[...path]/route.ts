import { getApp, handle } from "@kiranaq/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const run = async (req: Request) => handle(await getApp(), req);
export { run as GET, run as POST, run as PATCH, run as DELETE };
