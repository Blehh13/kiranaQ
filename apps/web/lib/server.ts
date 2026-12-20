import "server-only";
import { cookies } from "next/headers";
import { getApp, meView, newCtx, SESSION_COOKIE, userFromToken } from "@kiranaq/core";

/** Who is signed in, read on the server so the first paint already has the right screen. */
export async function currentUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const ctx = newCtx(await getApp()), r = await userFromToken(ctx, token);
  return r ? meView(ctx, r.user.id) : null;
}
