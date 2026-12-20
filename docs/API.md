# API

Generated from `packages/api-client/src/contract.ts` by `pnpm docs:api`. Do not edit by hand.

All paths are under `/api`. Send JSON. The web app authenticates with an httpOnly cookie; the mobile app sends `Authorization: Bearer <token>`. Errors look like `{"error":{"code","message","details"}}`. Money is integer paise, quantities are thousandths of a unit and times are ISO 8601 UTC.

Endpoints marked *idempotent* accept an `Idempotency-Key` header. The live event stream is `GET /api/events?laneId=…` (Server-Sent Events).

## health

| Request | Who | What |
|---|---|---|
| `GET /health` | public | Service and database check |

## auth

| Request | Who | What |
|---|---|---|
| `POST /auth/register` | public | Create an account *(10/min)* |
| `POST /auth/login` | public | Sign in *(10/min)* |
| `POST /auth/logout` | signed in | Sign out of this device |
| `GET /auth/me` | signed in | Who is signed in, with lanes and shops |
| `POST /auth/forgot` | public | Email a password-reset link *(5/min)* |
| `POST /auth/reset` | public | Set a new password and sign out everywhere *(10/min)* |
| `POST /auth/verify-email` | public | Confirm an email address *(10/min)* |
| `POST /auth/resend-verification` | signed in | Send the confirmation email again *(3/min)* |
| `GET /auth/sessions` | signed in | Signed-in devices |
| `DELETE /auth/sessions/:id` | signed in | Sign out another device |

## users

| Request | Who | What |
|---|---|---|
| `PATCH /users/me` | signed in | Update profile |
| `POST /users/me/roles` | signed in | Add a role to your own account |
| `GET /users` | platform_admin | All accounts |
| `POST /users/me/devices` | signed in | Register a signing key |
| `GET /users/me/devices` | signed in | Your signing keys |
| `POST /users/me/devices/:id/push` | signed in | Save a push token |
| `DELETE /users/me/devices/:id` | signed in | Revoke a signing key |

## lanes

| Request | Who | What |
|---|---|---|
| `POST /lanes` | shopkeeper | Start a lane with your shop as its hub |
| `GET /lanes/nearby` | signed in | Lanes near a point |
| `GET /lanes/invites/preview` | signed in | Check an invitation before joining |
| `GET /lanes/:id` | signed in | Lane, members, distances and status |
| `PATCH /lanes/:id` | signed in | Change lane settings (lane admin) |
| `POST /lanes/:id/invites` | signed in | Create a signed QR invitation |
| `POST /lanes/join` | signed in | Join with an invitation |
| `POST /lanes/:id/customers` | signed in | Order from a nearby lane |
| `POST /lanes/:id/remove` | signed in | Remove a shop or rider (lane admin) |
| `POST /lanes/:id/shops` | signed in | Lane admin scans a shop's QR to add it |

## shops

| Request | Who | What |
|---|---|---|
| `POST /shops` | shopkeeper | Register a shop *(idempotent)* |
| `GET /shops` | shopkeeper | Your shops |
| `GET /shops/verifications` | platform_admin | Shops waiting for verification |
| `POST /shops/verifications/:id` | platform_admin | Approve or reject |
| `PATCH /shops/:id` | shopkeeper | Update a shop |
| `GET /shops/:id/qr` | shopkeeper | The shop's signed QR code |
| `POST /shops/:id/verification` | shopkeeper | Ask for verification |
| `GET /shops/:id/home` | shopkeeper | Today at your shop |
| `GET /shops/:id/picklists` | shopkeeper | What to pack, for which rider |
| `POST /shops/:id/picklists/:assignmentId/pack` | shopkeeper | Mark a pick list packed |
| `POST /shops/:id/items/:orderItemId/cannot-supply` | shopkeeper | Say an item is not there after all; the lane re-plans |
| `GET /shops/:id/offers` | shopkeeper | What the lane asked your shop, and what it offered |

## products

| Request | Who | What |
|---|---|---|
| `GET /products` | signed in | Search the catalogue |
| `GET /products/store` | signed in | What a lane can supply now. Shows price, never stock |
| `GET /products/barcode/:code` | signed in | Look up a barcode |

## inventory

| Request | Who | What |
|---|---|---|
| `GET /inventory/:shopId` | shopkeeper | Your own stock |
| `POST /inventory/:shopId` | shopkeeper | Stock a product *(idempotent)* |
| `PATCH /inventory/items/:id` | shopkeeper | Edit price, alert level or aliases |
| `DELETE /inventory/items/:id` | shopkeeper | Stop selling a product |
| `POST /inventory/items/:id/adjust` | shopkeeper | Add or remove stock *(idempotent)* |
| `GET /inventory/:shopId/movements` | shopkeeper | Stock history |
| `POST /inventory/:shopId/bill/parse` | shopkeeper | Read a spoken or typed counter sale. Changes nothing *(60/min)* |
| `POST /inventory/:shopId/bill` | shopkeeper | Apply a confirmed counter sale *(idempotent)* |

## orders

| Request | Who | What |
|---|---|---|
| `POST /orders/parse` | signed in | Read a message into a draft basket *(40/min)* |
| `POST /orders` | signed in | Place an order *(idempotent)* *(30/min)* |
| `GET /orders` | signed in | Orders you are allowed to see |
| `GET /orders/:id` | signed in | One order |
| `POST /orders/:id/cancel` | signed in | Cancel before pickup |
| `POST /orders/:id/resolve` | signed in | Drop or reduce lines the lane cannot supply |
| `POST /orders/:id/priority` | shopkeeper | Raise lateness cost, 1 to 3 |
| `POST /orders/:id/pay` | signed in | Make a UPI link to the shop |
| `POST /orders/:id/paid` | signed in | Customer says they paid |
| `POST /orders/:id/payment-received` | shopkeeper | Shop confirms the money arrived |
| `POST /orders/:id/dispute` | signed in | Dispute a delivery |

## dispatch

| Request | Who | What |
|---|---|---|
| `POST /dispatch/benchmark` | lane_admin, platform_admin | Run the solvers on synthetic lanes, on this server *(6/min)* |
| `GET /dispatch/benchmarks` | signed in | Past benchmark runs |
| `GET /dispatch/plans/:id` | signed in | One plan, with the solver comparison |
| `POST /dispatch/:laneId/run` | signed in | Optimise all waiting orders (lane admin) *(20/min)* |
| `GET /dispatch/:laneId/plans` | signed in | Plan history |
| `GET /dispatch/:laneId/current` | signed in | Trips under way or waiting |

## riders

| Request | Who | What |
|---|---|---|
| `POST /riders` | rider | Create or update your rider profile |
| `POST /riders/me/availability` | rider | Go on or off duty |
| `POST /riders/me/location` | rider | Share location during a trip *(60/min)* |
| `GET /riders/me/trips` | rider | Your trips |
| `GET /riders/me/stats` | rider | Your delivery record |

## delivery

| Request | Who | What |
|---|---|---|
| `POST /delivery/:assignmentId/start` | rider | Start a trip |
| `POST /delivery/stops/:stopId/pickup` | rider | Confirm a pickup *(idempotent)* |
| `POST /delivery/stops/:stopId/complete` | rider | Deliver, with a signed ASLI proof *(idempotent)* |

## proofs

| Request | Who | What |
|---|---|---|
| `GET /proofs` | signed in | Proofs you may see |
| `GET /proofs/:id` | signed in | One proof, re-verified now |
| `GET /proofs/:id/verify` | public | Public verification, behind the QR code *(60/min)* |
| `POST /proofs/:id/photo` | rider | Share the original photo. Accepted only if it matches the signed fingerprint *(20/min)* |
| `GET /proofs/:id/photo` | signed in | The shared photo, for people on this order |
| `POST /proofs/disputes/:id/resolve` | shopkeeper | Close a dispute |

## ledger

| Request | Who | What |
|---|---|---|
| `GET /ledger` | shopkeeper | Entries that involve your shops |
| `GET /ledger/balances` | shopkeeper | Your balance with each neighbour |
| `GET /ledger/verify` | shopkeeper | Re-check the lane's whole hash chain |
| `POST /ledger/:id/sign` | shopkeeper | Sign an entry with your device key |
| `POST /ledger/:id/dispute` | shopkeeper | Dispute an entry. The record is kept |

## settlements

| Request | Who | What |
|---|---|---|
| `POST /settlements/run` | signed in | Net confirmed entries now (lane admin) |
| `GET /settlements` | shopkeeper | Settlements that involve your shops |
| `POST /settlements/:id/intent` | shopkeeper | Make a UPI link to the other shop |
| `POST /settlements/:id/paid` | shopkeeper | Payer records the UPI reference |
| `POST /settlements/:id/confirm` | shopkeeper | Payee confirms the money arrived, or says it did not |

## ai

| Request | Who | What |
|---|---|---|
| `POST /ai/chat` | signed in | Ask Munshi *(20/min)* |
| `POST /ai/tools/:id/confirm` | signed in | Run a change Munshi suggested |
| `GET /ai/conversations` | signed in | Your conversations |
| `GET /ai/conversations/:id` | signed in | One conversation, with its tool trace |

## analytics

| Request | Who | What |
|---|---|---|
| `GET /analytics/overview` | signed in | Headline numbers for a lane |
| `GET /analytics/series` | signed in | Orders over time |
| `GET /analytics/breakdown` | signed in | Shops, riders, demand, solver, AI and offline activity |
| `GET /analytics/lanes` | signed in | Compare your lanes |
| `GET /analytics/api` | platform_admin | Measured API latency |

## sync

| Request | Who | What |
|---|---|---|
| `POST /sync/push` | signed in | Apply commands queued offline, in order |
| `GET /sync/pull` | signed in | Everything your role needs to work offline |
| `GET /sync/roster` | signed in | The phones and public keys that may take part in this lane offline |
| `POST /sync/lane` | signed in | Hand over what a lane did without internet |
| `GET /sync/conflicts` | signed in | Offline changes that need a decision |
| `POST /sync/conflicts/:id/resolve` | signed in | Dismiss a conflict after dealing with it |

## notifications

| Request | Who | What |
|---|---|---|
| `GET /notifications` | signed in | Your notifications |
| `POST /notifications/read` | signed in | Mark all as read |

## plans

| Request | Who | What |
|---|---|---|
| `GET /plans` | public | Subscription plans |
| `GET /plans/shops/:shopId` | shopkeeper | Your shop's plan |
| `POST /plans/shops/:shopId` | shopkeeper | Change plan |
| `PATCH /plans/:code` | platform_admin | Change a plan's price |

## demo

| Request | Who | What |
|---|---|---|
| `POST /demo` | public | Create a private demo lane *(10/min)* |
| `GET /demo/:id` | public | Where the walkthrough is |
| `POST /demo/:id/step` | public | Run the next step with simulated people *(60/min)* |
| `POST /demo/:id/persona` | public | Sign in as someone in the demo lane *(20/min)* |
