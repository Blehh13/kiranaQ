# Architecture

## The pieces

```
 Browser ── HTTPS ──┐                              ┌── Postgres (Neon, or embedded for development)
                    ├─ Next.js: pages and /api ────┼── Private storage for shared photos
 Android app ───────┘        │ packages/core       ├── Grok, optional
   │ SQLite, outbox          │                     └── Redis, email, push, optional
   │
   └── Bluetooth / Wi-Fi Direct ── other phones in the lane (no internet needed)
```

`packages/core` holds all server logic and knows nothing about Next.js. `handle(app, request)` takes a standard `Request` and returns a `Response`; [the API route](../apps/web/app/api) is a thin wrapper around it. Tests, the load test and the worker call the same function.

`packages/api-client` defines each endpoint once: path, role, limits, input and output. The server validates against it, both clients get their types from it, and `pnpm docs:api` writes [API.md](API.md) from it.

## Differences from the original plan

The brief suggested `notification-service` and `realtime-service` as separate services. Both live inside `packages/core`. They need the same transaction as the change they announce, so splitting them would add a queue and a failure mode for no gain at this size. `services/background-workers` is separate, because regular jobs need a process that is always running.

The job queue is the database. Every job is a sweep ("find expired holds", "find lanes not netted today"), so a timer, a cron call and the worker can all run it, and running it twice is harmless. Redis carries live-update signals only.

## An order, step by step

1. **UNDERSTAND.** `ai-core` reads the text with fixed rules for English, Hindi and Kannada, in Latin or native script. Grok is asked only when the rules are unsure and a key is set. It may return only words and numbers. Our own catalogue then picks the product, so a model cannot invent a product, price or stock. The customer confirms every line.
2. **FIND.** `queryLane` asks every open shop. Each answer is capped at the quantity asked, so "I have 2" and "I have 200" look the same. What is offered is held for three minutes in the same transaction, with the stock rows locked.
3. **PLAN.** See below.
4. **Pack and collect.** Stock leaves the shelf when the rider collects it. At that moment each line supplied by a shop other than the one that took the order becomes a ledger entry, priced from stored values.
5. **PROVE.** The rider's phone signs the record with its own key. The server checks the fingerprint, signature, time and distance. It stores the result as verified, flagged (needs a person) or invalid.
6. **SETTLE.** Both shops sign each entry. At 22:00 IST, entries signed by both are netted into at most one payment per pair. The payer opens their own UPI app. A settlement closes only when the receiving shop confirms the money arrived.

## Dispatch

The engine is **quantum-inspired**: it writes the choice as a QUBO and searches it with Simulated Bifurcation, a classical algorithm that runs on an ordinary processor. It uses no quantum hardware, and we claim no quantum advantage.

1. List worthwhile trips for each rider and each group of up to three orders: which shops, in which order, at what cost. Keep about 120 per rider.
2. Build the QUBO with one yes-or-no variable per trip. Good trips are rewarded. Pairs that share an order, a rider or scarce stock are penalised.
3. Simulated Bifurcation proposes an answer.
4. Up to 16 orders, exact search starts from that proposal and usually proves the best answer. Above that, simulated annealing improves the proposal.
5. Two independent checks reject any plan that double-books a rider, an order or stock.

Each plan stores how it compared with a greedy baseline and with exact search. "Why this rider?" is answered from those records.

A trip can be planned again until its rider leaves or a shop has packed for it. After that it is fixed. In a rush, one plan covers every order that arrived before it, so fifteen orders at once lead to two or three plans, not fifteen.

## Transactions

Any change that touches a lane's stock, plan or ledger first takes a lock on the lane row (`lockLane`), so work within a lane happens one change at a time while different lanes run in parallel. If Postgres still reports a deadlock, the transaction is undone and tried again, up to five times.

## Munshi, the assistant

Munshi answers from a fixed set of read tools that follow the same access rules as the screens. With a Grok key the model chooses the tool and words the answer. Without one, fixed rules do. A change (such as adding stock) becomes a card that a person must confirm, and it then runs with that person's own permissions. No tool accepts a price, a payment result or a rider choice.

## Live updates

`GET /api/events` streams small events that hold only ids. The screen then fetches what it may see through the normal checks. Events are also rows in `lane_events`, so several server instances stay in step by polling, or at once with Redis.

## Optional services and their fallbacks

| Service | Without it |
|---|---|
| `DATABASE_URL` | PGlite, a real Postgres in WebAssembly, in `.data/pg`. One process only, for development |
| `GROK_API_KEY` | Fixed rules for orders and for Munshi |
| `STORAGE_*` | Files on disk in `.data/files` |
| `REDIS_URL` | Instances poll the database |
| `RESEND_API_KEY` | No email. In development the link is returned on screen |
| Firebase and Expo push | Notices appear when the app is open |
| On-device model | Fixed rules. `registerLocalInference` is where one would plug in; none is chosen or shipped |
| ONDC | Not connected. Orders have an `ondc` channel value reserved for it |
