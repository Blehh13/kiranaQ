# Deployment

The setup below uses Vercel for the web app and API, Neon for the database and an S3-compatible store for photos. **It has not been run against live Neon, Vercel, storage, Redis, email or Grok accounts.** The server was tested on a local Postgres 17 and as a local production build.

## 1. Database

1. Create a Neon project in a region near your shops, such as Mumbai or Singapore.
2. Copy the **pooled** connection string for `DATABASE_URL`.
3. Create the tables from your computer, with the direct string:

```
DATABASE_URL="postgres://…" pnpm db:migrate
```

In PowerShell: `$env:DATABASE_URL="postgres://…"; pnpm db:migrate`

Run this before each release that adds a migration. Do not run `pnpm db:seed` on a live database.

## 2. Private storage

Create a private bucket (Cloudflare R2, S3 or MinIO) and a key limited to it. `STORAGE_ENDPOINT` includes the bucket name. Vercel's own disk is temporary, so without this step shared photos are lost.

## 3. Web app and API

1. Import the repository in Vercel and set **Root Directory** to `apps/web`. Keep "Include files outside the root directory" on.
2. Choose the function region closest to the database.
3. Add the environment variables:

| Variable | Needed | Value |
|---|---|---|
| `DATABASE_URL` | yes | Neon pooled string |
| `AUTH_SECRET` | yes | `openssl rand -hex 32` |
| `NEXT_PUBLIC_APP_URL` | yes | `https://your-domain`. It is fixed at build time, so redeploy after changing it |
| `CRON_SECRET` | yes | `openssl rand -hex 32` |
| `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | yes | From step 2. `STORAGE_REGION` if your store needs one |
| `RESEND_API_KEY`, `MAIL_FROM` | recommended | Without them nobody can reset a password |
| `GROK_API_KEY`, `GROK_MODEL` | optional | Better order reading and Munshi answers |
| `REDIS_URL` | optional | Faster live updates across instances |
| `DEMO_MODE` | optional | `off` for an installation with real shops |

4. Deploy, then open `/api/health`. It should show `"database":"postgres"`.
5. Register your own account, then run `pnpm admin you@example.com` with the same `DATABASE_URL`.

[.env.example](../.env.example) describes every variable.

## 4. Regular jobs

These jobs retry waiting orders, net the ledger at 22:00 IST, renew plans, send push messages and clean up. Expired stock holds are also cleared whenever a lane is planned or queried.

`apps/web/vercel.json` calls `/api/jobs` once a day, at 22:15 IST. Vercel's free plan allows no more than that, so **waiting orders would not be retried until something else changes in the lane**. For real use, choose one:

- **The worker**, on any machine that stays on: `pnpm worker` with the same `DATABASE_URL` and `CRON_SECRET`. It runs every 30 seconds.
- **Vercel Pro**: change the schedule to `* * * * *`.
- **Any outside scheduler** that calls `GET /api/jobs` each minute with `Authorization: Bearer <CRON_SECRET>`.

Running more than one of these does no harm.

## Your own server instead of Vercel

```
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
pnpm start
```

Put a reverse proxy with HTTPS in front, with response buffering off for `/api/events`. This process runs the regular jobs itself, so no worker is needed. Put the variables in `apps/web/.env.local`.

## Android

See [MOBILE.md](MOBILE.md). Production builds need an `https://` address in `EXPO_PUBLIC_API_URL`.

## After each release

1. `/api/health` answers.
2. Sign in on the web and on a phone.
3. If the demo is on, run it to the end.
4. Place, pack, deliver and settle a test order in a test lane.
5. Search the logs for `"level":"error"`.

To go back, promote the previous deployment in Vercel. Migrations only go forward, so keep each one compatible with the version before it. Neon can restore the database to an earlier point in time.
