import { sha256Hex, type ProofBundle } from "@kiranaq/shared";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as Location from "expo-location";
import { Gyroscope } from "expo-sensors";

/* Doorstep evidence. The picture and the movement trace stay on this phone. Only their fingerprints are signed and sent. */
const folder = () => { const d = new Directory(Paths.document, "proofs"); if (!d.exists) d.create({ intermediates: true }); return d; };
export interface Shot { uri: string; sha: string }
/** Shrinks and re-encodes first, so the file that is signed is the one that can be shared later. This also drops any hidden camera data. */
export async function keepShot(uri: string, width: number, height: number): Promise<Shot> {
  const k = Math.min(1, 1600 / Math.max(width, height)), ctx = ImageManipulator.manipulate(uri); if (k < 1) ctx.resize({ width: Math.round(width * k) });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.75 }), src = new File(out.uri), sha = sha256Hex(await src.bytes()), to = new File(folder(), `${sha}.jpg`);
  if (!to.exists) await src.copy(to); src.delete(); const first = new File(uri); if (first.exists) first.delete(); return { uri: to.uri, sha };
}
export const findShot = (sha: string) => { const f = new File(folder(), `${sha}.jpg`); return f.exists ? f : null; };
export const dropShots = () => { const d = folder(); if (d.exists) d.delete(); };
/** Two seconds of movement, reduced to a fingerprint. Null on a phone without a gyroscope. */
export async function motionTrace(ms = 2000): Promise<string | null> {
  if (!(await Gyroscope.isAvailableAsync().catch(() => false))) return null; const rows: string[] = []; Gyroscope.setUpdateInterval(50);
  const sub = Gyroscope.addListener((r) => rows.push([Math.round(r.timestamp * 1000), r.x, r.y, r.z].map((v) => v.toFixed(4)).join(","))); await new Promise((r) => setTimeout(r, ms)); sub.remove(); return rows.length > 5 ? sha256Hex(rows.join(";")) : null;
}
export async function whereAmI(): Promise<ProofBundle["gps"]> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return null;
  const p = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }), new Promise<null>((r) => setTimeout(() => r(null), 12_000))]).catch(() => null), six = (n: number) => Math.round(n * 1e6) / 1e6;
  return p ? { latitude: six(p.coords.latitude), longitude: six(p.coords.longitude), accuracy: Math.round(p.coords.accuracy ?? 50) } : null;
}
