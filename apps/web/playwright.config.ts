import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* Runs the production build against a throwaway database, so a test run never touches development data. */
const port = Number(process.env.E2E_PORT ?? 3100), url = `http://localhost:${port}`;
const dataDir = (process.env.E2E_DATA_DIR ??= mkdtempSync(join(tmpdir(), "kiranaq-e2e-")));
export default defineConfig({
  testDir: "./e2e", timeout: 120_000, expect: { timeout: 15_000 }, workers: 1, retries: 0, reporter: [["list"]],
  use: { baseURL: url, channel: process.env.CI ? undefined : "chrome", trace: "retain-on-failure", screenshot: "only-on-failure", viewport: { width: 1280, height: 900 } },
  webServer: { command: `npx next start --port ${port}`, url: `${url}/api/health`, timeout: 90_000, reuseExistingServer: false, env: { DATA_DIR: dataDir, AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e", NEXT_PUBLIC_APP_URL: url, DATABASE_URL: "", GROK_API_KEY: "", DEMO_MODE: "on" } },
});
