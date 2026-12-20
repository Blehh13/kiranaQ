# Third-party work

KiranaQ's own code was written for this project with help from an AI coding assistant (Claude Code, by Anthropic). Everything it builds on is listed here. Versions are the ones installed on 20 December 2026.

## AI models and services

| What | Use | Terms |
|---|---|---|
| xAI Grok (`grok-4.7` by default) | Optional. Reads orders the rules cannot, and words Munshi's answers. Called from the server only | xAI's API terms. No model weights are included |
| Android speech recognition and text to speech | Optional. Speech on the phone | Part of the phone, from its maker or Google |
| Web Speech API | Optional. Speech in the browser | Provided by the browser, which may send audio to its maker |

No on-device language model is chosen or included. The order parser and the dispatch engine are our own code and contain no trained model.

## Other services

| Service | Use | Terms |
|---|---|---|
| OpenFreeMap | Street map tiles and style, on web and mobile | Free public service. Credit is shown on the map |
| OpenStreetMap | The map data in those tiles | ODbL 1.0, © OpenStreetMap contributors |
| Neon, Vercel, S3-compatible storage, Redis, Resend, Expo push, Firebase | Optional hosting and delivery, each with the operator's own account | Each provider's terms |
| UPI | Payment links that open in the payer's own app | NPCI's link format. KiranaQ is not a payment provider |

## Methods

| Method | Source |
|---|---|
| Ballistic Simulated Bifurcation | Goto et al., "High-performance combinatorial optimization based on classical mechanics", Science Advances, 2021. A classical algorithm. Our own implementation |
| Raft consensus, with pre-vote and leader leases | Ongaro and Ousterhout, "In Search of an Understandable Consensus Algorithm", 2014, and Ongaro's thesis. Our own implementation |
| Guided tour at /tryme | The way it moves through a screen (spotlight, note placement, steps in the address) is adapted from MastryHub's own /tryme. The scripts, screens and design are KiranaQ's |

## Server and web

| Package | Version | Licence |
|---|---|---|
| next, eslint-config-next | 16.5.3 | MIT |
| react, react-dom, react-is | 19.3.0 | MIT |
| tailwindcss, @tailwindcss/postcss | 4.3.5 | MIT |
| radix-ui | 1.9.1 | MIT |
| framer-motion | 15.0.3 | MIT |
| lucide-react | 1.94.0 | ISC |
| @tanstack/react-query | 5.108.9 | MIT |
| react-hook-form | 7.94.0 | MIT |
| @hookform/resolvers | 7.0.24 | MIT |
| zod | 4.6.7 | MIT |
| recharts | 3.11.3 | MIT |
| maplibre-gl | 6.23.0 | BSD-3-Clause |
| next-themes | 0.4.6 | MIT |
| sonner | 2.0.8 | MIT |
| qrcode | 1.5.4 | MIT |
| drizzle-orm | 0.45.4 | Apache-2.0 |
| pg | 8.23.1 | MIT |
| @electric-sql/pglite | 0.6.3 | Apache-2.0 |
| ioredis | 5.11.1 | MIT |
| aws4fetch | 1.0.20 | MIT |
| @noble/curves, @noble/hashes | 2.5.1 | MIT |

## Android app

| Package | Version | Licence |
|---|---|---|
| expo and the `expo-*` packages | SDK 58 | MIT |
| react-native | 0.88.2 | MIT |
| react-native-web | 0.21.4 | MIT |
| react-native-reanimated, react-native-worklets | 4.7.1, 0.13.3 | MIT |
| react-native-gesture-handler | 3.3.0 | MIT |
| react-native-safe-area-context | 5.11.1 | MIT |
| react-native-screens | 4.31.0 | MIT |
| react-native-svg | 15.16.0 | MIT |
| @maplibre/maplibre-react-native | 11.5.2 | MIT |
| lucide-react-native | 1.94.0 | ISC |
| SQLCipher, through expo-sqlite | | BSD-3-Clause, Zetetic LLC |
| Google Play services: Nearby Connections 19.3.0, and those Expo's camera, location and notification packages use | | Google's SDK terms. Not open source |
| androidx.core | 1.13.1 | Apache-2.0 |

## Fonts

Geist, by Vercel with Basement Studio (`geist` 1.10.0, `@expo-google-fonts/geist` 0.4.2). SIL Open Font Licence 1.1.

## Development only

typescript 6.0.3 (Apache-2.0), tsx 4.23.16 (MIT), vitest 5.1.2 (MIT), eslint 9.39.5 (MIT), drizzle-kit 0.31.11 (MIT), @playwright/test 1.66.1 (Apache-2.0), embedded-postgres 17.12.0-beta.19 (MIT; it contains PostgreSQL under the PostgreSQL Licence), type definitions from DefinitelyTyped (MIT).

## Indirect dependencies

`pnpm licenses list` prints all of them. Nearly all are MIT, ISC, BSD or Apache-2.0. The others worth knowing about:

- `sharp`'s prebuilt image library (libvips) is LGPL-3.0. Next.js installs it. It runs on the server, unmodified.
- `lightningcss` and `axe-core` are MPL-2.0 and are used only for building and linting.
- `caniuse-lite` data is CC-BY-4.0.
- `node-forge` offers BSD-3-Clause or GPL-2.0. We use it under BSD-3-Clause.

## Data

- The people, shops, orders, prices and sales in the demo and seed data are invented.
- The starter catalogue names real brands (such as Maggi and Amul) only to describe goods that kirana shops sell. The brands belong to their owners, who have no link to KiranaQ. Prices are examples, and the barcodes are made up.
- No real customer data is included.
