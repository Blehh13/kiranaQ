import { defineConfig } from "drizzle-kit";
export default defineConfig({ dialect: "postgresql", schema: ["identity", "lane", "commerce", "fulfilment", "system"].map((f) => `./src/schema/${f}.ts`), out: "./migrations" });
