# Database

Postgres, described with Drizzle in [packages/database/src/schema](../packages/database/src/schema). With `DATABASE_URL` set, KiranaQ connects to that server (Neon or any other Postgres). Without it, it uses PGlite, a real Postgres compiled to WebAssembly, stored in `.data/pg`. PGlite allows one process at a time and is for development only.

Neon is the cloud copy. Shops can fill, deliver and prove orders without it; see [OFFLINE.md](OFFLINE.md).

## Rules the schema follows

- Money is whole paise. Quantities are whole thousandths of the selling unit: half a kilo is 500, two packets are 2000.
- Times are UTC. Screens show Indian time.
- Ids are UUIDv7, made by whoever creates the row, so a phone can create records offline.
- Stock has two counts, on hand and held. The database itself refuses a hold larger than the stock (`held_within_stock`).
- History is kept. Stock changes, order statuses, proof checks and ledger entries are added, never rewritten.

## Tables

| Area | Tables |
|---|---|
| Accounts | users, user_profiles, user_roles, sessions, auth_tokens, devices |
| Lanes | lanes, lane_settings, lane_members, lane_invitations, lane_events |
| Shops | shops, shop_locations, shop_business_hours, shop_verifications |
| Catalogue | product_categories, products, product_aliases, barcode_mappings |
| Stock | shop_products, inventory, inventory_movements |
| Orders | orders, order_items, order_envelopes, order_events, order_status_history |
| Find | stock_queries, stock_offers, stock_holds, stock_commits, stock_releases |
| Plan | dispatch_plans, candidate_trips, solver_runs, solver_benchmarks, riders, rider_availability, rider_assignments, route_stops, order_assignments |
| Prove | delivery_proofs, proof_signatures, proof_verification_events, delivery_disputes |
| Settle | ledger_entries, ledger_signatures, shop_balances, settlements, settlement_items, payment_intents |
| Assistant | ai_conversations, ai_messages, ai_tool_calls, ai_usage_logs |
| Sync | sync_events, offline_entries, offline_parts |
| Business | subscription_plans, subscriptions, billing_records |
| System | notifications, audit_logs, idempotency_keys, rate_limits, app_settings |

`order_envelopes` holds what a parser understood before the customer confirmed it. `offline_entries` is the lane's shared log as uploaded by phones, and `offline_parts` holds the private half (address, proof) until the order is complete.

## Changing the schema

```
pnpm db:generate     # writes a new SQL file from the changed schema
pnpm db:migrate      # applies files that have not run yet
```

Every schema change needs a migration. Each file runs once, in its own transaction, and its fingerprint is stored. If a file that already ran was edited, the migration stops with an error, so always add a new file. The embedded database migrates itself on start. A shared one does so only through `pnpm db:migrate` or `AUTO_MIGRATE=1`.

## Seed data

Every start adds the two plans, the categories and a starter catalogue if they are missing. `pnpm db:seed` also adds an invented lane with accounts and a history. Use it on development databases only.

## Clean-up

The regular jobs delete spent rate limits, idempotency keys after 2 days, lane events after 3 days, expired sessions and links after 7 days, and expired demo lanes.
