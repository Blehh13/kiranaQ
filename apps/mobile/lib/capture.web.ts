/* Browser preview only: no camera file store and no gyroscope. */
import type { ProofBundle } from "@kiranaq/shared";
export interface Shot { uri: string; sha: string }
export const keepShot = async (): Promise<Shot> => { throw new Error("Photos need the Android app."); };
export const findShot = (_sha: string): { base64(): Promise<string>; uri: string } | null => null;
export const dropShots = () => undefined;
export const motionTrace = async (): Promise<string | null> => null;
export const whereAmI = (): Promise<ProofBundle["gps"]> => new Promise((ok) => { if (!navigator.geolocation) ok(null); else navigator.geolocation.getCurrentPosition((p) => ok({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }), () => ok(null), { timeout: 8000 }); });
