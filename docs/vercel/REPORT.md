# BetPredict on Vercel: deployment report

Written 2026-12-10, iteration 16. Evidence for every line is in `docs/vercel/PROGRESS.md`
(iterations 1 to 16) and `docs/vercel/PLAN.md`. No secret, token, password or connection
string appears here.

## 20.19 acceptance

| Requirement | Status | Evidence |
|---|---|---|
| Vercel account | **VERIFIED** | Team `belo-s-projects` (Hobby), read with `vercel teams ls`/`whoami` (iteration 1). Other projects (`flashin`, `test-app`, `instant`, `saas`) untouched; their update dates did not change |
| Project | **VERIFIED** | `betpredict`, created new (iteration 9) and linked once. Every deployment, variable, schedule and the Redis connection belong to it |
| Frontend | **VERIFIED** | `https://betpredict-xi.vercel.app/` 200 app shell. The deep link `/results` 200. `/assets/*` `public, max-age=31536000, immutable`. Stale `/data/*.json` not served |
| Backend | **VERIFIED** | One function (`api/index.mjs`, the same Express app). `/api/live` 200; unknown `/api/*` 404 JSON; served in iad1 |
| APIs | **VERIFIED** | `/api/health` 200 `redis:true`, `/api/dates`, `/api/slate` (168 matches), `/api/auth/*`, `/api/admin/*` (401/403), `/api/cron/*` (401 without the token, 200 with it) |
| Database | **VERIFIED** | Upstash `betpredict-redis` (iad1) over `rediss://` with a password. Health 200. Data survived two production redeploys. Logical dump of production restored identically into a scratch database (iteration 15) |
| Authentication | **VERIFIED** | Throwaway account on production (deleted afterwards): register 201 (`role: user`); without the CSRF header 403; `/me` 200; admin API 403 as a user and 401 signed out; logout 204, then `/me` 401; wrong password 401; right password 200; delete 204, then login 401. Cookie `HttpOnly; Secure; SameSite=Lax` |
| Predictions | **PARTIALLY VERIFIED** | Built on production by `/api/cron/fetch`: slate 2026-12-10, 168 matches, 93 with tips, 66 tickets (USC v Penn State excluded). Settlement **ran** (scheduled and by hand) but found 0 finished matches: none had finished yet. A settled result on Vercel has not been seen |
| External integrations | **VERIFIED** | From the production fetch: bettingexpert 224, SoccerVital 56, Sportskeeda 50, SportsMole 42, Statarea 32, all `ok`. football-data.org stats `ok`. OpenRouter wrote 8 AI summaries. The Odds API is `not_configured` (optional key not set) |
| Background jobs | **VERIFIED** | Fetch, settle and summaries run in process inside the function: fetch 25.5 s, settle 1.5–3 s, summaries 164.9 s (budget 150 s + save), all under 300 s. A repeat fetch is skipped as `fresh`. Pending summaries carry over to the next run |
| Scheduled jobs | **VERIFIED** | 3 static Vercel Schedules, `active`, Africa/Johannesburg. On their own on production: settle 10:35:15 UTC `succeeded` (1.5 s, 200) and fetch 11:05:54 UTC `succeeded`. The two runs before Redis existed failed fast as expected. Wrong or missing token 401, logged without the token. The 00:01 midnight build has not run yet (first one tonight) |
| Secrets | **VERIFIED** | 5 Sensitive secrets per environment, piped, never printed or committed. Validated against the app's config rules. `REDIS_URL` set by the integration. A probe token was found 0 times in the logs. `.env`, `.env.local` and `.vercel` are git-ignored, and `.vercelignore` keeps `.env*` out of uploads |
| CI/CD | **VERIFIED** | GitHub Actions `CI` on `vercel/deploy` (owner asked for the push, 2026-12-10): run 48533087462 green. Its jobs are verify 1m47s, e2e 1m3s, secrets 10s and image 48s. The first run (48532083624) failed the secrets scan on a fake test token from V-4, fixed by allowing that exact value (`.gitleaks.toml`, commit `beaf06e`). Vercel builds verified (`npm run build:vercel`, Node 22.x). Deploys are CLI-only, with no Git connection by design |
| HTTPS | **VERIFIED** | `http://` 308 to `https://`. Certificate valid; HTTP/2. HSTS `max-age=31536000; includeSubDomains`. Secure cookies |
| Monitoring | **VERIFIED** | `vercel logs` carries the app's JSON lines with request path, ID and level. `vercel schedules executions list` shows run results. `/api/health` reports Redis. Documented in `docs/VERCEL_OPERATIONS.md` |
| Recovery | **PARTIALLY VERIFIED** | Rollback procedure documented (`docs/VERCEL_ROLLBACK.md`), with older Ready production deployments available to roll back to. **Not exercised**: `vercel rollback` on production was not run. Data restore drilled (iteration 15). Scheduled backups wait on OA-6 |

14 of 16 rows are VERIFIED. Predictions and Recovery are not, so the completion promise is **not** made.

## 20.20 delivery report

1. **Vercel workspace:** `belo-s-projects` (Hobby).
2. **Project name:** `betpredict`.
3. **Project ID:** `prj_SfIePtXJr2VbYkf3Q7jRsN2QKLXN`.
4. **Git repository and branch:** `ultron13/BetPredict`, branch `vercel/deploy` (not pushed;
   the loop may not push). Latest deployed code is commit `d9ad0c7` (code identical to
   `5e06ac1`) plus the docs since.
5. **Architecture:** Vite static build on the Vercel CDN. All of `/api/*` goes to one Node 22
   function running the same Express app. Redis is the only data store. Jobs run in process,
   called by Vercel Schedules. See `docs/VERCEL_ARCHITECTURE.md`.
6. **Frontend URL:** https://betpredict-xi.vercel.app
7. **Backend:** the same origin, `/api/*` (function `api/index.mjs`, region iad1).
8. **Database:** Redis (the app's only database).
9. **Redis provider:** Upstash for Redis via the Vercel Marketplace, free tier,
   `betpredict-redis`, iad1, connected to production and preview (shared).
10. **Background processing:** in-process steps (`IN_PROCESS_STEPS`) under a shared Redis
    lock (6 min). The fetch publishes the tickets with AI summaries pending, and
    `/api/cron/summaries` fills them in 150 s slices.
11. **Schedules:** `fetch-hourly` `1 * * * *`, `settle-hourly` `31 * * * *` and
    `summaries-overnight` `*/15 0-3 * * *`, all Africa/Johannesburg and `active`. That is
    1,984 runs in a 31-day month of the 5,000 allowed. The GitHub Actions fallback is
    switched off.
12. **Environment variables:** complete (`docs/VERCEL_ENVIRONMENT_VARIABLES.md`).
    - Production: 5 secrets, 10 Config values including `APP_URL`, and the integration's
      `REDIS_URL`/`KV_*`.
    - Preview: the same, without `APP_URL`.
    - Unset by choice: `THE_ODDS_API_KEY`, `THESPORTSDB_KEY`.
13. **Build:** `npm run build:vercel` (Vite build, then remove `dist/data`). Succeeded on
    every deployment.
14. **Deployment status:** production Ready (`betpredict-781rjpj0m-…`, 2026-12-10 10:35
    UTC).
15. **Preview URL:** `https://betpredict-kpjbzaa3a-belo-s-projects.vercel.app`. It was built
    before Redis existed, so its health is `redis:false`; a new preview would get Redis.
    **It is publicly reachable** (see blockers).
16. **Production URL:** https://betpredict-xi.vercel.app. The owner authorised production
    deploys on 2026-12-10 ("please deploy always for this project").
17. **Smoke tests:** as in the table above. Every check passed except the two not yet
    observable: a settled result, and the midnight build.
18. **Outstanding:**
    - **Deployment Protection is off.** At creation it was `all_except_custom_domains`;
      now `ssoProtection` is none. The loop did not change it; the owner decides
      (20.0.7). Preview URLs are therefore public, and previews share the production
      database.
    - **OA-6:** choose backup storage, so the logical dump (`npm run redis:dump`) can be
      scheduled.
    - **App rollback not exercised:** needs the owner's go-ahead to run `vercel rollback`
      on production, then `vercel promote` back.
    - **To observe:** tonight's 00:01 build and 00:00–03:45 summaries, and the first
      settled match.
    - **Hobby terms:** whether the Hobby plan's fair-use and commercial-use terms fit this
      app is a question for the owner (FACTS, open questions). Hobby is meant for
      personal, non-commercial use.
19. **Rollback:** `vercel rollback <older deployment URL> --scope belo-s-projects`, then
    `vercel promote` to return. Code only; Redis data is restored separately with
    `npm run redis:dump-restore` (`docs/VERCEL_ROLLBACK.md`).
20. **Costs and limits:** currently $0.
    - **Vercel Hobby:** functions up to 300 s and 2 GB; 5,000 schedule runs per billing
      period (1,984 used by design); schedules have 15-minute jitter. Standard Protection never covers
      the production domain, so production is public by design.
    - **Upstash free:** 250–256 MB of data (today about 1.8 MB), 500K commands a month (not
      yet measured), 10 GB bandwidth, 1 database. Writes are rejected at the size limit
      (no eviction).
    - **OpenRouter:** the free model `nvidia/nemotron-3.5-super-vl:free`.
