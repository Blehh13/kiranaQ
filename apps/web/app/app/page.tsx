import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";

/** Everyone lands on the screen their role works from. */
export default async function AppHome() {
  const me = await currentUser();
  if (!me) redirect("/login");
  const roles = new Set([...me.user.roles, ...me.lanes.flatMap((l) => l.roles)]);
  if (roles.has("shopkeeper")) redirect(me.shops.length && me.lanes.length ? "/app/overview" : "/app/onboarding");
  if (roles.has("platform_admin")) redirect("/app/admin");
  if (!me.lanes.length) redirect("/app/onboarding");
  redirect(roles.has("rider") ? "/app/rider" : "/app/store");
}
