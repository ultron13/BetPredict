# BetPredict on Vercel: architecture

**Status (2026-12-10):** deployed at https://betpredict-xi.vercel.app. The static app and
the function work; Redis is not connected yet (`docs/vercel/SETUP.md`). Claims marked
*(to verify on the deployment)* are checked in V-11.

## The shape

```
browser ──► Vercel CDN ──► dist/ (Vite build: index.html, /assets/*)    static, cached
                     └──► /api/*  ──► one Vercel Function: api/index.mjs
                                           │  createHandler() (server/vercel.mjs)
                                           │  buildApp({ runtime: 'vercel' }) (server/build.mjs)
                                           ▼
                                     the same Express 5 app as the server (server/app.mjs)
                                           │
                                           ▼
                                  Redis Cloud (rediss://, iad1; Upstash until 2026-12-17):
                                  slates, accounts, sessions, rate limits, locks, jobs
Vercel Schedules ──POST + Bearer CRON_SECRET──► /api/cron/fetch | settle | summaries
```

- **One function, the whole API.**
  - `vercel.json` rewrites `/api/:path*` to `/api?__path=:path*`.
  - `restoreApiPath()` puts the original path back, so Express sees `/api/...` as it does
    locally. It works whether or not Vercel passes the original path.
  - Every other path rewrites to `/index.html` for the single-page app. Files in `dist/`
    take precedence over rewrites.
- **No local files.** On Vercel, `buildApp` has no `dataDir` or `distDir`.
  - `npm run build:vercel` removes `dist/data`, so the stale JSON snapshots are never
    served.
  - Every read comes from Redis. The function filesystem is read-only apart from `/tmp`.
- **No timers in the function.** The auto-updater and the admin console's in-process
  refresher are off (`AUTO_UPDATE_MINUTES=0`). Vercel Schedules call the cron endpoints
  instead.
- **Jobs run in process.** The fetch, settle and summaries steps are async functions
  (`IN_PROCESS_STEPS`, `server/refresh.mjs`), not child processes. The fetch publishes the
  tickets with AI summaries marked pending, and the summaries step fills them within a
  150 s budget per call. The function limit is 300 s.
- **One Redis client per function instance.** It is a module singleton, and concurrent
  requests share one connect. A Redis that can't be reached fails a request in about
  20 ms (refused) or 10 s (no answer). See `VERCEL_DATABASE.md`.
- **What stays the same as the Docker deployment:** routes, authentication, CSRF guard,
  rate limits shared through Redis, the security headers (Helmet locally; the same
  headers from `vercel.json` for static files), and the data model.

## What differs from the Docker deployment

| | Docker / `npm run server` | Vercel |
|---|---|---|
| Process | one long-lived Node 22 process | functions, reused across requests (Fluid Compute) |
| Scheduled work | auto-updater timer inside the process | Vercel Schedules → `/api/cron/*` |
| AI summaries | written during the fetch | the fetch marks them pending; `/api/cron/summaries` fills them |
| Admin "Refresh now" | runs the refresher | answers 503: a refresher's status is per instance, so it is off |
| `/api/metrics` counters | whole process | **per function instance**: not global totals |
| Static files | Express serves `dist/` | Vercel CDN serves `dist/` |
| Node | 22 (Docker image) | 22: the deployment records `nodeVersion: 22.x` (`engines.node` `>=20.12 <23`) |

## The files that make it

- `api/index.mjs`, `server/vercel.mjs`, `server/build.mjs`: the function entry and the
  shared app builder.
- `vercel.json`: build, rewrites, headers and schedules.
- `.vercelignore`: keeps `.env`, backups, reports and local tooling out of uploads.
- `server/cron.mjs`: the scheduled endpoints.
- `scripts/drop-static-data.mjs`: removes `dist/data` after the build.
