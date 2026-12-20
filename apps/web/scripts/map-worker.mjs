/* MapLibre runs its parser in a worker that bundlers cannot find by themselves, so the file is served from /public. */
import { copyFileSync, mkdirSync } from "node:fs"; import { createRequire } from "node:module"; import { dirname, join } from "node:path";
const from = join(dirname(createRequire(import.meta.url).resolve("maplibre-gl/package.json")), "dist/maplibre-gl-worker.mjs"), to = join(import.meta.dirname, "../public");
mkdirSync(to, { recursive: true }); copyFileSync(from, join(to, "maplibre-gl-worker.mjs"));
