import type { Unit } from "./enums";

/**
 * Quantities are integers in thousandths of the selling unit (0.5 kg = 500, 2 packets = 2000) and money is
 * integer paise, so no stock count or balance ever touches floating point.
 */
export const MILLI = 1000;
export const toMilli = (q: number) => Math.round(q * MILLI);
export const fromMilli = (m: number) => m / MILLI;

/** Price of a line. Rounds half up to the nearest paisa. */
export function lineTotalPaise(pricePaise: number, qtyMilli: number): number {
  return Number((BigInt(pricePaise) * BigInt(qtyMilli) * 2n + BigInt(MILLI)) / BigInt(2 * MILLI));
}

export function formatPaise(p: number, opts: { decimals?: boolean } = {}): string {
  const neg = p < 0;
  const abs = Math.abs(Math.round(p));
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  const s = rupees.toString();
  // Indian grouping: last three digits, then pairs.
  const grouped = s.length <= 3 ? s : s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
  const dec = opts.decimals ?? paise !== 0;
  return `${neg ? "−" : ""}₹${grouped}${dec ? "." + paise.toString().padStart(2, "0") : ""}`;
}

export function formatQty(milli: number, unit: Unit): string {
  const n = fromMilli(milli);
  if (unit === "kg" && n < 1) return `${milli} g`;
  if (unit === "litre" && n < 1) return `${milli} ml`;
  const num = Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, "");
  const label = unit === "kg" ? "kg" : unit === "litre" ? "L" : n === 1 ? unit : `${unit}s`;
  return `${num} ${label}`;
}
