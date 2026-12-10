# BetPredict on Vercel: what is set up, and the one step left

Written 2026-12-10, after the owner asked Claude to suggest and carry out OA-1 (Redis),
OA-2 (secrets) and OA-3 (scheduler), and gave standing approval to deploy this project.

## Done 2026-12-10: you accepted the Upstash terms; `betpredict-redis` is provisioned and production redeployed

The steps below are kept for the record.

### Accepting the Upstash terms

1. Open https://vercel.com/belo-s-projects/~/integrations/accept-terms/upstash?source=cli
   and accept. This is a legal agreement in your name, so Claude cannot do it. Terms:
   https://upstash.com/trust/terms.pdf; privacy: https://upstash.com/trust/privacy.pdf.
2. Tell Claude, or run this yourself:
   ```
   vercel --scope belo-s-projects integration add upstash/upstash-kv --name betpredict-redis \
     --meta primaryRegion=iad1 -e production -e preview --no-env-pull --no-claim
   ```
   Run it **once**. A second run can create a second database.

**Already done (2026-12-10):** you deployed a preview and production yourself
(https://betpredict-xi.vercel.app), and Claude set `APP_URL` for production. Once Redis is
connected, run `vercel deploy --prod --scope belo-s-projects` again (variables apply at
the next deployment). Claude then runs the remaining smoke tests.

## The decisions, and why

| Question | Choice | Why |
|---|---|---|
| Redis (OA-1) | **Upstash for Redis**, Vercel Marketplace, free tier, named `betpredict-redis`, region **iad1** (Washington), connected to production (preview had it until 2026-12-10; previews now have their own Redis Cloud database, see docs/VERCEL_DATABASE.md) | Free: 256 MB and 500K commands a month. Persistence is always on, and eviction is off by default, so slates are not dropped. `iad1` is where the project's functions run, so each command is a short hop. (Cape Town, `cpt1`, would sit near you but far from the functions.) The app's TLS (`rediss://`) and fast-fail handling were built for this (V-8). |
| Local Redis | Unchanged | The database is not connected to "development" and its URL is not pulled, so `npm run dev` keeps using your local Redis. |
| Secrets (OA-2) | Added to production **and** preview as Sensitive (write-only) | Piped from `.env` or freshly generated, never typed, printed or committed. |
| Scheduler (OA-3) | **Vercel Schedules** (already in `vercel.json`) | No extra accounts or repository secrets. Times are in Johannesburg time. About 1,984 runs a month against 5,000 allowed. The GitHub Actions workflow stays switched off as a fallback. |
| First deployment (OA-4a) | **Production** (`vercel deploy --prod`) | Vercel refused a preview: "This project has no deployments yet, and a project's first deployment is assigned to Production." You approved deploying this project. |

## What is stored in the Vercel project `betpredict`

**Secrets** (Sensitive: write-only, can't be read back in Vercel):
- `OPENROUTER_API_KEY` and `FOOTBALL_DATA_API_KEY`: copied from your `.env`.
- `CRON_SECRET` (64 hex characters), `MFA_KEY` (32 bytes, base64) and `METRICS_TOKEN`
  (48 hex characters): generated with `openssl rand`, and checked against the app's own
  config rules (no errors).

**Your copy of the generated secrets:** `/home/belo/.config/betpredict/vercel-secrets.env`
(mode 600, outside the repo).
- You need `CRON_SECRET` to call `/api/cron/*` by hand or to switch on the GitHub fallback.
- You need `METRICS_TOKEN` to read `/api/metrics`.
- Keep `MFA_KEY` safe. If it changes, two-step sign-in set up under the old key stops
  working.
- Preview and production use the same values because they share one database.

**Not set:** `THE_ODDS_API_KEY` and `THESPORTSDB_KEY`. Both are optional and not in your
`.env`.

**Settings** (Config, production and preview):

| Name | Value |
|---|---|
| `AUTO_UPDATE_MINUTES` | `0` |
| `TRUST_PROXY` | `1` |
| `SECURE_COOKIES` | `1` |
| `SLATE_TZ` | `Africa/Johannesburg` |
| `NODEJS_HELPERS` | `0` |
| `OPENROUTER_MODEL` | `nvidia/nemotron-3.5-super-vl:free` |
| `RATE_LIMIT_PER_MIN` | `120` |
| `ASSISTANT_RATE_PER_MIN` | `10` |
| `ACCA_AI_MAX` | `11` |

**Set by the Redis integration** once it is installed: `REDIS_URL` (and `KV_*`).

**Set after the first deployment:** `APP_URL`.

## Things to know

- **Previews have their own database** (since 2026-12-10, V-18): Redis Cloud
  `betpredict-redis-preview`. Tests on a preview never touch production data.
- **Production is public at `betpredict.vercel.app`.** Vercel Authentication protects
  previews and deployment URLs, but not the production domain.
- **The project has no GitHub connection.** Pushing deploys nothing; deployments happen
  only from this folder with the CLI.
- **Schedules start Active on production** once it is deployed. Previews' start Inactive.

## Checking it yourself

```
vercel env ls --scope belo-s-projects                    # names only
vercel integration installations --scope belo-s-projects
vercel logs <deployment-url>
```
