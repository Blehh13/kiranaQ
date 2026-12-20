/**
 * Measures page loads, API latency, sync and order reading on the production build, and writes measurements.json.
 * Run `pnpm build` first. With DATABASE_URL set it uses that database (never a live one); otherwise a throwaway embedded one.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { newId, toMilli } from "@kiranaq/shared";

const port = 3111, base = `http://localhost:${port}`, RUNS = 40, PAGE_RUNS = 7, start = [join("node_modules", "next", "dist", "bin", "next"), join("..", "..", "node_modules", "next", "dist", "bin", "next")];
const bin = start.find((p) => spawnSync(process.execPath, [p, "--version"]).status === 0)!;
const server = spawn(process.execPath, [bin, "start", "--port", String(port)], { env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), "kiranaq-measure-")), AUTH_SECRET: "measure-only-measure-only-measure-only", NEXT_PUBLIC_APP_URL: base, DEMO_MODE: "on" }, stdio: "ignore" });
const at = (xs: number[], p: number) => Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]! * 10) / 10;
try {
  for (let i = 0; ; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* still starting */ } if (i > 120) throw new Error("the server did not start"); await new Promise((r) => setTimeout(r, 500)); }
  const call = async (method: string, path: string, token?: string, body?: unknown) => { const r = await fetch(`${base}/api${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j)}`); return j; };
  let demo = await call("POST", "/demo"); while (demo.step < demo.steps.length) demo = await call("POST", `/demo/${demo.sandboxId}/step`);
  const as = async (key: string) => (await call("POST", `/demo/${demo.sandboxId}/persona`, undefined, { key, client: "mobile" })).token as string;
  const shopkeeper = await as("sharma"), customer = await as("priya"), me = await call("GET", "/auth/me", shopkeeper), lane = demo.laneId as string, shop = me.shops[0].id as string;
  const order = (await call("GET", `/orders?laneId=${lane}`, shopkeeper)).items[0].id as string, item = (await call("GET", `/inventory/${shop}`, shopkeeper))[0].id as string;
  const api: Record<string, { p50: number; p95: number }> = {};
  const time = async (name: string, f: () => Promise<unknown>, n = RUNS) => { await f(); const xs: number[] = []; for (let i = 0; i < n; i++) { const t = performance.now(); await f(); xs.push(performance.now() - t); } api[name] = { p50: at(xs, 0.5), p95: at(xs, 0.95) }; };
  await time("who am I", () => call("GET", "/auth/me", shopkeeper)); await time("shop home", () => call("GET", `/shops/${shop}/home`, shopkeeper)); await time("inventory", () => call("GET", `/inventory/${shop}`, shopkeeper));
  await time("storefront", () => call("GET", `/products/store?laneId=${lane}`, customer)); await time("orders list", () => call("GET", `/orders?laneId=${lane}`, shopkeeper)); await time("one order", () => call("GET", `/orders/${order}`, shopkeeper)); await time("analytics", () => call("GET", `/analytics/overview?laneId=${lane}`, shopkeeper));
  await time("read an order, including the request", () => call("POST", "/orders/parse", customer, { laneId: lane, text: "2 Maggi, 1 Amul doodh, aadha kilo tamatar", channel: "text" }), 30);
  await time("phone sync: fetch everything", () => call("GET", `/sync/pull?laneId=${lane}`, shopkeeper));
  await time("phone sync: send 10 stock changes", () => call("POST", "/sync/push", shopkeeper, { deviceId: "measure", events: Array.from({ length: 10 }, () => ({ eventId: newId(), occurredAt: new Date().toISOString(), command: { type: "inventory.adjust", payload: { itemId: item, deltaMilli: toMilli(1), reason: "restock" } } })) }), 20);
  const db: number[] = []; for (let i = 0; i < RUNS; i++) db.push((await call("GET", "/health")).dbMs);

  const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" }), pages: Record<string, object> = {};
  const cookie = { name: "kq_session", value: shopkeeper, url: base };
  for (const [name, path, inside] of [["sign in", "/login", false], ["demo", "/demo", false], ["shop home", "/app/overview", true], ["inventory", "/app/inventory", true], ["dispatch", "/app/dispatch", true]] as const) {
    const rows: { fcp: number; lcp: number; load: number; kb: number }[] = [];
    for (let i = 0; i < PAGE_RUNS; i++) {
      const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); if (inside) await c.addCookies([cookie]);
      const p = await c.newPage(), cdp = await c.newCDPSession(p); let bytes = 0; await cdp.send("Network.enable"); cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
      // Chrome's own "Fast 4G" figures, with a processor four times slower, to stand for a modest phone.
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 165, downloadThroughput: (9 * 1024 * 1024) / 8 * 0.9, uploadThroughput: (1.5 * 1024 * 1024) / 8 * 0.9 }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await p.goto(base + path, { waitUntil: "load" }); await p.waitForTimeout(2500);
      const m = await p.evaluate(() => new Promise<{ fcp: number; lcp: number; load: number }>((ok) => { const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming, fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0; let lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); setTimeout(() => ok({ fcp, lcp, load: n.loadEventEnd }), 200); }));
      rows.push({ ...m, kb: bytes / 1024 }); await c.close();
    }
    const mid = (k: "fcp" | "lcp" | "load" | "kb") => Math.round(at(rows.map((r) => r[k]), 0.5)); pages[name] = { firstPaintMs: mid("fcp"), largestPaintMs: mid("lcp"), loadMs: mid("load"), kilobytes: mid("kb") };
  }
  await browser.close();
  const out = { at: new Date().toISOString(), machine: `${cpus()[0]!.model.trim()}, ${process.platform}, Node ${process.version}`, database: process.env.DATABASE_URL ? "postgres" : "pglite", note: "Server and client on the same computer. API times include no network. Pages: Chrome with a 4x slower processor and simulated Fast 4G, empty cache, median of 7.", databasePingMs: { p50: at(db, 0.5), p95: at(db, 0.95) }, apiMs: api, pages };
  writeFileSync("measurements.json", `${JSON.stringify(out, null, 2)}\n`); console.log(JSON.stringify(out, null, 2));
} finally { server.kill(); }
