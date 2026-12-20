/** The whole visual language: white, black, yellow and neutral greys. Web and mobile both read these values. */
export const YELLOW = "#F5C400";
export const themes = {
  light: { bg: "#FFFFFF", sunken: "#F7F7F5", card: "#FFFFFF", raised: "#FFFFFF", line: "#E4E4E0", lineStrong: "#8A8A85", ink: "#0B0B0B", muted: "#62625E", faint: "#757570", accent: YELLOW, onAccent: "#0B0B0B", accentSoft: "#FFF4C2", inverse: "#0B0B0B", onInverse: "#FFFFFF" },
  dark: { bg: "#090909", sunken: "#0F0F0F", card: "#151515", raised: "#1D1D1D", line: "#2B2B2A", lineStrong: "#757570", ink: "#FFFFFF", muted: "#A6A6A1", faint: "#8A8A85", accent: YELLOW, onAccent: "#0B0B0B", accentSoft: "#2E2708", inverse: "#FFFFFF", onInverse: "#0B0B0B" },
} as const;
export type ThemeName = keyof typeof themes;
export type Token = keyof typeof themes.light;
export const radius = { control: 8, card: 12, pill: 999 } as const;
export const space = [0, 4, 8, 12, 16, 20, 24, 32, 40, 56, 80, 120] as const;
export const font = {
  sans: '"Geist", "Noto Sans Devanagari", "Noto Sans Kannada", "Nirmala UI", system-ui, sans-serif',
  mono: '"Geist Mono", ui-monospace, "Cascadia Mono", monospace',
} as const;
/** Short, and only to show that something moved or changed. Switched off when the person asks for reduced motion. */
export const motion = { fast: 120, base: 200, slow: 420, ease: [0.2, 0, 0, 1] } as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
export function css(): string {
  const vars = (t: ThemeName) => Object.entries(themes[t]).map(([k, v]) => `  --kq-${kebab(k)}: ${v};`).join("\n");
  return `/* Generated from index.ts by \`pnpm --filter @kiranaq/design-system css\`. Edit the source, not this file. */\n:root {\n${vars("light")}\n  --kq-radius-control: ${radius.control}px;\n  --kq-radius-card: ${radius.card}px;\n  color-scheme: light;\n}\n.dark {\n${vars("dark")}\n  color-scheme: dark;\n}\n`;
}
