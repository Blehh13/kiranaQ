import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import type { Core } from "./core";

export const projectId = () => (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
/** Web paths in notifications, turned into this app's screens. */
export function screenFor(href: string | null | undefined): string | null { const m = href?.match(/^\/app\/(orders|proofs)\/([\w-]+)/); return m ? `/${m[1] === "orders" ? "order" : "proof"}/${m[2]}` : href?.startsWith("/app/inventory") ? (href.includes("low") ? "/shop/stock?low=1" : "/shop/stock") : href === "/app/shop" ? "/shop/pack" : href === "/app/lane" ? "/lane" : href?.startsWith("/app/ledger") ? "/ledger" : href?.startsWith("/app/settlements") ? "/settlements" : href === "/app/rider" ? "/rider" : null; }
/** Needs an Expo project id and Firebase credentials in the build. Without them the app works, and notices arrive when it is open. */
export async function registerPush(core: Core): Promise<"on" | "denied" | "not_set_up"> {
  if (Platform.OS !== "android" || !projectId() || !core.state.deviceId) return "not_set_up";
  await Notifications.setNotificationChannelAsync("default", { name: "Orders and trips", importance: Notifications.AndroidImportance.HIGH });
  if (!(await Notifications.requestPermissionsAsync()).granted) return "denied";
  try { const t = await Notifications.getExpoPushTokenAsync({ projectId: projectId()! }); await core.call("devices.push", { id: core.state.deviceId, body: { token: t.data } }); return "on"; } catch { return "not_set_up"; }
}
export const onPushTap = () => { const s = Notifications.addNotificationResponseReceivedListener((r) => { const to = screenFor((r.notification.request.content.data as { href?: string } | undefined)?.href); if (to) router.push(to as never); }); return () => s.remove(); };
