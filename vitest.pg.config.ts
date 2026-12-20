import { defineConfig } from "vitest/config";
/** The core suite again, on a real Postgres server with a connection pool, where requests truly run at the same time. */
export default defineConfig({ test: { include: ["packages/core/test/**/*.test.ts"], globalSetup: ["packages/core/test/pg-server.ts"], testTimeout: 120_000, hookTimeout: 120_000 } });
