// Draws every app icon from the one mark. Run: node scripts/icons.mjs
import sharp from "sharp";
const mark = (line, box) => `<path d="M8 8h8v8h8v8" fill="none" stroke="${line}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="5" y="5" width="6" height="6" rx="1.5" fill="${box}"/><rect x="21" y="21" width="6" height="6" rx="1.5" fill="${box}"/>`;
/** `pad` is the empty space around the mark, as a share of the whole picture. */
const draw = (file, size, { bg, line, box, pad = 0, round = 0 }) => { const v = 32 / (1 - 2 * pad), o = -(v - 32) / 2; return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${o} ${o} ${v} ${v}">${bg ? `<rect x="${o}" y="${o}" width="${v}" height="${v}" rx="${round}" fill="${bg}"/>` : ""}${mark(line, box)}</svg>`)).png().toFile(new URL(`../assets/${file}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")); };
await Promise.all([
  draw("icon.png", 1024, { bg: "#F5C400", line: "#0B0B0B", box: "#0B0B0B", pad: 0.1 }),
  draw("adaptive.png", 1024, { line: "#0B0B0B", box: "#0B0B0B", pad: 0.22 }),
  draw("monochrome.png", 1024, { line: "#FFFFFF", box: "#FFFFFF", pad: 0.22 }),
  draw("splash.png", 480, { line: "#F5C400", box: "#0B0B0B" }),
  draw("splash-dark.png", 480, { line: "#F5C400", box: "#FFFFFF" }),
  draw("notification.png", 96, { line: "#FFFFFF", box: "#FFFFFF" }),
]);
