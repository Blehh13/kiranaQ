import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { css, themes } from "../src/index";
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
it("has a generated stylesheet that matches the tokens", () => expect(readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8").replace(/\r/g, "")).toBe(css()));
it("uses only neutrals and the one yellow", () => {
  for (const t of Object.values(themes)) for (const [k, v] of Object.entries(t)) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number]; if (!k.startsWith("accent")) expect(Math.max(r, g, b) - Math.min(r, g, b), `${k} ${v}`).toBeLessThanOrEqual(6); }
});
it("keeps text readable on every surface (WCAG AA)", () => {
  for (const t of Object.values(themes)) for (const s of [t.bg, t.sunken, t.card, t.raised]) for (const c of [t.ink, t.muted, t.faint]) expect(ratio(c, s), `${c} on ${s}`).toBeGreaterThanOrEqual(4.3);
  expect(ratio(themes.light.onAccent, themes.light.accent)).toBeGreaterThan(7);
});
