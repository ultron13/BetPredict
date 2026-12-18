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

## 2026-12-10, iteration 3: V-2 and V-3 (auto-updater off; refresh steps in process)

**Items:** V-2 and V-3, both in the refresh code. V-2 was nearly proven by V-1 and needed
only an explicit test.

**Changes**
- `server/refresh.mjs`:
  - A step can be a function that runs in process. An error, or a non-Error throw, becomes
    a failed step with its message. Steps given as arguments still spawn a child process.
  - `IN_PROCESS_STEPS` imports `fetch-predictions.mjs` and `settle.mjs` on first use and
    calls their `run()`.
- `scripts/fetch-predictions.mjs`: `run({ close, requireSave })`. Both default to the old
  behaviour.
- **Finding 1:** both scripts quit the shared Redis client at the end. Inside the API process
  that would cut off concurrent requests on the same instance. The in-process steps pass a
  no-op close; settle already took `store.closeStore`.
- **Finding 2:** fetch logged a failed Redis save as a warning and finished "successfully".
  In process, `requireSave: true` makes it fail with `slate <date> not saved: <reason>`.
- On Vercel the admin "Refresh now" still answers 503. Its status is per instance, and
  background work after the response is not guaranteed. V-4 wires the steps to the
  scheduled endpoints with Redis job records.
- Tests:
  - `tests/server/refresh-in-process.test.mjs` (7): order with no spawn, a failure stops
    the run, a non-Error throw, one run at a time, container steps still spawn, both
    in-process steps keep the client open, and fetch fails without a save.
  - `pipeline.test.mjs`: the real `run()` rejects with `requireSave` when the save fails,
    and calls the injected close once.
  - `vercel-entry.test.mjs`: V-2, no auto-updater on Vercel for `AUTO_UPDATE_MINUTES` 60,
    15 or unset.

**Commands and results**
- Targeted: `vitest run` on the two new or changed server test files gave 20 passed;
  `pipeline.test.mjs` with the in-process file gave 45 passed. `eslint` and `tsc` were
  clean.
- `npm run verify`: **green**. 1291 passed and 11 skipped, coverage 98.1 / 92.76 / 97.86 /
  99.16 %, build passed. The load average was about 7.
- `npm run e2e`: **20 passed**.

**Commit:** `c4cff71`.

**Next:** V-4, the protected, idempotent scheduled endpoints, with `CRON_SECRET` in config.

## 2026-12-10, iteration 4: V-4 protected, idempotent scheduled endpoints

**Item:** V-4.

**Measured first:** the last 60 `fetch` job records in the local Redis, read-only: median
41.9 s, maximum 220.3 s (AI summaries included). Against Hobby's 300 s limit, each call runs
one step.

**Changes**
- `server/cron.mjs`: `POST /api/cron/fetch` and `POST /api/cron/settle`.
  - The token check is `Authorization: Bearer <CRON_SECRET>`: SHA-256 digests compared with
    `timingSafeEqual`. It answers 401, logged without the token, or 503 when no secret is
    set.
  - The shared `refresh` lock has a 6-minute TTL; an overlapping call is skipped as `locked`.
  - Fetch is skipped while the newest slate is under 45 minutes old. It runs on a new local
    day, which is the midnight ticket build, and when there is no slate at all.
  - Each run writes a `cron:<task>` job record. A failed step answers 500 with its error,
    and the job is recorded as `error`. A failure to write the job record does not stop the
    run.
- `server/app.mjs` mounts `/api/cron` before the CSRF guard when given a `cron` option.
- `server/build.mjs`:
  - On Vercel the cron steps run in process (V-3) through their own refresher, which the
    admin console never gets.
  - The container route reuses its spawning refresher.
- `server/config.mjs`: `CRON_SECRET` must be at least 16 characters with no whitespace. The
  error never echoes the value.
- `server/refresh.mjs`: the `steps` option is typed as spawn arguments or functions (a type
  check fix).
- Documented in `.env.example` and README (settings table, API table).
- `tests/server/cron.test.mjs` (16): token matching, no route without the option, 503, 401
  with nothing logged, no CSRF header needed, `no-store`, unknown task and GET give 404,
  stale fetch runs and records, fresh fetch skipped, new day runs, no slate runs,
  overlapping calls (one runs), failed step gives 500 and a recorded error, throwing runner
  or store frees the lock, the job-record failure path, `stepRunner`, the setting
  validation, and both runtimes mount the routes.

**Checks**
- Local API restarted on the new code. `auto_update_started` was logged.
  `POST /api/cron/fetch` and `/settle` answered 503 `cron_unavailable` (no `CRON_SECRET` in
  `.env`), and `/api/slate` answered 200.
- `npm run verify`: **green**. 1307 passed and 11 skipped, coverage 98.09 / 92.78 / 97.68 /
  99.17 %, build passed.
- `npm run e2e`: **20 passed**.

**Known gap:** on Vercel, `cron/fetch` still fails until V-7, because the fetch writes
`public/data` before saving to Redis. The AI summaries still run inside the fetch until V-5.

**Commit:** `6765de7`.

**Next:** V-7 (no disk writes on Vercel), so the scheduled fetch can work there. Then V-5.

## 2026-12-10, iteration 5: V-7 no disk writes on Vercel; data from Redis

**Item:** V-7.

**Changes**
- `scripts/fetch-predictions.mjs`:
  - `out: null` skips the snapshot `predictions.json`, the `upcoming/` folder and its
    pruning.
  - `saveNextDay({ file: null })` writes Redis only.
- `scripts/settle.mjs`: `dataDir: null` skips `materialise`.
- `server/refresh.mjs`: `IN_PROCESS_STEPS` passes `out: null` and `dataDir: null`.
- `scripts/drop-static-data.mjs` and `npm run build:vercel` (`vite build` plus removing
  `dist/data`).
  - `vercel.json` builds with it.
  - Its unused `/data` cache-header rule is removed.
  - The container route's `npm run build` is unchanged.
- **Finding:** Vite copies the committed `public/data` snapshot into `dist/`. On Vercel the
  front end's static fallback could therefore have shown an old slate as current when the API
  failed. Without the files, the fallback gets HTML, which `fetchJson` rejects, so the page
  shows an error instead.
- The stale notice already follows the served slate's own date (from Redis through the API),
  so no UI change was needed.
- Tests:
  - `drop-static-data.test.mjs` (2).
  - `pipeline.test.mjs`: fetch with `out: null` saves to Redis and leaves the folder
    unchanged; settle with `dataDir: null` settles and saves (a path built from null would
    throw).
  - `refresh-in-process.test.mjs`: both nulls are passed.
  - `vercel-config.test.mjs`: the build command.

**Commands and results**
- `npm run build:vercel`: built. `ls dist` showed `assets favicon.svg index.html`, with no
  `data`. Then `npm run build` restored `dist/data` for the local server.
- Targeted tests: 53 passed. `docs.test.mjs`: 61 passed. `eslint` and `tsc` were clean.
- `npm run verify`: **green**. 1310 passed and 11 skipped, coverage 98.09 / 92.79 / 97.68 /
  99.17 %, build passed.
- `npm run e2e`: **20 passed**.

**State:** on Vercel, `cron/fetch` and `cron/settle` now need nothing from the filesystem.
Fetch still includes the AI summaries (up to 220 s locally), which V-5 splits out.

**Commit:** `c609c81`.

**Next:** V-5, AI summaries in resumable batches.

## 2026-12-10, iteration 6: V-5 AI summaries in resumable batches

**Item:** V-5.

**Changes**
- `scripts/lib/acca-ai.mjs`:
  - `deadline`/`now` options. A summary starts only before the deadline; the others are left
    `aiPending` with no text.
  - New status `pending` with a `pending` count, ranked above partial and error so the work
    is resumed.
- `scripts/fetch-predictions.mjs`:
  - `deferSummaries` publishes new tickets without calling the model (deadline 0) and does
    not fill in missing ones.
  - New `fillSummaries()` with `SUMMARY_BUDGET_MS` = 150 s.
  - The container fetch now also resumes `pending` summaries.
- `server/refresh.mjs`: the in-process fetch defers summaries, and there is a new in-process
  `summaries` step.
- `server/cron.mjs`, `app.mjs`, `build.mjs`: a `tasks` list. Vercel has `summaries`; the
  container route does not (404).
- `src/pages/Accumulators.jsx`: a pending ticket says its summary is still being written.
- README: `/api/cron/summaries` added.
- Tests:
  - `accumulators.test.mjs` (+3): deadline then resume, deadline 0, pending with errors.
  - `fill-summaries.test.mjs` (5): nothing to do, no key, a budgeted partial fill with save,
    the budget arithmetic, failures.
  - `pipeline.test.mjs`: the deferred fetch, in both branches.
  - `refresh-in-process.test.mjs`: `deferSummaries` and the summaries step.
  - `cron.test.mjs` (+2): only Vercel has the task, and it runs under the lock.
  - `ui/accumulators.test.jsx` (+1): the pending message.
- Two of the new tests failed on their first run because of mistakes in the tests:
  - the `accas()` fixture has only 2 built tickets, too few to test a deadline that stops
    after 2;
  - the page does not show the first built ticket by default.
  Both setups were corrected; the code did not change.

**Commands and results**
- Targeted tests: 122, then 52, then 39 passed. `eslint` and `tsc` were clean.
- `npm run verify`: **green**. 1322 passed and 11 skipped, coverage 98.09 / 92.81 / 97.69 /
  99.17 %, build passed.
- `npm run e2e`: **20 passed**.

**Commit:** `a1ccd4a`.

**Next:** V-6, the schedules in `vercel.json` (fetch, settle, summaries, the midnight build)
and the run count against 5,000 a month, plus the switched-off GitHub Actions fallback.

## 2026-12-10, iteration 7: V-6 schedules

**Item:** V-6. The scheduler choice (OA-3) is still the owner's. Both options are now ready:
Vercel Schedules configured, and the GitHub Actions workflow switched off.

**Changes**
- `vercel.json` `schedules` (Africa/Johannesburg, POST, no `crons`):
  - `fetch-hourly` `1 * * * *`;
  - `settle-hourly` `31 * * * *`;
  - `summaries-overnight` `*/15 0-3 * * *`.
  - 1,984 runs in a 31-day month, under 5,000.
- `.github/workflows/schedule.yml`:
  - manual runs only (`workflow_dispatch` with a task choice); the `schedule:` block is
    commented, with UTC equivalents;
  - `permissions: {}`, a 6-minute timeout;
  - the token goes in a header file (`umask 077`, removed after use), never on a command
    line or in the log;
  - it fails unless the response is under 400.
- `tests/server/vercel-config.test.mjs` (+7):
  - every schedule calls an existing cron task, in the slate time zone, with only the
    keys Hobby allows;
  - fetch runs 744 times including 00:01, and settle at :31;
  - no gap shorter than 15 minutes;
  - summaries only in hours 0 to 3;
  - the monthly total;
  - the workflow is switched off, and the secret is handled as above.
  - A first version of the secret check flagged the error message that names
    `CRON_SECRET`. It was narrowed to `echo`/`cat` lines that expand `$CRON_SECRET`, and it
    was shown still to catch `echo "$CRON_SECRET"`.
- OWNER_ACTIONS OA-3: the configured times and how to switch schedulers.

**Commands and results**
- `vitest run tests/server/vercel-config.test.mjs`: 12 passed.
- The workflow parses as YAML: trigger `workflow_dispatch`, `permissions: {}`, timeout 6.
  This used the `js-yaml` already in `node_modules` for the check only; nothing was added.
- `npm run verify`: **green**. 1329 passed and 11 skipped, coverage 98.09 / 92.81 / 97.69 /
  99.17 %, build passed.
- `npm run e2e`: not run. No UI, route or server code changed (configuration, a workflow
  and tests only).

**Commit:** `f6e935d`.

**Next:** V-8, Redis client timeouts and readiness (a dead or slow cloud Redis must not hang
a function). After that, V-10 links the `betpredict` project and sets the non-secret preview
values.

## 2026-12-10, iteration 8: V-8 Redis connect limits and readiness

**Item:** V-8.

**Measured first:** `REDIS_URL` set to a closed port; `getClient()` rejected after
**39,100 ms** ("giving up reconnecting").

**Changes**
- `scripts/lib/store.mjs`:
  - `clientOptions(url, state)` with `FIRST_CONNECT_RETRIES` = 1 before the first successful
    connect, and `RECONNECT_RETRIES` = 21 after (unchanged behaviour). node-redis passes 0
    after the first failure (`socket.js`: `retries++`), so the comparison is `>=`.
  - A client whose first connect failed is disconnected, guarded so the caller always sees
    the original error.
- `tests/scripts/store-connect.test.mjs` (5): options, first-connect limit, reconnect
  schedule, `rediss://` gives TLS, and the real closed-port connect rejects in under 1 s
  twice in a row.
- On the first full run, 2 existing tests in `store.test.mjs` failed on my change:
  - the retry count had moved by one for connected clients, so the constant was set to 21
    to keep the old schedule;
  - the test's fake client has no `disconnect`, so the clean-up now catches synchronous
    throws.
  Both tests were left unchanged.

**Measured after:** a closed port rejects in 20 to 24 ms. A host that never answers
(10.255.255.1) rejects in 10,028 ms, which is 2 × 5 s; before the retry fix it was 15,229 ms
(3 attempts). The local Redis still connects (`ping`: true).

**Commands and results**
- `npm run verify`: **green**. 1334 passed and 11 skipped, coverage 98.11 / 92.81 / 97.72 /
  99.17 %, build passed. The first run was red on the two `store.test.mjs` tests above;
  fixed in code.
- `npm run e2e`: **20 passed**.
- Real Redis on database 15 (`REDIS_TEST_URL=redis://127.0.0.1:6379/15`, three integration
  files):
  - one at a time (`--no-file-parallelism`): **11 passed**;
  - in parallel: `rate-store` "later hits do not extend the window" fails 4 times out of 4,
    **also with the original `store.mjs`** (a pre-existing race with `db-redis`'s
    `flushDb()`; see PLAN V-8).
- Local API restarted on the new code: `/api/health` gives `{"status":"ok","redis":true}`.

**Commit:** `f82110a`.

**Next:** V-10, creating and linking the `betpredict` project (the one link 20.0.2
allows) and setting the non-secret preview values. V-9 is checked on the preview.

## 2026-12-10, iteration 9: V-10 the `betpredict` project, link and preview values

**Item:** V-10. Uses the single project link 20.0.2 allows.

**Done**
- `vercel project ls` showed no `betpredict`, then
  `vercel project create betpredict --scope belo-s-projects` succeeded.
- Read back through the API: no Git link, Node 26.x, 0 deployments, Standard Protection
  (`all_except_custom_domains`).
- `vercel link --yes --project betpredict --scope belo-s-projects`:
  - wrote `.vercel/project.json` and `.env.local` (an OIDC token, not read);
  - added `.env*` to `.gitignore`, narrowed here to `.env.local`.
  `.vercel`, `.env` and `.env.local` are all confirmed ignored (`git check-ignore`).
- `vercel env add NAME preview --no-sensitive --yes`, with each value piped on stdin. Nine
  values; `vercel env ls preview` lists them as Config. A pull to the scratchpad, grepping
  only these names, confirmed the values; the file was deleted.
- The code's env names (`server/`, `scripts/`, `api/`) match the 20.0.5a table exactly.
- `flashin`, `test-app`, `instant` and `saas` show their old update dates, so they were not
  touched.

**Found:** the first deployment of a new project is production by default, and whether
`--environment preview` overrides that is undocumented. Owner action OA-4a was added;
V-11 cannot start until it is answered, as well as OA-1 and OA-2.

**Commands and results**
- `npm run verify`: **green**. 1334 passed and 11 skipped, coverage 98.1 / 92.81 / 97.69 / 99.17 %, build passed.
- `npm run e2e`: not run. No UI or route changed.

**Commit:** `a9d092e`.

**Next:** what is not blocked. V-14 pins Node to 22.x in `package.json` `engines` (code
only, no deployment). Then V-13 docs and V-15 monitoring, as far as they can go without a
deployment.

## 2026-12-10, iteration 10: V-14 Node version

**Item:** V-14.

**Change:** `package.json` `engines.node` goes from `">=20.12"` (Node 26 on Vercel) to
`">=20.12 <23"` (Node 22 on Vercel; local 20.12+ kept). The lockfile is synced, and the
README states the range.

**Test:** `tests/server/vercel-config.test.mjs` (+2) failed first with "expected 26 to be
22", then passed after the change.

**Commands and results:** `npm run verify` **green**. 1336 passed and 11 skipped, coverage
98.11 / 92.81 / 97.72 / 99.17 %, build passed. e2e not run: no UI or route changed.

## 2026-12-10, owner instructions during iteration 10

The owner wrote, in the session:
- "please deploy always for this project";
- "you suggest and do this the Upstash Redis database (OA-1), the secrets (OA-2) and the
  choice of scheduler (OA-3). and then document it for me".

These are recorded here as the owner's approval for deploying `betpredict` (production
included) and for the loop to carry out OA-1 to OA-3. The loop still does not write
`PRODUCTION_APPROVAL.md`.

**Done**
- **First deployment attempt:** `vercel deploy --environment preview` was refused by
  Vercel (`first_deployment_production`). Nothing was deployed.
- **OA-1:** `vercel integration add upstash/upstash-kv --name betpredict-redis --meta
  primaryRegion=iad1 -e production -e preview --no-env-pull --no-claim` stopped at
  `integration_terms_acceptance_required`. Accepting terms is the owner's; it is
  documented in SETUP.md. The project's function region is `iad1`, read from the API.
- **OA-2:** ten Sensitive variables added, five names in each of production and preview.
  - Two were piped from `.env`.
  - Three were generated with `openssl rand` into `/home/belo/.config/betpredict/vercel-secrets.env`
    (mode 600, outside the repo), then piped.
  - The generated values were checked against `server/config.mjs`: no errors. No value
    was printed or committed.
  - The nine Config values were also added to production.
- **OA-3:** Vercel Schedules (already configured, V-6).
- **SETUP.md:** written for the owner.

**Not done yet:** the production deployment waits for Redis, so the public URL does not
serve an app without a database.

## 2026-12-10, iteration 11: V-13 docs drafted; the owner's first deployments checked

**Item:** V-13, the six `docs/VERCEL_*.md` files. They describe what is built; anything
not yet checked on a deployment is labelled. CLI commands were checked against
`--help`.

**During the iteration** the owner ran `vercel deploy --environment preview` and
`vercel --prod`. Production is https://betpredict-xi.vercel.app, Ready in 17 s. The loop
then:
- ran read-only smoke checks (results in PLAN V-11): everything passes except
  `/api/health`, which is 503 `redis:false` as expected with no Redis yet;
- confirmed Node 22 from the deployment record (V-14 verified);
- set `APP_URL` for production (non-secret, piped);
- updated the docs' status lines.

The Upstash install is still waiting: `vercel integration installations` shows none.

**Commands and results**
- `npm run verify`:
  - first run red: `UI-A11Y-01` "the assistant panel, when open, names every control
    too", at load average 8–9. The file then passed 3 times out of 3 on its own;
  - rerun **green**: 1336 passed and 11 skipped, coverage 98.11 / 92.81 / 97.72 / 99.17 %.
  The test was not changed. It is a known load-sensitive UI test, recorded in an earlier
  iteration.
- No e2e run: only docs changed.

**Next:** when the owner has accepted the Upstash terms, install `betpredict-redis` once,
redeploy production and finish V-11 and V-9. Until then: V-15 monitoring docs, then V-12
groundwork (does the backup script work against a TLS Upstash URL).

## 2026-12-10, iteration 12: V-15 monitoring, checked on production

**Item:** V-15. The Upstash install is still waiting (`installations`: none).

**Done**
- **Calls on production:** one `POST /api/cron/settle` with a probe token got 401, and
  `GET /api/health` got 503 (no Redis).
- **`vercel logs --since 15m`, parsed:**
  - JSON records with `message`, `requestPath`, `requestId` and `level`;
  - `cron_unauthorized` with task and client IP, and the probe token appeared 0 times;
  - the client IP is the caller's public address (`TRUST_PROXY` works; the address is not
    recorded);
  - `request_failed` `redis: unreachable`, `rate_limit_store_fallback`, and `[redis]
    connect ECONNREFUSED 127.0.0.1:6379`.
- `docs/VERCEL_OPERATIONS.md`: Monitoring rewritten from what the logs actually show.
- **New item V-17:** a missing `REDIS_URL` falls back to localhost and gives 500s.

**Commands and results**
- `npm run verify`: **green**. 1336 passed and 11 skipped, coverage 98.1 / 92.81 / 97.69 / 99.17 %. No e2e run: docs only.

**Next:** V-17 (code, no owner action needed), unless the Upstash terms are accepted first,
in which case install Redis, redeploy and finish V-11 and V-9.

## 2026-12-10, iteration 13: V-17 a missing `REDIS_URL` says so; Redis store errors are 503

**Item:** V-17 (details in PLAN).

**Commands and results**
- New tests: 5 failed first, then passed (`app.test.mjs`, `config.test.mjs`: 44 passed).
- First `npm run verify`: **red**. Two `docs.test.mjs` checks failed because the code now
  reads `VERCEL`, which was not documented. Fixed by documenting it; the test was not
  changed.
- `npm run verify` rerun: **green**. 1344 passed and 11 skipped, coverage 98.1 / 92.81 /
  97.69 / 99.17 %.
- `npm run e2e`: **20 passed**.

**During the iteration:** the owner accepted the Upstash terms. Next: install
`betpredict-redis` once, redeploy, and finish V-11 and V-9.

**Later in iteration 13 (after the owner accepted the terms):** Redis was provisioned, the
production redeploy succeeded, health is 200 with `redis:true`, and fetch, repeat fetch,
settle and summaries all ran on production (numbers in PLAN V-11).

The shared rate-limit check is **not** verified. A 125-request burst was the wrong test: it
triggered Vercel's platform challenge on this IP (`403`, `x-vercel-mitigated: challenge`),
which had not lifted 7 minutes later. To be redone gently.

Deployment `betpredict-lwjbrgei5-…` serves code `5e06ac1`. The cron token was sent only
through a header file in the scratchpad, deleted afterwards.

## 2026-12-10, iteration 14: V-9 hardening and V-6 schedules verified on production

**Items:** V-9, plus the live check of V-6.

**Results** (details in PLAN V-6 and V-9)
- **Schedules:** all three `active`. Two early runs failed while Redis was missing. The
  first run after Redis, settle at 10:35:15 UTC, `succeeded` (1.5 s, 200).
- **Rate limit:** sequential requests to an uncached route count down 109 to 104, with no
  fallback or Redis errors from the deployments in use. The Redis errors in the logs all
  came from the first, Redis-less deployment, still called on its own URL.
- The Vercel platform challenge from iteration 13 had lifted by 10:36 UTC.
- The owner made a production deployment at 10:35 UTC (`betpredict-781rjpj0m-…`, commit
  `d9ad0c7`, the same code plus docs). After it, `/api/health` is 200 `redis:true` and the
  slate is still there.

**Commands and results:** read-only checks against production, plus docs.
`npm run verify` was not run: no code changed (last green at `5e06ac1`).

**Next:** V-12, cloud backups and a restore drill. It needs OA-6 (backup storage). First
check whether the backup script can work against Upstash. Then V-16, the final report.

## 2026-12-10, iteration 15: V-12 logical backup and a restore drill

**Item:** V-12. The scheduling part is blocked on OA-6 (backup destination); the
recommendation is in OWNER_ACTIONS.

**Done**
- **Why:** `scripts/redis-backup.sh` relies on `docker exec` and BGSAVE, neither of which
  exists on Upstash.
- **`scripts/redis-dump.mjs`:**
  - `dumpRedis` is read-only for the source;
  - `writeDump`/`readDump` use NDJSON plus a `.sha256`, mode 600;
  - `restoreRedis` refuses a non-empty target without `--replace`;
  - `checkRestoreTarget` refuses non-private hosts without `--allow-remote`, and never
    echoes the password.
  - npm scripts `redis:dump` and `redis:dump-restore`.
- **Tests:** `tests/scripts/redis-dump.test.mjs` (11) and
  `tests/scripts/redis-dump-redis.integration.test.mjs` (1, real Redis on database 15). I
  wrote the tests before the code but did not run them to see them fail first. All
  passed at the first run.
- **Drill:**
  - production `REDIS_URL` pulled into a variable (file deleted, never printed);
  - dump: 15 keys, 1,770,759 bytes, 11,902 ms;
  - restore into an empty local database 14: 333 ms;
  - re-read: identical keys, types (13 string, 2 zset) and values, TTLs within 10
    minutes;
  - refusals checked (non-empty target, remote host).
  - Clean-up: database 14 cleared (0 keys) and the dump deleted. A first clean-up attempt
    used `redis-cli`, which is not installed here; it was redone with the Node client.
- **Docs:** `docs/VERCEL_DATABASE.md` (backups and drill), `docs/VERCEL_ROLLBACK.md`, and
  the README (the docs test checks every `npm run` the README names exists).

**Commands and results**
- Integration round trip (database 15): 1 passed.
- `npm run verify`: **green**. 1355 passed and 12 skipped, coverage 98.08 / 92.77 / 97.73
  / 99.16 %. `redis-dump.mjs`: 95.45 % statements, 87.67 % branches.
- No e2e run: no UI or route changed.

**Next:** V-16, the final report and acceptance table. Then, if every remaining item is
blocked on the owner (OA-6), write `docs/vercel/REPORT.md` and stop each iteration.

## 2026-12-10, iteration 16: V-16 report, with the last live checks

**Item:** V-16. `docs/vercel/REPORT.md` written in the 20.20 layout, with the 20.19 table.

**Live checks this iteration (production)**
- **Authentication:** a throwaway account `vercel-smoke-<random>@example.com`, with a
  random password never printed, deleted at the end.
  - register without CSRF 403; register 201 `role:user`; `/me` 200;
  - `/api/admin/users` 403 as a user, 401 signed out;
  - logout 204, then `/me` 401;
  - wrong password 401; right password 200;
  - `DELETE /me` 204, then login 401.
  - The cookie jar was deleted.
- **Cookie:** `HttpOnly; Secure; SameSite=Lax` (read from the logout's `Set-Cookie`). A
  first parse of the cookie jar missed `#HttpOnly_` lines, so it was re-read from the
  header.
- **HTTPS:** `http://` 308 to `https://`; TLS verify result 0; HTTP/2.
- **Integrations:** the production slate's `ingest` shows five providers `ok` (224, 56,
  50, 42, 32), `statsMeta` football-data.org `ok`, OpenRouter 8 summaries, oddsapi
  `not_configured`.
- **Preview:**
  - **anonymous 200 with the app;** `ssoProtection` now reads none (it was
    `all_except_custom_domains` at creation);
  - the preview's health is `redis:false` (built before Redis).
  - Recorded as OA-7. The loop did not change protection.

**Status:** 13 rows VERIFIED, 3 PARTIALLY VERIFIED (Predictions, CI/CD, Recovery). The
completion promise is not made. New owner items: OA-7 (protection), OA-8 (rollback drill),
OA-9 (push for CI).

**Commands and results:** docs only; no `npm run verify` (no code changed since the last
green run, iteration 15).

**Next:** after tonight (00:01 build, summaries, and settled matches), re-check the
Predictions and Scheduled jobs rows. Everything else left is the owner's (OA-6 to OA-9).

## 2026-12-10, iterations 17 to 19: waiting, then the scheduled fetch, the push and CI

- **Iterations 17 and 18:** everything left was blocked on time or the owner, so no
  changes were made.
- **Scheduled fetch:** the 11:01 local-hour fetch fired at 11:05:54 UTC and **succeeded**
  (`vercel schedules executions list fetch-hourly`). Both hourly schedules have now run on
  their own.
- **OA-9:** the owner wrote "do this as well OA-9: push vercel/deploy so GitHub's CI runs
  on it".
  - Before pushing: the branch diff against `origin/main` touches no `.env`, `.vercel`,
    `public/data`, `.claude`, `RALPH_LP.md` or `VERCEL.md`, and holds no secret
    patterns. `.env.example` is the empty template.
  - `git push -u origin vercel/deploy`.
- **CI run 48532083624: red.** Job `secrets`: gitleaks found 1 leak. Run locally with
  `--redact --verbose`, it is rule `generic-api-key` on `tests/server/cron.test.mjs:14`,
  the fake token `cron-secret-0123456789abcdef` (V-4, commit 6765de7).
  - The value is in history, so changing the test cannot clear it, and history is not
    rewritten.
  - Fixed by allowing that exact value in `.gitleaks.toml`, as the existing sentinel
    entry does; no rule was disabled. A local git-mode scan then found no leaks in 181
    commits. (A `dir`-mode scan, which reads `node_modules` and `.env`, is not what CI
    runs; its redacted output was not used.)
- **CI run 48533087462: green.** verify 1m47s, e2e 1m3s, secrets 10s, image 48s.
- **REPORT:** CI/CD is now VERIFIED, and the Scheduled jobs evidence is updated. 14 of 16
  rows are VERIFIED.

**Left:**
- **Predictions:** the first settled match, after today's games.
- **Recovery:** the rollback drill (OA-8) and backup storage (OA-6).
- **Tonight:** the 00:01 build.
- **The owner's decision:** OA-7 (protection).

## 2026-12-10, iteration 20: OA-7 decided; settlement waits for the first full-time

- **OA-7:** the owner decided to keep Deployment Protection off ("as we want the public to
  be view website, all users should be able to access the app"). Recorded in
  OWNER_ACTIONS and REPORT; it is no longer an outstanding item.
- **Scheduled settle** at 11:35:15 UTC `succeeded`: all four score sources answered, with 0
  final scores collected and 0 settled. The fetch at 11:05 added one match (169).
- **Kickoffs are UTC:** the first tipped football match is 11:30 UTC (full-time about
  13:20); the Europa and Conference League games run 17:45 to 19:45 UTC. The first
  settled result can appear at the 13:31 UTC (15:31 local) settle at the earliest, so
  the Predictions row stays PARTIALLY VERIFIED until then.
- No code changed; nothing to verify.

## 2026-12-10, iteration 21: first settled match; off-site backups and the rollback drill

**Predictions:** this iteration waited in 10-minute steps for the first full-time. The
**scheduled** settle at 12:35:15 UTC collected 2 final scores (TheSportsDB) and settled
Radnički 1923 v FK Partizan (0–0, tip lost). `/api/dates`: `settled 1, lost 1`.

**Owner's message during the iteration:** "suggest a better [way] to manage this Recovery:
OA-8 ... and OA-6 ..., but preferable on a different system and implement it". Done as
follows.

**Backups on a different system (OA-6)**
- **Store:** `vercel blob create-store betpredict-backups --access private --region cdg1`,
  connected to production and development; `BLOB_READ_WRITE_TOKEN` set by the connection.
  The link re-added `.env*` to `.gitignore`, which was narrowed again.
- **Code:**
  - `server/backup.mjs` `runBackup`: dump, upload the `.ndjson` and `.sha256` privately
    (never overwritten), keep the newest 30;
  - `scripts/redis-dump.mjs` gained `serializeDump`/`parseDump`, which the file and Blob
    paths share;
  - a `backup` in-process step and cron task (Vercel only);
  - the `backup-daily` schedule `15 4 * * *`;
  - `scripts/backup-fetch.mjs` (`npm run redis:backup-fetch`);
  - `@vercel/blob` 2.9.0.
  - `BLOB_READ_WRITE_TOKEN` documented in `.env.example`, the README and the VERCEL.md
    table.
- **Tests:** `backup.test.mjs` (4), `backup-fetch.test.mjs` (3), +1 in-process step test,
  and the schedule tests now expect 4 schedules, 2,015 runs and a daily 04:15 backup. The
  new tests failed first (missing module; 3 schedule tests), then passed.
- **Deploy:** production `betpredict-bv0rd35qr-…` (commit `4ba4340`).
  - `POST /api/cron/backup`: 200 in 3 s (1.9 s in the function).
  - The backup was then fetched to the scratchpad (1,808,336 bytes, mode 600), restored
    into an empty local database 14 (24 keys), and re-read identical (families `cache`,
    `job`, `jobs`, `lock`, `rl`, `slate`). Database 14 was cleared and the local copies
    deleted.
- **Hobby Blob limits:** recorded in FACTS. Usage is about 54 MB and 93 advanced operations
  a month.

**Rollback drill (OA-8)**
- `scripts/rollback-drill.mjs` (`npm run vercel:rollback-drill`), with 5 tests. One test
  first failed on a real flaw: a failed promote-back hid the rollback error. It now
  reports both.
- **Run on production:** from `dpl_2WeM…` (current) to `dpl_Dwy6…` (previous). Rollback was
  healthy at 8,566 ms and the promote-back healthy at 16,184 ms, 19 s in all. The alias
  serves `dpl_2WeM…` again, health is 200 `redis:true`, and all four schedules are
  `active`.

**Commands and results**
- `npm run verify`: **green**. 1369 passed and 12 skipped, coverage 98.06 / 92.75 / 97.57
  / 99.15 %.
- No e2e run: no UI or route changed for users (only a new cron task behind the token).

**Acceptance:** all 16 rows of 20.19 are VERIFIED, with the evidence above and in earlier
iterations; see REPORT.

**After the push (still iteration 21):**
- **CI run 48545… on `bcd86bf`: red.** `verify` failed at
  `npm audit --omit=dev --audit-level=high`. The new `@vercel/blob` 2.9.0 → `@vercel/oidc`
  3.8.10 → `@vercel/cli-config` 0.3.1 pins `zod` 4.1.11 (GHSA-mrhx-c7xc-m3w5, high).
- **Fix:** `overrides: { "@vercel/cli-config": { "zod": "^4.6.6" } }`, the range
  cli-config's own latest release (0.5.0) requires. The stale nested lock entry was
  removed and the install rerun.
  - `npm ls zod`: 4.6.7 deduped. Audit: 0 vulnerabilities. The audit gate was not
    changed.
- `npm run verify`: **green**, 1369 passed.
- **Production redeployed** (`betpredict-he58osyyx-…`, `c05bc90`): `/api/cron/backup` 200
  in 2.3 s, so Blob works with the patched zod; health 200 `redis:true`.
- **CI run 48551521260 on `c05bc90`: green** (secrets, verify, e2e, image).

## 2026-12-10, second loop, iteration 1: re-check and housekeeping

- **No changes:** VERCEL.md is unchanged since the last commit. No PLAN item is open or
  blocked, and `PRODUCTION_APPROVAL.md` does not exist (deploys were approved in the
  session).
- **Stale labels fixed:** OA-4 now reads done (owner approval and first deploy, 2026-12-10)
  and V-13 reads done.
- **Live re-check, 13:50 UTC:**
  - health 200 `redis:true`; `/api/dates` 170 matches, settled 1 (lost 1);
  - scheduled fetch 11:05, 12:05 and 13:05 `succeeded`, and settle 10:35, 11:35, 12:35 and
    13:35 `succeeded` (only the 10:05 fetch failed, before Redis existed);
  - `backup-daily` and `summaries-overnight` have not reached their first slots yet (04:15
    and 00:00 local), and both have run by hand on production;
  - CI green on `73c134b`.
- All 16 rows of 20.19 remain VERIFIED (REPORT).

## 2026-12-10, third loop, iteration 1: final report and end of the loop

- **New rule:** the owner updated 20.0 of VERCEL.md. When every 20.19 row is verified, the
  loop commits the report, removes `.claude/ralph-loop.local.md` as its last tool call, then
  prints the promise. That rule was added because the stop hook can read the session log
  before the last message is written there.
- **Merge:** at the owner's request, `vercel/deploy` was fast-forwarded into `main` (40
  commits, `3471bbf`). CI run 48562044891 was green on `main` (secrets, verify, e2e,
  image). REPORT records this.
- **Live:** health 200 `redis:true` (14:09 UTC). All 16 rows of 20.19 remain VERIFIED, so
  the loop ends with the promise.

## 2026-12-10: GitHub connected (owner's decision)

- **Why:** the owner wants to keep improving the app while it runs in production, so they
  chose to deploy on push.
- **How:** `vercel git connect --yes` linked `ultron13/BetPredict`; the project API shows
  `link.type github` and `productionBranch main`.
- **Docs updated:** VERCEL_DEPLOYMENT.md, REPORT.md and FACTS.md. The stale "Standard
  Protection on" line in VERCEL_DEPLOYMENT.md was corrected to off (OA-7).
- **Test:** this commit, pushed to `main`, is the first deploy made by the Git connection.

## 2026-12-10, loop `loop/vercel-20261210-144708`, iteration 1: merge and previews' own database (V-18)

**Owner's prompt:** "yes merge and give previews their own database".

**Merge**
- PR #1 (`chore/loop-branch`) was merged into `main` as `e6502b0`, and the branch deleted.
- The push to `main` deployed production by itself: the domain serves
  `dpl_2dNT2kjuGZJ7Czngq7nS5V5H9y7E` (`e6502b0`, READY), health 200 `redis:true`.
- `npm run loop:branch` then created this loop's branch, `loop/vercel-20261210-144708`, from
  `main`: its first real use.

**V-18 (new, blocked on OA-10)**
- `vercel integration add upstash/upstash-kv --name betpredict-redis-preview --meta
  primaryRegion=iad1 --no-connect …` was refused: "no free plan available for this team ...
  Choose a paid plan".
- `vercel integration add redis …` (Redis Cloud) reported `integration_terms_acceptance_required`.
  Accepting marketplace terms is the owner's, so this is OA-10.
- Production's Redis stays connected to preview until the new one exists. Removing it now
  would make every preview answer 503 `config_invalid` (V-17).

**State:** every open item is blocked on the owner (V-18 on OA-10). REPORT records it. Per
20.0, the loop ends here without the promise.

## 2026-12-10, same branch: previews' own database done (V-18)

The owner accepted the Redis Cloud terms (OA-10) and said "continue".
- **Created:** `vercel integration add redis --name betpredict-redis-preview --meta
  Region=iad1 --no-connect --no-env-pull --no-claim` provisioned
  `store_JCSX8o7Yifn2wj7c`.
  - Plan "Redis/30 MB" ("One free database per account", no payment method), iad1, RAM
    only. It was `available` within about a minute.
- **Rewired:** `vercel storage update betpredict-redis -e production` (dry run, then
  applied) and `vercel storage connect betpredict-redis-preview -e preview`.
  `storage status`: the Upstash store is on production only, and the Redis Cloud store is
  on preview only (`REDIS_URL`, `rediss://`; values never printed).
- **Proof:**
  - CLI preview `betpredict-k80fxrhte-…`: health 200 `redis:true`.
  - The first sign-up attempt got 403 `csrf`: the request lacked the app's header, so
    nothing was written. The retry with `X-Requested-With: BetPredict` got 201.
  - The key `user:email:preview-isolation-…@example.com` existed in the preview database
    (1) and not in production's (0, still 31 keys). The account was deleted (204), and the
    key was gone afterwards.
  - Database URLs were pulled into the scratchpad (mode 600) and deleted straight after.
- **Seeded:** preview `/api/cron/fetch` 200 in 21 s, 144 matches. The preview database
  holds 17 keys and 4.7 MB of 30 MB, policy `noeviction`.
- **Production after:** health 200 `redis:true`, 171 matches, settled 1. Unchanged.

## 2026-12-10: schedules paused (owner's request)

- **Paused:** `vercel schedules disable` for `fetch-hourly`, `settle-hourly`,
  `summaries-overnight` and `backup-daily`. `vercel schedules list` shows all four
  `inactive`.
- **Across deploys:** Vercel's docs (schedules/manage) say "A static schedule keeps the
  state you set across later deployments", so redeploys don't re-enable them.
- **Recorded:** the effect and the resume commands are in docs/VERCEL_OPERATIONS.md. The
  REPORT's Scheduled jobs row and item 11 say paused.
- **Also stopped on the owner's machine:** the local dev servers, the BetPredict and
  plimsoll Docker containers, and the Playwright MCP processes.

## 2026-12-10: previews stopped and removed (owner's request)

- **PR #5 merged:** `vercel.json` `git.deploymentEnabled` `{ "**": false, "main": true }`.
  - The PR's own branch got no deployment and no Vercel commit status.
  - The merge deployed production (`ff6f5cb`, READY, health 200).
- **Existing previews deleted** after the owner approved ("delete them"). The CLI needs
  `--confirm-name` for each one:
  - six previews removed: branches `docs/schedules-paused`, `docs/main-protection`,
    `loop/vercel-20261210-144708` (2), `chore/loop-branch` and `vercel/deploy`;
  - previews left: 0; production deployments: 14, untouched, so rollbacks still work;
  - an old preview URL now answers 404.
- **Kept:** `betpredict-redis-preview`, which is free, for previews made by hand.

## 2026-12-10, loop `loop/vercel-20261210-213406`, iteration 1: report brought up to date

- **Branch:** `npm run loop:branch` created this loop's branch. VERCEL.md has no new rules,
  and no PLAN item is open or blocked.
- **Live, 21:34 UTC:**
  - production serves `7b16c42` (READY), health 200 `redis:true`, CI green on `main`;
  - all four schedules `inactive`, paused by the owner.
- **Acceptance:** all 16 rows of 20.19 are met.
  - **Scheduled jobs:** the row asks for "Correct schedules and authorization verified".
    That was shown on production earlier (runs succeeding on their own, 401 on a wrong
    token). The owner's later pause does not change it, and REPORT records the pause.
- **REPORT updated:** the CI/CD row, item 14 (deployment status) and item 15 (no previews)
  now describe the protected `main`, the PR flow and the absence of branch previews.

## 2026-12-11: schedules resumed (owner's request)

- **Resumed:** `vercel schedules enable` for `fetch-hourly`, `settle-hourly`,
  `summaries-overnight` and `backup-daily`. `vercel schedules list` shows all four `active`,
  with their crons and Africa/Johannesburg unchanged.
- **Recorded:** docs/VERCEL_OPERATIONS.md now says active and how to pause again; the REPORT's
  Scheduled jobs row and item 11 say resumed.

## 2026-12-13, loop `loop/task-20261213-032801`, iteration 1: production re-verified

- **Prompt:** "Be the boss until January 13". VERCEL.md has no new rules; no PLAN item is open
  or blocked.
- **Live, 03:28–03:32 UTC** (`https://betpredict-xi.vercel.app`):
  - `/` 200; `/api/live` 200; `/api/health` 200 `redis:true`, all SLOs ok (slate 22 min,
    settle 49 min, backup 73 min old); `/api/dates` lists 2026-12-13 (462 matches, 220 tips
    pending) and 2026-12-12 (211 settled, 100 won, 111 lost, 2 void);
  - `POST /api/cron/fetch` without the token 401;
  - latest production deployment Ready (14 h old); CI on `main` green for `416389e` (PR #60);
  - `vercel schedules executions list` for all five schedules: latest runs `succeeded`.
- **Report fixed:** the Scheduled jobs row counted 4 schedules (now 5, with
  `summaries-daytime`), and item 4 still named the old `vercel/deploy` branch.
- **Acceptance:** all 16 rows of 20.19 still met.

## 2026-12-17: production down (Upstash quota), moved to Redis Cloud, Redis usage cut

- **Symptom:** `/` 200, but `/api/health` 503 `redis:false`, `/api/slate` 503, every schedule
  failing. Logs: `[redis] ERR This database has reached current Fixed plan limits`. Even
  `PING` was refused, so it was the monthly command/bandwidth quota, not the 256 MB size
  (which blocks only writes). Backups of 2026-12-16 and 2026-12-17 had failed.
- **Owner's choice:** move to another Redis (not pay for Upstash), reusing the free Redis
  Cloud database (previews lose theirs).
- **Done:** backup of 2026-12-15 02:15 UTC (checksum OK, 231 keys, 9.4 MB in memory)
  restored into `betpredict-redis-preview`; storage connections moved; production redeployed
  (`betpredict-i1m4xqwz4`). Health 200 `redis:true`; `/api/slate`, `/api/stats`,
  `/api/dates` 200; `cron:summaries` ok 17:57 UTC, `cron:fetch` ok 18:06 UTC (2026-12-17
  slate, 52 matches). Steps in `docs/VERCEL_DATABASE.md`.
- **Usage cut (PR):** slates and summaries Brotli-packed; job lists by one `MGET`; health
  reads no job list when the last-success copies exist; `npm run repack-slates`. Measured
  before/after in `docs/VERCEL_DATABASE.md` (health 210 → 9 commands; stats 7.7 MB → 46 KB;
  database 9.4 → 1.7 MB).
- **Open:** OA-11 (a persistent production database, and previews' own again).
