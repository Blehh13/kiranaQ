import { join } from "node:path";
import type { NextConfig } from "next";

const root = join(import.meta.dirname, "../.."), dev = process.env.NODE_ENV !== "production";
/* The theme script and React's streaming scripts are inline, so script-src allows inline. Nothing loads from other sites except map tiles. */
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: blob: https://tiles.openfreemap.org", "connect-src 'self' https://tiles.openfreemap.org", "worker-src 'self' blob:", "media-src 'self' blob:",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@kiranaq/ai-core", "@kiranaq/api-client", "@kiranaq/core", "@kiranaq/database", "@kiranaq/design-system", "@kiranaq/dispatch-engine", "@kiranaq/ledger", "@kiranaq/shared"],
  serverExternalPackages: ["@electric-sql/pglite", "pg", "ioredis"],
  turbopack: { root },
  outputFileTracingRoot: root,
  outputFileTracingIncludes: { "/**": ["../../packages/database/migrations/**"] },
  poweredByHeader: false,
  agentRules: false,
  headers: async () => [{ source: "/(.*)", headers: [
    { key: "Content-Security-Policy", value: csp }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), accelerometer=(self), gyroscope=(self)" },
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
  ] }],
};
export default config;
