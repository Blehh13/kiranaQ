import { afterAll, beforeAll, expect, it } from "vitest";
import { schema as s, eq } from "@kiranaq/database";
import { boot, caller } from "./harness";
import { deleteDemoLane, newCtx } from "../src/index";

let t: Awaited<ReturnType<typeof boot>>;
beforeAll(async () => { t = await boot(); });
afterAll(() => t.app.close());

it("walks Priya's order from voice message to settled ledger", async () => {
  const call = caller(t.app); let d = await call("demo.start");
  expect(d.steps).toHaveLength(14);
  for (let i = 0; i < 14; i++) d = await call("demo.step", { id: d.sandboxId });
  const at = (id: string) => d.steps.find((x) => x.id === id)!.detail as any;
  console.log(d.steps.map((x) => `${x.id} ${x.ms!.toFixed(0)}ms`).join(", "));
  console.log(JSON.stringify({ plan: at("plan").assignments, saved: at("plan").tripsSaved, net: at("net"), entries: at("pickup").entries.map((e: any) => [e.from, e.to, e.sku, e.amountPaise]) }, null, 1));
  expect(at("speak").lines.map((l: any) => [l.product, l.qtyMilli])).toEqual([["Amul Taaza", 2000], ["Maggi 4-pack", 1000], ["Tomato", 500]]);
  expect(at("confirm")).toMatchObject({ totalPaise: 2 * 2800 + 5600 + 2000, needsPooling: true });
  expect(at("rush").orders.every((o: any) => o.status === "held")).toBe(true);
  expect(at("deliver").proofs).toHaveLength(3);
  expect(at("verify")).toMatchObject({ status: "verified", tampered: { status: "invalid" } });
  expect(at("sign").chain.ok).toBe(true);
  expect(at("settle").chain).toMatchObject({ ok: true });
  expect(at("settle").settled.every((x: any) => x.status === "settled")).toBe(true);
  const asPriya = await call("demo.persona", { id: d.sandboxId, body: { key: "priya", client: "mobile" } });
  const orders = await caller(t.app, asPriya.token!)("orders.list", { query: { laneId: d.laneId } });
  expect(orders.items).toHaveLength(1); expect(orders.items[0]!.status).toBe("delivered");
});
it("marks everything in a demo lane as simulated, and removes a demo completely", async () => {
  const call = caller(t.app), d = await call("demo.start");
  for (let i = 0; i < 10; i++) await call("demo.step", { id: d.sandboxId });
  const proofs = await t.app.db.select().from(s.deliveryProofs).where(eq(s.deliveryProofs.laneId, d.laneId));
  expect(proofs.length).toBe(3); expect(proofs.every((p) => p.bundle.simulated)).toBe(true);
  expect((await t.app.db.select().from(s.proofSignatures)).every((x) => x.keyBacking === "simulated")).toBe(true);
  await deleteDemoLane(newCtx(t.app), d.laneId);
  expect(await t.app.db.select().from(s.lanes).where(eq(s.lanes.id, d.laneId))).toHaveLength(0);
  await expect(call("demo.state", { id: d.sandboxId })).rejects.toThrow("ended");
});
