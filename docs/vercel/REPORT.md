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
| Predictions | **VERIFIED** | On production: `/api/cron/fetch` built slate 2026-12-10 (168, later 170 matches, 94 with tips, 66 tickets, USC v Penn State excluded). The **scheduled** settle at 12:35:15 UTC collected 2 final scores (TheSportsDB) and settled Radnički 1923 v FK Partizan 0–0, tip lost. `/api/dates` shows `settled: 1, lost: 1` |
| External integrations | **VERIFIED** | From the production fetch: bettingexpert 224, SoccerVital 56, Sportskeeda 50, SportsMole 42, Statarea 32, all `ok`. football-data.org stats `ok`. OpenRouter wrote 8 AI summaries. The Odds API is `not_configured` (optional key not set) |
| Background jobs | **VERIFIED** | Fetch, settle and summaries run in process inside the function: fetch 25.5 s, settle 1.5–3 s, summaries 164.9 s (budget 150 s + save), all under 300 s. A repeat fetch is skipped as `fresh`. Pending summaries carry over to the next run |
| Scheduled jobs | **VERIFIED** | 4 static Vercel Schedules, `active`, Africa/Johannesburg. On their own on production: settle 10:35, 11:35 and 12:35 UTC `succeeded` (the 12:35 one settled the first match), fetch 11:05 UTC `succeeded`. The two runs before Redis existed failed fast as expected. Wrong or missing token 401, logged without the token. Still to be seen once: the 00:01 build and the 04:15 backup on their own. Paused by the owner on 2026-12-10 and **resumed on 2026-12-11**. A fifth schedule, `summaries-daytime`, was added on 2026-12-12. **Re-checked 2026-12-13 03:30 UTC:** the latest runs of all five (`fetch-hourly`, `settle-hourly`, `summaries-daytime`, `summaries-overnight`, `backup-daily`) `succeeded`; `/api/health` SLOs ok (slate built 22 min, settle 49 min, backup 73 min earlier); `POST /api/cron/fetch` without the token 401 |
| Secrets | **VERIFIED** | 5 Sensitive secrets per environment, piped, never printed or committed. Validated against the app's config rules. `REDIS_URL` set by the integration. A probe token was found 0 times in the logs. `.env`, `.env.local` and `.vercel` are git-ignored, and `.vercelignore` keeps `.env*` out of uploads |
| CI/CD | **VERIFIED** | GitHub Actions `CI` on `vercel/deploy` (pushed at the owner's request): latest run 48551521260 green on `c05bc90` (verify 1m52s, e2e 52s, secrets 11s, image 46s). Two earlier runs failed and were fixed, not loosened: the secrets scan on a fake V-4 test token (exact value allowed, `beaf06e`), and the production dependency audit on a high-severity `zod` that `@vercel/blob` pulled in (patched by an override, `c05bc90`). Vercel builds verified (`npm run build:vercel`, Node 22.x). Since 2026-12-10 the repo is connected and `main` is protected: changes reach `main` only by PR with these four checks green, and each merge deploys production (PRs #1–#6, latest `7b16c42`, CI green). Other branches make no deployment (`git.deploymentEnabled`). Before that, deploys were CLI-only |
| HTTPS | **VERIFIED** | `http://` 308 to `https://`. Certificate valid; HTTP/2. HSTS `max-age=31536000; includeSubDomains`. Secure cookies |
| Monitoring | **VERIFIED** | `vercel logs` carries the app's JSON lines with request path, ID and level. `vercel schedules executions list` shows run results. `/api/health` reports Redis. Documented in `docs/VERCEL_OPERATIONS.md` |
| Recovery | **VERIFIED** | **App:** `npm run vercel:rollback-drill` on production went back to the previous deployment (healthy after 8.6 s) and forward again (healthy by 16.2 s); all four schedules `active` afterwards. **Data:** daily off-site backup to a private Blob store in another provider and region (cdg1); a production backup was fetched and restored identically (24 keys). Procedures in `docs/VERCEL_ROLLBACK.md` and `docs/VERCEL_DATABASE.md` |

All 16 rows are VERIFIED, with evidence in PROGRESS.

## 20.20 delivery report

1. **Vercel workspace:** `belo-s-projects` (Hobby).
2. **Project name:** `betpredict`.
3. **Project ID:** `prj_SfIePtXJr2VbYkf3Q7jRsN2QKLXN`.
4. **Git repository and branch:** `ultron13/BetPredict`, branch `main` (protected; changes
   merge through pull requests with green CI, and each merge deploys production). On
   2026-12-13 production served `main` at `416389e` (PR #60), CI green. `vercel/deploy` is
   fully merged.
5. **Architecture:** Vite static build on the Vercel CDN. All of `/api/*` goes to one Node 22
   function running the same Express app. Redis is the only data store. Jobs run in process,
   called by Vercel Schedules. See `docs/VERCEL_ARCHITECTURE.md`.
6. **Frontend URL:** https://betpredict-xi.vercel.app
7. **Backend:** the same origin, `/api/*` (function `api/index.mjs`, region iad1).
8. **Database:** Redis (the app's only database).
9. **Redis provider:** Upstash for Redis via the Vercel Marketplace, free tier,
   `betpredict-redis`, iad1, connected to production only. Previews use their own Redis
   Cloud database, `betpredict-redis-preview` (free, 30 MB, iad1; V-18).
10. **Background processing:** in-process steps (`IN_PROCESS_STEPS`) under a shared Redis
    lock (6 min). The fetch publishes the tickets with AI summaries pending, and
    `/api/cron/summaries` fills them in 150 s slices.
11. **Schedules:** `fetch-hourly` `1 * * * *`, `settle-hourly` `31 * * * *`,
    `summaries-overnight` `*/15 0-3 * * *` and `backup-daily` `15 4 * * *`, all
    Africa/Johannesburg. Paused by the owner on 2026-12-10, **resumed on 2026-12-11** (all
    `active`; docs/VERCEL_OPERATIONS.md says how to pause them again). That is 2,015 runs in a 31-day month of the 5,000
    allowed. The GitHub Actions fallback is
    switched off.
12. **Environment variables:** complete (`docs/VERCEL_ENVIRONMENT_VARIABLES.md`).
    - Production: 5 secrets, 10 Config values including `APP_URL`, and the integration's
      `REDIS_URL`/`KV_*`.
    - Preview: the same, without `APP_URL`.
    - Unset by choice: `THE_ODDS_API_KEY`, `THESPORTSDB_KEY`.
13. **Build:** `npm run build:vercel` (Vite build, then remove `dist/data`). Succeeded on
    every deployment.
14. **Deployment status:** production Ready on `7b16c42` (the PR #6 merge, deployed by the
    Git connection, 2026-12-10 21:06 UTC); health 200 `redis:true` at 21:34 UTC.
    `vercel/deploy` was fast-forwarded into `main` at the owner's request (`3471bbf`, CI run
    48562044891 green on `main`). The repo was then connected to Vercel
    (2026-12-10): a push to `main` deploys production. Since PR #5, other branches make no
    deployment, and `main` takes changes only through PRs with green CI.
15. **Preview URL:** none, by the owner's decision. The six previews were deleted on
    2026-12-10, and branch pushes make no new ones.
    - **For a preview:** `vercel deploy` from a checkout. It uses the preview database
      `betpredict-redis-preview` and is public (OA-7).
    - **Earlier evidence:** preview health, and the database separation proved on preview
      `betpredict-k80fxrhte-…` before deletion (PROGRESS).
16. **Production URL:** https://betpredict-xi.vercel.app. The owner authorised production
    deploys on 2026-12-10 ("please deploy always for this project").
17. **Smoke tests:** as in the table above. Every check passed except the two not yet
    observable: a settled result, and the midnight build.
18. **Outstanding:**
    - None blocking. Previews' own database (V-18) is done.
    - **To observe once on their own:** tonight's 00:01 build, the 00:00–03:45 summaries,
      and the 04:15 backup. Each has already run by hand on production.
    - **Hobby terms:** whether the Hobby plan's fair-use and commercial-use terms fit this
      app is a question for the owner. Hobby is meant for personal, non-commercial use.
19. **Rollback:** `npm run vercel:rollback-drill` (drilled 2026-12-10), or for real
    `vercel rollback <older deployment URL> --scope belo-s-projects`, then
    `vercel promote` to return. Code only; Redis data is restored separately with
    `npm run redis:dump-restore` (`docs/VERCEL_ROLLBACK.md`).
20. **Costs and limits:** currently $0.
    - **Vercel Hobby:** functions up to 300 s and 2 GB; 5,000 schedule runs per billing
      period (1,984 used by design); schedules have 15-minute jitter. Standard Protection never covers
      the production domain, so production is public by design.
    - **Upstash free:** 250–256 MB of data (today about 1.8 MB), 500K commands a month (not
      yet measured), 10 GB bandwidth, 1 database. Writes are rejected at the size limit
      (no eviction).
    - **Vercel Blob (backups):** 1 GB, 2,000 advanced operations a month on Hobby. The
      backup uses about 54 MB and 93 operations.
    - **OpenRouter:** the free model `nvidia/nemotron-3.5-super-vl:free`.
