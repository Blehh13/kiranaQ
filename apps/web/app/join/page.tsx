"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, ButtonLink, Field, Load, Select } from "@/components/ui";
import { Logo } from "@/components/shell";
import { useAct, useApi } from "@/lib/client";
import { dayTime } from "@/lib/format";
const WHAT: Record<string, string> = { shopkeeper: "Your shop joins the lane. Neighbours see that you are open and what you offer when asked. They never see your full stock or sales.", rider: "You will get trips that collect from several shops and deliver nearby.", customer: "You can order from every shop in the lane in one basket." };
function Body() {
  const code = useSearchParams().get("code"), me = useApi("auth.me"), inv = useApi("lanes.previewInvite", code ? { query: { code } } : null), [shopId, setShop] = useState(""), join = useAct("lanes.join", { then: () => { location.href = "/app"; } }), role = useAct("users.addRole");
  if (!code) return <p>This invitation link is incomplete. Ask for it again.</p>;
  return <Load q={inv} rows={2}>{(i) => { const free = me.data?.shops.filter((s) => !s.laneId) ?? [], needShop = i.role === "shopkeeper", noRole = i.role !== "customer" && me.data && !me.data.user.roles.includes(i.role as "rider"); return (
    <><h1 className="text-3xl">Join {i.laneName}</h1><p className="mt-2 text-muted">{i.area}. {WHAT[i.role]}</p><p className="mt-2 mb-6 text-sm text-faint">This invitation works until {dayTime(i.expiresAt)}.</p>
      {noRole ? <Button busy={role.isPending} onClick={() => role.mutate({ body: { role: i.role as "rider" } })}>Add the {i.role} role to my account</Button>
        : needShop && !free.length ? <><p className="mb-4">Register your shop first, then open this link again.</p><ButtonLink href={`/app/onboarding?invite=${encodeURIComponent(code)}`}>Register my shop</ButtonLink></>
        : <div className="space-y-4">{needShop && free.length > 1 && <Field label="Which shop?"><Select value={shopId} onChange={(e) => setShop(e.target.value)}>{free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>}<Button busy={join.isPending} onClick={() => join.mutate({ body: { code, ...(needShop ? { shopId: shopId || free[0]!.id } : {}) } })}>Join the lane</Button></div>}</>); }}</Load>;
}
export default function Join() { return <div className="min-h-dvh"><header className="px-5 py-5 sm:px-8"><Logo /></header><main className="mx-auto max-w-md px-5 pt-[8vh]"><Suspense><Body /></Suspense></main></div>; }
