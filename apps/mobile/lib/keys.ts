import { generateKeyPair, signEs256, type KeyPair } from "@kiranaq/shared";
import Constants from "expo-constants";
import { Platform } from "react-native";
import type { Keys } from "./core";
import { secrets } from "./disk";
import { native } from "./native";

/** Hardware when the phone has it. Otherwise a software key, kept encrypted, and always recorded as one. */
const soft = async (alias: string): Promise<KeyPair> => { const k = `kq.soft.${alias.replace(/[^\w.-]/g, "_")}`, s = await secrets.get(k); if (s) return JSON.parse(s) as KeyPair; const v = generateKeyPair(); await secrets.set(k, JSON.stringify(v)); return v; };
export const keys: Keys = {
  platform: Platform.OS === "android" ? "android" : "preview", deviceName: Constants.deviceName ?? (Platform.OS === "android" ? `Android ${Platform.Version}` : "Browser preview"),
  open: async (alias) => { if (!native) return { publicKey: (await soft(alias)).publicKey, backing: "software" }; const k = await native.ensureKey(alias); return { publicKey: k.publicKey, backing: k.backing === "software" ? "software" : "hardware_reported", chain: k.chain }; },
  sign: async (alias, message) => (native ? native.sign(alias, message) : signEs256(message, (await soft(alias)).privateKey)),
};
