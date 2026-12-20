# KiranaQ

**Four kiranas. One phone. A 10-minute store.**

KiranaQ lets neighbouring kirana shops fill orders together. A customer orders once, in their own words. Each shop supplies what it has, one rider collects everything, the delivery is signed at the door, and the shops settle what they owe each other. Every shop keeps its own stock, prices and customers private, and KiranaQ never holds anyone's money.

The order goes through five stages:

| Stage | What happens |
|---|---|
| UNDERSTAND | "2 Maggi, 1 Amul doodh, aadha kilo tamatar" becomes products and quantities. Anything unsure is asked, not guessed |
| FIND | Shops answer "up to what you asked for", never their full count, and hold it for three minutes |
| PLAN | Orders are pooled into trips and checked against rider, order and stock limits |
| PROVE | The rider's phone signs the place, time and photo fingerprint (ASLI) |
| SETTLE | Each supply becomes a ledger entry in a hash chain. Both shops sign, and entries are netted once a night |

There is a web app, an Android app that keeps working without internet, and one server that both share. [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) lists what has been tested and what has not. **The Android app has not yet been compiled or run on a phone.**

## Run it

You need Node 22.12 or newer and pnpm 10. No accounts or API keys are needed.

```
pnpm install
pnpm dev
```

Open http://localhost:3000/demo and press start. It builds a sandbox lane in Malleshwaram, Bengaluru, and walks one order through all fourteen steps. The people and shops are invented, and everything a demo signs or pays is marked as simulated.

http://localhost:3000/tryme is a guided tour for people who only want to look. It shows the real screens as a shopkeeper, a customer or a rider, answered from a recorded evening, so it needs no account and no database. If a screen starts to need new data, run `pnpm record:tour`.

To get accounts you can sign in with, stop the server and run `pnpm db:seed`. It prints the sign-ins and their password. Stop the server first, because the embedded database allows one process at a time.

To run the Android app, see [docs/MOBILE.md](docs/MOBILE.md). To put KiranaQ online, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Web app and API on port 3000 |
| `pnpm dev:mobile` | Development server for the Android app |
| `pnpm build`, `pnpm start` | Production build, then run it |
| `pnpm check` | Types, lint and all unit and integration tests |
| `pnpm test:pg` | Server tests again on a real Postgres 17, with requests running in parallel |
| `pnpm test:e2e` | Browser tests against the production build (run `pnpm build` first; needs Chrome) |
| `pnpm load:server` | Load test of the API |
| `pnpm load:offline` | Load test of the offline lane, with simulated phones |
| `pnpm bench` | Dispatch benchmark |
| `pnpm worker` | Background jobs as a separate process |
| `pnpm db:migrate`, `pnpm db:seed` | Update the database, add demo data |
| `pnpm record:tour` | Record the sample data for /tryme again |
| `pnpm admin you@example.com` | Make an existing account a platform admin |
| `pnpm docs:api` | Regenerate docs/API.md |

## Where things are

```
apps/web                      Next.js site and the /api route
apps/mobile                   Expo app for Android, with a Kotlin module for keys, radio and speech
packages/core                 All server logic: accounts, lanes, orders, dispatch, proofs, money
packages/api-client           The API contract, shared by server, web and mobile
packages/database             Drizzle schema and migrations
packages/shared               Cryptography, proofs, money, quantities, lane messages
packages/ai-core              Order parser, Munshi tools, Grok provider, interface for on-device models
packages/dispatch-engine      Trips, QUBO and solvers
packages/ledger               Hash chain, netting, UPI links
packages/sync-engine          Offline lane: shared log, hub election, outbox
packages/design-system        Colours and type
services/background-workers   Regular jobs outside the web server
solver                        The original C++ dispatch engine, kept as the reference for tests
```

## Documents

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [API](docs/API.md) · [Mobile](docs/MOBILE.md) · [Offline](docs/OFFLINE.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Status and measurements](DEVELOPMENT_STATUS.md) · [Third-party work](THIRD_PARTY.md)
