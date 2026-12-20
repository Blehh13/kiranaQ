import type { ExpoConfig } from "expo/config";

const api = process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:3000", local = api.startsWith("http://");
if (process.env.EAS_BUILD_PROFILE === "production" && local) throw new Error("A production build needs EXPO_PUBLIC_API_URL to start with https://");
const config: ExpoConfig = {
  name: "KiranaQ", slug: "kiranaq", scheme: "kiranaq", version: "0.1.0", orientation: "portrait", userInterfaceStyle: "automatic", icon: "./assets/icon.png", platforms: ["android", "web"],
  android: {
    package: "com.kiranaq.app", versionCode: 1, adaptiveIcon: { foregroundImage: "./assets/adaptive.png", monochromeImage: "./assets/monochrome.png", backgroundColor: "#F5C400" }, allowBackup: false, // the phone's keys cannot move to another phone, so neither should its data
    permissions: ["CAMERA", "RECORD_AUDIO", "ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "BLUETOOTH_ADVERTISE", "BLUETOOTH_CONNECT", "BLUETOOTH_SCAN", "NEARBY_WIFI_DEVICES", "POST_NOTIFICATIONS", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_CONNECTED_DEVICE", "FOREGROUND_SERVICE_LOCATION"],
    blockedPermissions: ["android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"],
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
  },
  web: { bundler: "metro", output: "single" },
  plugins: [
    "expo-router", "expo-secure-store", "expo-background-task", "expo-asset", "expo-font", ["expo-sqlite", { useSQLCipher: true }], "@maplibre/maplibre-react-native",
    ["expo-camera", { cameraPermission: "KiranaQ uses the camera to scan barcodes and QR codes, and to photograph a delivery.", microphonePermission: "KiranaQ listens when you tap the microphone, to take down an order or a bill.", recordAudioAndroid: true }],
    ["expo-location", { locationWhenInUsePermission: "KiranaQ uses your position during a trip, to guide you and to sign the delivery.", isAndroidBackgroundLocationEnabled: false, isAndroidForegroundServiceEnabled: true }],
    ["expo-notifications", { icon: "./assets/notification.png", color: "#F5C400" }], ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 120, backgroundColor: "#FFFFFF", dark: { image: "./assets/splash-dark.png", backgroundColor: "#090909" } }],
    ["expo-build-properties", { android: { usesCleartextTraffic: local } }],
  ],
  experiments: { typedRoutes: false },
  extra: { ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}) },
};
export default config;
