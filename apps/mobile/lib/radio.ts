import { randomToken, sha256Hex } from "@kiranaq/shared";
import type { Transport, TransportEvents } from "@kiranaq/sync-engine";
import { PermissionsAndroid, Platform, type Permission } from "react-native";
import { Joiner, split } from "./frames";
import { native } from "./native";

/** Asks for what Android needs before a phone may find others nearby. Older versions count that as location. */
export async function allowNearby(): Promise<boolean> {
  if (Platform.OS !== "android") return false; const v = Number(Platform.Version), P = PermissionsAndroid.PERMISSIONS;
  const need = [...(v >= 31 ? [P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT, P.BLUETOOTH_SCAN] : []), ...(v >= 33 ? [P.NEARBY_WIFI_DEVICES] : []), ...(v < 33 ? [P.ACCESS_FINE_LOCATION] : [])].filter((p) => !!p) as Permission[];
  const r = await PermissionsAndroid.requestMultiple(need); return need.every((p) => r[p] === PermissionsAndroid.RESULTS.GRANTED);
}
export async function nearbyAllowed(): Promise<boolean> {
  if (Platform.OS !== "android") return false; const v = Number(Platform.Version), P = PermissionsAndroid.PERMISSIONS;
  for (const p of [...(v >= 31 ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT] : []), v >= 33 ? P.NEARBY_WIFI_DEVICES : P.ACCESS_FINE_LOCATION]) if (p && !(await PermissionsAndroid.check(p))) return false;
  return true;
}
let onProblem: (m: string) => void = () => undefined; export const onRadioProblem = (f: typeof onProblem) => { onProblem = f; };

/** Nearby Connections: Bluetooth to find each other, Wi-Fi Direct when the phones can. Needs no internet and no pairing. */
export class NearbyTransport implements Transport {
  readonly name = "nearby"; readonly maxBytes = 64_000; private subs: { remove(): void }[] = []; private join = new Joiner(); private n = 0;
  async start(laneId: string, _deviceId: string, on: TransportEvents) {
    if (!native) throw new Error("This phone has no nearby radio."); if (!(await nearbyAllowed())) throw new Error("Allow nearby devices in Settings, so this phone can reach the other shops.");
    this.subs = [native.addListener("onLink", (e) => { if (e.up) on.up(e.id); else { this.join.drop(e.id); on.down(e.id); } }), native.addListener("onData", (e) => { const t = this.join.add(e.id, e.text); if (t !== null) on.data(e.id, t); }), native.addListener("onRadioProblem", (e) => onProblem(e.message))];
    await native.startRadio(`com.kiranaq.lane.${sha256Hex(laneId).slice(0, 12)}`, randomToken(6)); // a new name each time, so the phone cannot be followed by it
  }
  async stop() { this.subs.forEach((s) => s.remove()); this.subs = []; await native?.stopRadio(); }
  async send(link: string, text: string) { for (const f of split(text, (this.n++ % 46_656).toString(36))) await native!.send(link, f); }
}
