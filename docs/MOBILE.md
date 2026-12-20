# Mobile app

Expo and React Native, Android first. Shopkeepers, riders and customers use the same app; the role decides which screens appear, and a person with two roles can switch. It is native, not a web page in a frame.

**Status:** the JavaScript bundle builds, and the screens were checked in a browser preview. The Kotlin module has not been compiled and the app has not run on an Android device. Expect to fix something on the first build.

## Build and run

You need Android Studio (or the Android SDK with Java 17) and either an emulator or a phone with USB debugging. Expo Go does not work, because the app has its own native code.

1. Start the server: `pnpm dev`
2. Set the address the phone should use in `apps/mobile/.env.local`:
   - Emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:3000`
   - Phone: `EXPO_PUBLIC_API_URL=http://<your computer's LAN address>:3000`
3. Build and install: `pnpm --filter @kiranaq/mobile android`
4. On later days `pnpm dev:mobile` is enough, unless native code changed.

To build in Expo's cloud, run `npx eas-cli init` once in `apps/mobile`, set `EAS_PROJECT_ID`, then:

```
npx eas-cli build --platform android --profile preview       # an APK to share
npx eas-cli build --platform android --profile production    # a bundle for Play; needs an https address
```

`pnpm --filter @kiranaq/mobile web` opens a preview in the browser. It has no nearby radio, hardware key, speech or photo capture, so use it only to look at screens.

### Push notifications

Create a Firebase project, download `google-services.json`, set `GOOGLE_SERVICES_JSON` to its path, and upload the FCM key to Expo. Without this, notices appear when the app is open.

## How it is built

| Part | Where |
|---|---|
| Everything the app does, with no screens | `lib/core.ts` |
| Encrypted SQLite | `lib/disk.ts` |
| Screens | `app/`, one file per route |
| Keystore keys, nearby radio, speech (Kotlin) | `modules/kiranaq-native` |

`Core` receives its database, radio, keys and clock from outside, so the tests run it in Node against the real server code, six phones at a time.

Native features sit behind interfaces: `Transport` (radio), `Keys` (signing), `Records` (storage), `LocalInferenceProvider` (a future on-device model). An iOS version would need new versions of the first two. Android and iPhone cannot reach each other over Wi-Fi Direct, so a mixed lane needs a different radio.

## Permissions

| Permission | Why | If refused |
|---|---|---|
| Camera | Barcodes, QR codes, delivery photo | Type the code; the proof says no photo |
| Microphone | Speaking an order or bill | Type instead |
| Location, while in use | Guidance, signing the delivery place | The proof is marked for a person to check |
| Nearby devices | Reaching other shops without internet | No offline lane |
| Notifications | New orders, and the notice shown during a trip | Notices inside the app |

Background location is not requested. During a trip Android shows a running notice, and tracking stops when the trip ends.

## Riding

The app speaks the next stop, the distance and the direction in English, Hindi or Kannada, and tells the rider to stop before touching the phone. It gives direction, not turn-by-turn navigation.

## Speech

The phone's own recogniser is used. Offline recognition needs that language's pack, which the user installs in Android's speech settings. Not every phone offers Kannada.

## On-device model

None is chosen, named or shipped. Call `registerLocalInference` in `lib/inference.ts` with an adapter to add one. It can only suggest text: it has no way to change stock, money or trips.
