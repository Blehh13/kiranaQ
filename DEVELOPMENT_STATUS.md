# Development status

Last updated: 20 December 2026

The web app, the server and the shared logic are built and tested. The Android app is written, and its logic is tested against the real server code, but **it has never been compiled or run on a phone**. Several outside services have never been used with real accounts.

## Not verified

| What | Why | To verify |
|---|---|---|
| Android build, and the Kotlin module for keys, radio and speech | No Java or Android SDK on the development computer | `pnpm --filter @kiranaq/mobile android`; fix what the first build reports |
| Airplane mode between real phones | Needs the build above and at least four phones | The steps in [docs/OFFLINE.md](docs/OFFLINE.md) |
| Hardware keys, camera, GPS, motion sensor, Bluetooth, speech, battery and memory use on a phone | Same | On a device |
| Grok | No API key. Request format checked against xAI's documents and a fake server | Set `GROK_API_KEY`, send a message the rules cannot read |
| Neon and Vercel | No accounts. Tested on Postgres 17 and a local production build | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| S3 storage, Redis, Resend email, Expo push | No accounts. Each has a fallback, and the fallback is what was tested | Set the variables and try each |
| Voice in the browser with a real speaker | Automated tests send text | Chrome on Android, in all three languages |
| A UPI payment | Demo shops have handles that do not exist, so nothing can be paid by accident | Two real shops, ₹1 |

## Modules

| Module | State | Checked by |
|---|---|---|
| Database: 66 tables, 3 migrations | Done | Tests on PGlite and Postgres 17 |
| Accounts, roles, sessions | Done | Tests, browser tests |
| Lanes, invitations, shops, catalogue, stock | Done | Tests, browser tests |
| Order reading in English, Hindi, Kannada and mixes | Done with rules; Grok fallback not tried live | Tests |
| Find: offers, holds, release | Done | Tests, load tests |
| Plan: trips, QUBO, Simulated Bifurcation, exact, greedy | Done | Tests, also against the C++ engine and brute force |
| Prove: signing, checks, disputes | Done on the server and in tests | Phone keys and camera not tried |
| Settle: chain, signatures, netting, UPI links | Done | Tests, browser tests |
| Munshi | Done with rules; Grok not tried live | Tests |
| Notifications, live updates, jobs, worker | Done in-app; email and push not tried | Tests; worker run in both modes |
| Analytics, plans and billing records | Done. No plan fee is collected | Tests |
| Web app | Done | Browser tests, screenshots |
| Demo | Done | Tests, browser tests |
| Offline lane: shared log, takeover, planning, sync | Done in software | Simulated phones; real radio not tried |
| Mobile app: shopkeeper, rider, customer | Written | Types, 15 tests, bundle export, browser preview of the screens |

## Quality requirements from the brief

| # | Requirement | State |
|---|---|---|
| 1 | Register and log in | Verified |
| 2 | Shop can onboard | Verified |
| 3 | Several shops join a lane | Verified |
| 4 | Add and manage stock | Verified |
| 5 | Customer places an order | Verified |
| 6 | Text and voice understanding | Text verified with rules. Voice and Grok not tried |
| 7 | Stock found across shops | Verified |
| 8 | Temporary holds | Verified, including 15 orders at once on scarce stock |
| 9 | Valid assignments | Verified; every plan is checked twice |
| 10 | Greedy and quantum-inspired compared | Verified, results below |
| 11 | Riders receive assignments | Verified in the web app. Phone push not tried |
| 12 | Proof made and verified | Verified with software keys. Hardware keys not tried |
| 13 | Ledger entries between shops | Verified |
| 14 | Net settlement | Verified |
| 15 | UPI links | Link verified. No payment tried |
| 16 | Munshi explains real decisions | Verified with rules, from stored plans |
| 17 | Web and mobile share a server | Verified in tests, not from a phone |
| 18 | Mobile works offline | Verified with simulated phones only |
| 19 | Correct sync on return | Verified with simulated phones only |
| 20 | Light and dark themes | Verified |
| 21 | Error handling | Verified for the tested flows |
| 22 | Works on phone and desktop widths | Verified for the web |
| 23 | Demo runs end to end | Verified |
| 24 | Architecture documented | Done |

## Last full check, 20 December 2026

| Check | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint` | No errors |
| `pnpm test` | 138 of 138 |
| `pnpm test:pg` (server tests, Postgres 17) | 28 of 28 |
| `pnpm test:e2e` (production build, Chrome) | 4 of 4 |
| `pnpm build` | Passes |
| Android bundle export and prebuild | Pass. This checks JavaScript and settings, not Kotlin |

## Measurements

All on one laptop: AMD Ryzen 9 8940HX, Windows 11, Node 24. A phone or a small cloud server will be slower. Orders, shops and streets are generated.

### Dispatch (`pnpm bench`, 30 generated lanes per row)

| Orders / riders | Delivered within 10 min: KiranaQ | Greedy | One by one | KiranaQ solve time, p50 / p95 |
|---|---|---|---|---|
| 4 / 2 | 98.3% | 97.5% | 85.8% | 6 / 17 ms |
| 15 / 5 | 92.7% | 84.0% | 59.6% | 423 / 1000 ms |
| 15 / 5, scarce stock | 76.7% | 73.6% | 59.3% | 1441 / 2270 ms |
| 30 / 8 | 75.9% | 69.2% | 46.9% | 454 / 985 ms |

"One by one" means each shop sends one rider per order, without pooling. The ten-minute promise is **not** met for every order, least of all at 30 orders with 8 riders.

Up to 15 orders, exact search proved every plan was the best one. Exact search alone was also faster than our full method there (34 ms against 423 ms at 15 orders). In the C++ tests, plain simulated annealing did as well as Simulated Bifurcation at 30 orders. So the gain comes from pooling orders and searching well, and we do not claim that Simulated Bifurcation beats other classical methods.

### Server load (`pnpm load:server`, Postgres 17, all orders at the same instant, 3 runs)

| Orders / riders | Delivered | Oversold | Time to place an order, p50 / p95 | All planned within |
|---|---|---|---|---|
| 15 / 5 | 45 of 45 | 0 | 0.9 / 1.3 s | 1.3 s |
| 30 / 8 | 90 of 90 | 0 | 1.9 / 3.5 s | 4.2 s |
| 15 / 5, scarce stock | 45 of 45 | 0 | 1.8 / 2.8 s | 3.5 s |

The time to place an order includes waiting for its plan. The first version of this test found two faults, both fixed: a database deadlock when riders collected at the same moment, and one full plan per order in a rush (up to 40 seconds at 30 orders).

### Offline lane load (`pnpm load:offline`, 5 runs)

The phones, radio and clock are simulated. The signatures and planner are real.

| Case | Delivered | Short of stock | Broken promises | Order to plan, p50 / p95 |
|---|---|---|---|---|
| 15 orders, 5 riders | 75 of 75 | 0 | 0 | 3.5 / 23.2 s |
| 30 orders, 8 riders | 150 of 150 | 0 | 0 | 5.0 / 24.2 s |
| 15 / 5, scarce stock | 66 of 75 | 9 | 0 | 3.8 / 23.8 s |
| 15 / 5, hub dies, 10% of messages lost | 75 of 75 | 0 | 0 | 13.2 / 36.3 s |

The longest hub takeover in this test was 12 seconds. "Short of stock" orders were told so and were never promised.

### Web and API (`pnpm measure`)

Small demo data on the embedded database, with no network between client and server.

| Request | p50 / p95 |
|---|---|
| Who am I | 4 / 5 ms |
| Storefront | 8 / 9 ms |
| Shop home | 9 / 14 ms |
| Read an order | 19 / 21 ms |
| Phone sync, fetch everything | 32 / 45 ms |
| Phone sync, send 10 changes | 49 / 60 ms |

| Page (empty cache, processor slowed 4 times, simulated Fast 4G) | First paint | Loaded | Size |
|---|---|---|---|
| Sign in | 0.6 s | 1.0 s | 548 KB |
| Shop home | 0.6 s | 1.2 s | 646 KB |
| Inventory | 0.6 s | 1.1 s | 493 KB |
| Dispatch | 0.6 s | 1.1 s | 506 KB |

**Not measured:** memory use on a phone, app start time, battery, real network times, Grok's speed.

## Known limits

- A lane of two shops cannot replace a lost hub while offline.
- The offline log is not shortened during a long outage.
- Android's key attestation certificate is not checked on the server, so hardware keys are "reported", not "attested".
- On Vercel's free plan, jobs run once a day. Use the worker for real shops.
- Guidance gives direction and distance, not turn-by-turn roads.
- No iPhone app and no ONDC connection.
- No outside security review.

## Next

1. Build the Android app and fix what the compiler finds.
2. Run the airplane-mode test on real phones.
3. Deploy to Neon and Vercel and try each outside service once.
4. Try the voice and language flows with real shopkeepers.
