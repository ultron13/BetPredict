# BetPredict on Vercel: progress

One entry per iteration, newest last (VERCEL.md 20.0.1).

## 2026-12-10, iteration 1: bootstrap

**Item:** bootstrap (20.0.1): branch, the four state files, facts, plan.

**Changes**
- Created the branch `vercel/deploy` from `main` at `11983fa`.
- Added `docs/vercel/FACTS.md`, `PLAN.md` (V-1 to V-16), `OWNER_ACTIONS.md` (OA-1 to OA-6)
  and this file. No application code changed.

**Commands run (read-only on Vercel)**
- `vercel --version`: 68.9.0. `vercel whoami`: `ultron13`.
- `vercel teams ls`: `belo-s-projects`, plan **hobby**.
- `vercel project ls --scope belo-s-projects`: `flashin`, `test-app`, `instant`, `saas`.
  No `betpredict` project; none was created or linked.
- The official Vercel and Upstash docs were read for FACTS (URLs there).

**Findings that shape the plan**
- Hobby functions run for 300 s at most.
- Legacy Cron Jobs on Hobby run once a day at most, ±59 min. **Vercel Schedules** (Beta)
  run on Hobby every 15 min at most with 15 min jitter, in an IANA time zone, up to 5,000
  runs a month. The hourly update and the local-midnight ticket build can therefore stay
  on Vercel (V-6). GitHub Actions is the fallback (OA-3).
- Functions have a read-only filesystem apart from `/tmp` (V-7).
- The docs don't say how a Vite `dist/` sits next to a zero-config Express function. V-1
  settles it by test.
- Two things are not confirmed by the docs: whether Upstash supports EVAL/MULTI, and
  whether the integration's `REDIS_URL` is `rediss://`. Both are checked on the real
  database (V-11).
- `engines.node: ">=20.12"` would resolve to Node 26 on Vercel (V-14).
- The environment variable table in VERCEL.md 20.0.5a matches every name the code reads
  in `server/`, `scripts/` and `src/`. `CRON_SECRET` is still to be added (V-4).

**Baseline `npm run verify`: failed, 4 of 1277 tests**
- The machine's load average was 12 to 14, from processes outside this project (`gjs`,
  `python3.12`, `uvicorn`). Three tests failed again when their files were re-run alone,
  all on time:
  - `ALG-FIT-01` (dixon-coles) took 3.2 s and then 9.6 s against its 2 s limit.
  - `UI-A11Y-01` assistant panel (12 s) and `builder` "starts empty…" (43 s) hit their
    timeouts. Both were already recorded as flaky under load in `docs/ralph/PROGRESS.md`.
  - `builder` "shows more matches" failed only in the full run.
- The tree is identical to `11983fa`, whose GitHub CI run (48479969784) passed all four
  jobs today.
- No test was changed. The gate is **not** counted as green for this iteration: re-run on
  an idle machine before V-1 code lands.

**Commit:** see `git log` (docs only).

**Next:** V-1 (serverless entry point and routing), after a clean `npm run verify`.

## 2026-12-10, iteration 2: V-1 serverless entry point and routing

**Item:** V-1 (done in code). Routing and Express-as-function are checked on the preview
(V-11), because the docs don't state either.

**Changes**
- `server/build.mjs`: `buildApp({ env, root, runtime: 'server' | 'vercel' })`, the one place
  the app is assembled.
  - `server` keeps the refresher, the auto-updater and serving `dist/`.
  - `vercel` has none of them; Vercel's CDN serves `dist/`.
- `server/index.mjs` uses it and behaves as before. Checked by restarting the local API: the
  `auto_update_started` log appears, `/api/health`, `/api/slate`, `/` and `/accumulators`
  return 200, and `/api/admin/refresh` without a sign-in returns 401.
- `server/vercel.mjs` and `api/index.mjs` make up the function.
  - `restoreApiPath()` routes either the rewrite destination (`/api?__path=…`) or the
    original URL, whichever Vercel passes.
  - Invalid settings answer 503 `{"error":"config_invalid"}` with `Cache-Control: no-store`,
    logged once, with no values echoed.
- `vercel.json`:
  - `npm run build` into `dist`;
  - `/api/:path*` goes to the function, and every other path falls back to `/index.html`;
  - the front end gets Helmet's exact security headers; `/assets` is immutable for a year,
    and `/data` gets `no-cache`.
- `.vercelignore`:
  - the CLI uploads `.env` unless told not to (FACTS), so it lists `.env`, `.env.*`
    (keeping `.env.example`), backups, logs, `.claude` and the loop files;
  - `.vercel` is added to `.gitignore`.
- New variable `NODEJS_HELPERS=0` (Vercel's documented switch for its body helpers, so
  Express parses bodies itself). It is added to VERCEL.md 20.0.5a and to V-10's list.
- Tests:
  - `tests/server/vercel-entry.test.mjs` (12): path restore, handler routing, the 503 path,
    no work timers or signal handlers at build or import, and cache-clear wiring.
  - `tests/server/vercel-config.test.mjs` (5): build settings, rewrite patterns, headers
    equal to Helmet's, no `crons`, `.vercelignore` secrets.
  - A deliberate fault (starting the auto-updater inside `buildApp`) failed the test as
    intended; the fault was then removed.

**Finding:** building the app starts 6 timers, all from express-rate-limit's in-memory
store, the B-29 fallback when Redis fails. They are unref'd cleanup intervals with no I/O.
The test allows those and nothing else.

**Commands and results**
- `npx vitest run tests/server/vercel-*.test.mjs`: 17 passed. Coverage of the two new
  files: 100 % statements, 96.4 % branches, 90 % functions.
- `npx eslint …` and `npx tsc -p tsconfig.json`: clean.
- `npm run verify`, three runs, all while other processes kept the load average at 7 to 9:
  1. 5 UI tests failed on timeouts. They passed when re-run alone (70/70).
  2. 1 failed: the known-flaky `UI-A11Y-01` assistant panel. The panel loads on demand,
     and `findByRole` waits 1 s.
  3. On the final code: **green**. 1283 passed and 11 skipped, coverage 98.1 / 92.75 /
     97.85 / 99.16 % (statements / branches / functions / lines), build passed.
- `npm run e2e`: **20 passed**. It ran before the last change, which only added the
  `makeRefresher` injection point and three tests; there was no route or UI change after it.
- `npm run build`: passed.

**Risk noted:** `UI-A11Y-01` (the assistant panel) and the builder picker tests are
time-sensitive under load. They are pre-existing and not changed here. A candidate for the
hardening backlog: wait on the lazy panel with an explicit timeout.

**Commit:** `20f1bcf`.

**Next:** V-2 (prove the auto-updater never starts on Vercel). It is mostly covered already;
the item adds a guard so a missing `AUTO_UPDATE_MINUTES=0` cannot start timers. Then V-3.
