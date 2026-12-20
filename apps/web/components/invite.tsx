"use client";
import { useState } from "react";
import { UserPlus } from "lucide-react";
import { useAct } from "@/lib/client";
import { dayTime } from "@/lib/format";
import { CopyButton, Qr } from "./qr";
import { Button, Dialog, Segmented } from "./ui";
/** A signed, expiring invitation as a QR code and a link. */
export function InviteButton({ laneId, role: first, label }: { laneId: string; role: "shopkeeper" | "rider" | "customer"; label: string }) {
  const [open, setOpen] = useState(false), [role, setRole] = useState(first), make = useAct("lanes.invite"), v = make.data;
  return <><Button icon={UserPlus} onClick={() => { make.reset(); setOpen(true); }}>{label}</Button><Dialog open={open} onOpenChange={setOpen} title={label} sub="They scan the code or open the link. It stops working after two days.">{v ? <div className="flex flex-col items-center gap-4 text-center"><Qr value={v.url} size={232} label={`Invitation for a ${v.role}`} /><p className="text-sm text-muted">Works until {dayTime(v.expiresAt)}, {v.maxUses === 1 ? "once" : `up to ${v.maxUses} times`}</p><CopyButton text={v.url} label="Copy the link" /></div> : <div className="space-y-5"><Segmented label="Who is it for?" value={role} onChange={setRole} options={[{ id: "shopkeeper", label: "A shop" }, { id: "rider", label: "A rider" }, { id: "customer", label: "Customers" }]} /><Button className="w-full" busy={make.isPending} onClick={() => make.mutate({ id: laneId, body: { role, maxUses: role === "customer" ? 50 : 1 } })}>Create the invitation</Button></div>}</Dialog></>;
}
