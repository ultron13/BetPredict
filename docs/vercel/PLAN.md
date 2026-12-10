# BetPredict on Vercel: plan

Status: `open` / `in-progress` / `done` / `blocked`. Priority P0 (a deployment would lose
data or leak a secret) > P1 (the app does not work on Vercel without it) > P2 (reliability,
operations, docs) > P3 (nice to have). Binding decisions: VERCEL.md 20.0. Facts and their
sources: `FACTS.md`. Owner steps: `OWNER_ACTIONS.md`.

**Target:** one new Vercel project `betpredict` in `belo-s-projects` (Hobby plan).
- **Front end:** the Vite build served as static files.
- **Back end:** `/api/*` served by the Express app from `server/app.mjs` as one Vercel
  Function.
- **Database:** a managed, persistent Redis (Upstash through the Marketplace) as the only
  database.
- **Scheduled work:** Vercel Schedules calling protected `/api/cron/*` endpoints, with a
  GitHub Actions schedule as the fallback.
- **The container route stays working:** `server/index.mjs`, Docker and docker-compose.

## P1: the app must work as a function

### V-1 Serverless entry point and routing · done (`20f1bcf`; routing checked on the preview in V-11)
- **Where:** `server/app.mjs` (already builds the app without listening), a new Vercel
  entry, `vercel.json`, `server/index.mjs` (unchanged behaviour).
- **Need:**
  - Vercel can import the app with no `listen`, no signal handlers and no timers at import
    time.
  - `dist/` is served as static output, `/api/*` goes to the function, and client routes
    such as `/accumulators` and `/admin` fall back to `index.html`.
- **Facts:**
  - Zero-config Express needs a default export from `app|index|server.(m)js` at the root or
    in `src/`, and it ignores `express.static`.
  - The docs do not cover a Vite `dist/` next to Express, so the choice is made by testing
    it. Option a: zero-config Express with `outputDirectory: dist`. Option b: an
    `api/index.mjs` function plus `rewrites`. The result goes in FACTS.
- **Built (iteration 2):**
  - `server/build.mjs` builds the app for `server` or `vercel`, and `server/index.mjs` uses
    it, with the same behaviour.
  - `server/vercel.mjs` and `api/index.mjs` make up the function. A config error answers 503
    `config_invalid`. `restoreApiPath` handles both possible rewrite behaviours.
  - `vercel.json` has the build, `dist`, the `/api` rewrite and the SPA fallback. The front
    end gets the same headers as Helmet (a test keeps them equal), assets are cached
    immutably, and `/data` gets `no-cache`.
  - `.vercelignore` keeps `.env` out of the upload, and `.vercel` is git-ignored.
  - Building for Vercel starts only express-rate-limit's unref'd cleanup intervals (the B-29
    fallback store), and the test allows nothing else.
  - **Add `NODEJS_HELPERS=0`** to the preview values (V-10) so Express parses bodies itself.
- **Verify:**
  - A unit test imports the entry with fake timers and checks no timer and no listener
    exists afterwards.
  - `vercel build` locally, then a preview (V-11) where `/`, a client route, `/api/health`
    and `/api/slate` all answer.

### V-2 No auto-update timers on Vercel · done (`c4cff71`)
- **Where:** `server/auto-update.mjs`, `server/index.mjs`.
- **Need:** the timer chain and the midnight build start only from `server/index.mjs`, and
  never when the app is imported as a function. `AUTO_UPDATE_MINUTES=0` is set on Vercel as
  well.
- **Verify:** a test that importing the Vercel entry starts no auto-update; existing
  auto-update tests unchanged.
- **Built:** `buildApp(runtime: 'vercel')` never creates the auto-updater, whatever
  `AUTO_UPDATE_MINUTES` says. The tests cover 60, 15 and unset, plus a timer audit at import
  (V-1). `AUTO_UPDATE_MINUTES=0` on Vercel stays as documentation.

### V-3 Refresh steps run in process on Vercel · done (`c4cff71`; wired to the endpoints in V-4)
- **Where:** `server/refresh.mjs` spawns `scripts/fetch-predictions.mjs` and
  `scripts/settle.mjs`. Each exports `run()`, as does `scripts/rebuild-accas.mjs`.
- **Need:**
  - A runner that calls the `run()` functions in process, selected by environment (on
    Vercel, or an explicit setting).
  - The container keeps spawning.
  - Each step's errors are caught and recorded, never thrown past the handler.
- **Verify:** tests for both runners with stubbed steps, including a step that fails.
- **Built (iteration 3):**
  - `createRefresher` accepts steps as functions, which run in process (an error becomes a
    failed step with its message), as well as spawn arguments.
  - `IN_PROCESS_STEPS` calls `run()` from `fetch-predictions.mjs` and `settle.mjs`.
    - **Finding:** both scripts closed the shared Redis client when done. In the API that
      would break concurrent requests on the same instance. So `fetch` takes
      `close`/`requireSave` and `settle` takes `store.closeStore`, and the in-process steps
      pass a no-op close.
    - **Finding:** `fetch` only warned when the Redis save failed, so a failed run looked
      successful. With `requireSave` (in process) it now fails. The container route is
      unchanged.
- **Not yet wired on Vercel:** the admin "Refresh now" still answers 503
  `refresh_unavailable` on Vercel. Its run status lives in one instance's memory, and a run
  that outlives the response is not guaranteed. V-4 runs the steps from the scheduled
  endpoints with Redis job records, and the admin button goes through the same path.
- **Depends on V-7:** on Vercel, the fetch writes `public/data` before saving to Redis, and
  settle's `materialise` writes files. Both fail on the read-only filesystem until V-7.

### V-4 Protected, idempotent scheduled endpoints · done (`6765de7`)
- **Where:** new `/api/cron/fetch`, `/api/cron/settle`, `/api/cron/summaries` and
  `/api/cron/tickets`.
- **Need:**
  - `Authorization: Bearer $CRON_SECRET`, compared in constant time. Return 401 otherwise,
    and 503 when `CRON_SECRET` is unset. The value is never logged.
  - Take the existing Redis lock (`acquireLock`/`releaseLock`) and write a job record that
    admins can read: started, finished, status, counts, error.
  - A duplicate delivery or overlapping run for the same slate date and step is a no-op.
  - The midnight ticket build runs once per local day (job record checked first).
  - Validate `CRON_SECRET` in `server/config.mjs` (at least 16 characters, as the docs
    recommend) and add it to `.env.example`.
  - Accept POST, the Schedules default. Accept GET only if V-6 chooses legacy Cron.
- **Verify:**
  - 401 for a missing or wrong token; 503 without a secret.
  - The lock blocks overlap.
  - A second call for the same day does nothing.
  - The job record is written on success and on failure.
  - No secret appears in logs (log capture).

- **Built (iteration 4):**
  - Two endpoints, `POST /api/cron/fetch` and `POST /api/cron/settle` (`server/cron.mjs`),
    one step per call. Local job records show fetch at a median of 42 s and up to 220 s
    over the last 60 runs, against a 300 s limit, so fetch and settle never share a call.
  - The "tickets" task is not a separate endpoint. The first fetch of a new local day builds
    the day's slate and tickets (`decideSteps`, as the auto-updater does), so scheduling
    fetch at 00:01 `Africa/Johannesburg` gives the midnight build. A second call that day is
    skipped while the slate is fresh.
  - "Summaries" moves to V-5.
  - Fetch is skipped while the newest slate is under **45 minutes** old
    (`CRON_FRESH_MINUTES`). With 60 minutes, the 15 minutes of Hobby jitter could skip every
    other hourly run.
  - The lock `refresh` is shared with the container's auto-updater. Its TTL is 6 minutes:
    longer than the 300 s limit, so a call cut off at the limit frees it well before the next
    run.
  - Job records are `cron:fetch` and `cron:settle`. Skips are logged as `cron_skipped` and
    not recorded as jobs.
  - The routes sit before the CSRF guard; the bearer token is their only credential.
  - `CRON_SECRET` is validated (at least 16 characters, no whitespace), and both runtimes
    mount the routes. On Vercel the steps run in process through their own refresher, which
    the admin console never gets.

### V-5 AI summaries run in resumable batches within 300 s · done (`a1ccd4a`)
- **Where:** `scripts/lib/acca-ai.mjs` and the summaries step: about 11 sequential
  OpenRouter calls of up to 60 s each, with retries.
- **Need:**
  - Each run does as many summaries as fit in a time budget well under 300 s, saves
    progress in Redis, and the next run continues from there.
  - A failed summary is left for the next run, and no summary is ever invented.
- **Verify:** tests with a fake clock and a slow fake model, covering stop at budget,
  resume, finish, and nothing redone.

- **Built (iteration 6):**
  - `summariseAccumulators({ deadline, now })` starts a summary only before the deadline.
    Tickets not reached get `ai: null` and `aiPending: true`; the report is
    `status: 'pending'` with a `pending` count. Pending outranks partial and error, so the run
    is resumed, and errors are still reported.
  - On Vercel, the in-process fetch passes `deferSummaries: true`: tickets are published with
    a deadline of 0, so the model is called nothing and every ticket is pending.
  - `fillSummaries()` is the new in-process `summaries` step and `POST /api/cron/summaries`
    (Vercel only, 404 in the container route, which still summarises inside its fetch).
    - It loads today's slate, writes missing summaries with `onlyMissing`, and starts new
      ones only within `SUMMARY_BUDGET_MS` = 150 s.
    - One summary can take 2 × 60 s, so the step ends by about 270 s, under 300 s.
    - It then saves the slate and records `retriedAt`.
    - Tickets and legs never change.
  - The UI shows "The AI summary is still being written. Check back shortly." on a pending
    ticket, instead of "No AI summary was generated".
  - The container fetch also resumes `pending` summaries, so data written on Vercel and then
    read by a container run is finished.
- **Still open:** a model that keeps failing is retried on every scheduled run. V-6 limits
  the summaries schedule to the hours after the midnight build.

### V-6 Schedules · done and verified on production (`f6e935d`; iteration 14)
- **Where:** `vercel.json`, plus a fallback `.github/workflows/schedule.yml`.
- **Need:**
  - Vercel Schedules (Beta; Hobby allows every 15 min with 15 min jitter, IANA timezone):
    - fetch and settle hourly;
    - summaries every 15 min while a batch is unfinished;
    - tickets at 00:00 `Africa/Johannesburg`.
  - No `crons` key alongside, which would make each run happen twice.
  - Count the monthly runs against the 5,000 limit.
  - The fallback workflow calls the same endpoints with `CRON_SECRET` from GitHub secrets.
    It stays disabled unless the owner chooses it (OA-3).
- **Verify:**
  - Parse `vercel.json` in a test (each path exists, no `crons`, every schedule valid).
  - On the preview, the schedules list shows them (preview schedules start Inactive; they
    are enabled for the test only if the owner agrees).

- **Built (iteration 7):** `vercel.json` `schedules`, all in `Africa/Johannesburg`, POST
  (the Schedules default), with Hobby's fixed 15-minute jitter:
  - `fetch-hourly` `1 * * * *` calls `/api/cron/fetch`. The 00:01 run is the midnight ticket
    build; the other hours refresh the slate when it is 45 minutes old or more.
  - `settle-hourly` `31 * * * *` calls `/api/cron/settle`.
  - `summaries-overnight` `*/15 0-3 * * *` calls `/api/cron/summaries`, in the four hours
    after the build. That bounds retries of a failing model to 16 a day.
  - **Runs in a 31-day month:** 744 + 744 + 496 = **1,984**, under the 5,000 per billing
    period. A test counts them.
  - No `crons` key, so nothing runs twice.
  - `.github/workflows/schedule.yml` is the switched-off fallback: manual runs only, and the
    `schedule:` block is commented with UTC times. It sends the token from a header file
    with `umask 077`, removes the file, and has `permissions: {}`. How to switch it on is in
    OWNER_ACTIONS OA-3.
  - **To verify on the preview (V-11):** that Vercel accepts the `schedules` key (the
    `vercel.json` reference page did not list it, though the Schedules pages define it). On
    previews, branch schedules start Inactive.

- **Verified on production (iteration 14):**
  - `vercel schedules list` shows 3 static schedules in state `active`.
  - The first runs failed because Redis was not yet connected: settle 09:35:15 UTC (961 ms)
    and fetch 10:05:54 UTC (57 ms), both before the 10:11 redeploy.
  - The scheduled settle at **10:35:15 UTC `succeeded`**. Its logs show `cron_started`,
    `refresh_started by cron`, `[settle] collected 0 final scores`, and `cron_finished ok`
    in 1,530 ms, 200.
  - Execution history: `vercel schedules executions list <name>`.

### V-7 No disk writes on Vercel; serve data from Redis · done (`c609c81`)
- **Where:**
  - `scripts/fetch-predictions.mjs` (writes `public/data/predictions.json` and
    `upcoming/*.json`);
  - `scripts/rebuild-accas.mjs`;
  - `materialise` in `scripts/lib/results.mjs` (writes `history/`, `dates.json`,
    `stats.json`).
- **Need:**
  - Skip these writes on Vercel, where the filesystem is read-only apart from `/tmp`.
  - The UI reads slates, history and stats from the API, which reads Redis. Check every
    `fetch('/data/...')` in `src/` and make sure none relies on the committed files.
  - The stale-slate notice uses the real age of the Redis data.
- **Verify:**
  - Tests that the steps write nothing when the Vercel switch is on.
  - A UI test that the stale notice follows the API's `updatedAt`.
  - On the preview, `/data/predictions.json` is not what the app shows as today's slate.

- **Built (iteration 5):**
  - `fetch run({ out: null })` writes no `predictions.json`, no `upcoming/*.json`, and
    prunes nothing. `saveNextDay({ file: null })` saves to Redis only.
  - `settle run({ dataDir: null })` skips `materialise`, and `collectResults` already handled
    a missing `dataDir`. `IN_PROCESS_STEPS` passes both nulls.
  - `npm run build:vercel` (the `buildCommand` in `vercel.json`) runs `vite build`, then
    `scripts/drop-static-data.mjs` removes `dist/data`.
    - Without it, Vite would ship the committed `public/data` snapshot, and the front end's
      fallback (`loadWithFallback`) could show an old slate when the API failed.
    - With it, a fallback request for `/data/…` gets the SPA's HTML, which `fetchJson`
      rejects as "Not JSON", so the page shows an error, not stale data.
  - The stale-slate notice (`StaleSlateNotice`, FRESH-06) already uses the served slate's own
    `slateDate`, which on Vercel comes from Redis through the API. No UI change was needed.
  - `scripts/rebuild-accas.mjs` still writes files. It is a manual developer script, not one
    of the scheduled steps, so it is not run on Vercel.

## P2: reliability, operations and docs

### V-8 Redis client timeouts and readiness · done (`f82110a`)
- **Where:** `scripts/lib/store.mjs` (has `connectTimeout: 5000`) and the readiness route.
- **Need:**
  - One client per function instance.
  - A command timeout or reconnect limit, so a request never hangs on a dead Redis.
  - The readiness check reports Redis down within a bounded time.
  - `rediss://` (TLS) URLs work.
- **Verify:** a test with an unreachable Redis URL, where readiness answers within its
  budget; a TLS URL parses into a TLS socket.

- **Built (iteration 8):**
  - **Measured before:** `getClient()` against a closed port rejected after **39.1 s**. A
    client that had never connected followed the whole 20-retry reconnect schedule.
  - `clientOptions()` in `scripts/lib/store.mjs`:
    - Before the first successful connect, at most `FIRST_CONNECT_RETRIES` = 1 retry. After
      that, `RECONNECT_RETRIES` = 21, the same schedule as before.
    - `connectTimeout` 5 s; no offline queue (unchanged).
    - A failed client is disconnected so it stops retrying.
  - **After:** a refused connection rejects in about 20 ms, and a host that never answers in
    10.0 s (2 × 5 s connect timeout). Both were measured.
  - `/api/health` already answers 503 within `healthTimeoutMs` (2 s) when ping hangs (tested
    in `app.test.mjs`).
  - One client per process or function instance: the module-level singleton, with
    concurrent callers sharing one connect.
  - `rediss://` gives a TLS socket (tested via node-redis's parsed options).
- **Known limit:** node-redis 4.7 has no per-command timeout. A server that accepts the
  connection and then stops answering is bounded only by the function's 300 s limit (and
  by `withTimeout` on the health check). This is recorded, not hidden.
- **Found (pre-existing, not V-8):** the real-Redis integration files race when run in
  parallel on one database. `db-redis.integration` calls `flushDb()` before each test, which
  can wipe `rate-store-redis.integration`'s key mid-test. It reproduces with the original
  `store.mjs`, and the files pass when run one at a time. For the hardening backlog:
  separate databases or `--no-file-parallelism` for the integration run.

### V-9 Verify the existing hardening on Vercel · done (iteration 14)
- **What:**
  - Shared Redis rate limits (B-29) and atomic lock release (B-30).
  - `TRUST_PROXY=1`, so client IPs come from Vercel's header.
  - Document that `/api/metrics` counters are per function instance and must not be read
    as global numbers.
- **Verify:** on the preview, the rate limit counts across requests, and logged IPs are
  client IPs, not Vercel's.

- **Verified on production (iteration 14):**
  - **Rate limit:** six sequential `GET /api/auth/session` (`no-store`, cache `MISS`,
    served in `iad1`) read `RateLimit: limit=120` with `remaining` 109, 108, 107, 106, 105,
    104 against one falling `reset`. The count carried on from the earlier requests (110).
  - **Store:** the deployments in use since Redis was connected logged no
    `rate_limit_store_fallback` and no Redis errors. All 50 `ECONNREFUSED` and the 5
    fallback lines in the last 30 minutes came from the first production deployment,
    `dpl_CE8z…` (no Redis), still called on its own URL.
  - **Limits of this check:** one client cannot choose which instance serves it, so
    "shared across instances" rests on the limiter using the Redis store (B-29; integration
    tested over real Redis), not on observing two instances.
  - **Cached responses:** `/api/dates` is `public, max-age=30` and served from the CDN
    cache (`HIT`), so cached responses never reach the limiter. That is expected; the data
    routes are cacheable by design.
  - **`TRUST_PROXY`:** client IPs in the logs are the caller's (iteration 12).
  - **`/api/metrics`:** counters are per instance (documented in
    `docs/VERCEL_OPERATIONS.md`).
  - **Atomic lock release (B-30):** the cron runs take and release the `refresh` lock. A
    repeat fetch skipped as `fresh`, and no run reported `locked` wrongly.

### V-10 Create and link the `betpredict` project; set non-secret preview values · done (`a9d092e`)
- **Allowed by 20.0.2:**
  - `vercel link --scope belo-s-projects`, once, to a **new** project named `betpredict`.
  - `vercel env add` for the preview values `AUTO_UPDATE_MINUTES=0`, `TRUST_PROXY=1`,
    `SECURE_COOKIES=1`, `SLATE_TZ=Africa/Johannesburg` and `NODEJS_HELPERS=0`. `APP_URL` is set once the
    preview URL is known.
- **Not allowed:** linking or changing `flashin`, `test-app`, `instant` or `saas`.
- **Verify:** `vercel project ls` shows `betpredict`; `vercel env ls` lists the names.
  `.vercel/` stays git-ignored.

- **Done (iteration 9):**
  - `betpredict` created and linked: no Git connection, Standard Protection on.
  - Nine preview values stored as Config (checked by pulling to the scratchpad, grepping
    only these names, then deleting the file): `AUTO_UPDATE_MINUTES=0`, `TRUST_PROXY=1`,
    `SECURE_COOKIES=1`, `SLATE_TZ=Africa/Johannesburg`, `NODEJS_HELPERS=0`,
    `OPENROUTER_MODEL`, `RATE_LIMIT_PER_MIN=120`, `ASSISTANT_RATE_PER_MIN=10`,
    `ACCA_AI_MAX=11`.
  - `APP_URL` waits for the first preview URL (V-11).
  - Every `process.env`/`env.` name in `server/`, `scripts/` and `api/` is in the 20.0.5a
    table.
  - The other projects (`flashin`, `test-app`, `instant`, `saas`) are untouched: their
    update dates are unchanged.
- **Found for V-11:** a new project's first deployment is production by default (FACTS).
  Whether `vercel deploy --environment preview` avoids that is undocumented. See
  OWNER_ACTIONS OA-4a.

### V-11 First deployment and smoke tests · done (iterations 11, 13, 14)
- **Need:**
  - `npm run verify` green.
  - Then `vercel` (preview) from `vercel/deploy`, and check that it reaches Ready.
  - Smoke tests against the real URL:
    - front end, client routes, health and readiness;
    - slate, stats, history;
    - sign-up and sign-in, saved bets surviving new requests, admin denied to non-admins;
    - a manual call to each cron endpoint with the token (fetch, settle);
    - browser console free of errors, on mobile and desktop.
  - Run the Redis integration tests against the preview database to confirm EVAL and
    MULTI.
  - Measure command usage over one day.
- **Blocked until:** the owner provisions Redis and adds the secrets (OA-1, OA-2). Part of
  the deployment (static front end, health) can be checked before then.

- **The owner deployed, 2026-12-10:**
  - preview `betpredict-kpjbzaa3a-…`, Ready;
  - production `betpredict-eeks4yp62-…`, Ready, aliased to `betpredict-xi.vercel.app`;
  - an earlier production `betpredict-7xtg951db-…`, Ready.
- **Smoke tests passed** (curl against production):
  - `/api/live` 200;
  - `/` 200 app shell, and the deep link `/results` 200 app shell;
  - `/data/predictions.json` serves the app shell, not the stale file;
  - `POST /api/cron/fetch` gives 401 without a token and with a wrong one;
  - `/api/nope` 404 JSON;
  - on `/`: CSP, HSTS, `nosniff`, `SAMEORIGIN`, `no-referrer` and COOP `same-origin`;
  - `/assets/*` `public, max-age=31536000, immutable`;
  - API `Cache-Control: no-store`.
- **Build:** in iad1, running `npm run build:vercel`. The deployment records
  `nodeVersion: 22.x`; the project default is still 26.x, so `engines` overrides it.
- **Expected failure:** `/api/health` 503 `{"redis":false}`, because there is no
  `REDIS_URL` yet.
- **`APP_URL`** set for production (`https://betpredict-xi.vercel.app`).
- **Still open (need Redis):** health 200, predictions from Redis, a cron run with the
  token, sign-in, rate limits across instances (V-9), the schedules showing Active, and a
  redeploy after Redis.

- **Redis and the live checks (iteration 13):**
  - **Database:** the owner accepted the Upstash terms. `betpredict-redis` was provisioned
    once (iad1, production and preview) and the integration set `REDIS_URL`, `KV_URL` and
    `KV_REST_*`. `REDIS_URL` is `rediss://`, port 6379, with a password (scheme read
    without printing the URL).
  - **Redeploy:** production `betpredict-lwjbrgei5-…`, Ready, aliased to
    `betpredict-xi.vercel.app`. Code at `5e06ac1`.
  - **Health and data:**
    - `/api/health` 200 `{"status":"ok","redis":true}`;
    - `/api/dates` was `[]` before the first fetch;
    - `/api/slate` 404 `no_slates` (correct while empty);
    - `/api/auth/session` 200 `{"user":null}`.
  - **Jobs** (`POST /api/cron/*` with `CRON_SECRET`, sent from a header file):
    - fetch: 200 `ok` in 28 s (25.5 s in the function). Slate 2026-12-10: 168 matches, 93
      with tips, 66 tickets;
    - fetch again: 200 `skipped` `fresh`, in under 1 s;
    - settle: 200 `ok` in 3 s;
    - summaries: 200 `ok` in 166 s (164.9 s in the function), under the 300 s limit.
      Afterwards 8 tickets had AI summaries and 3 were still pending (`ACCA_AI_MAX=11`).
      Those 3 wait for the next summaries run; the scheduled window is 00:00 to 03:45.
- **Rate limit across instances (V-9): not verified.**
  - 125 parallel requests to `/api/dates` from one IP all got 200, and then Vercel's
    platform protection began challenging that IP: `403`, `x-vercel-mitigated: challenge`,
    still in place 7 minutes later.
  - The 200s show no 429, but they don't prove the app's limiter is or isn't shared. The
    burst was the wrong test.
  - **Redo:** a few sequential requests reading the `RateLimit` header's `remaining`
    across different function instances, once the challenge has lifted.
  - The firewall settings were only read, never changed.

### V-12 Off-host backups and a restore drill for the cloud Redis · done (iterations 15 and 21)
- **Need:**
  - Scheduled `npm run redis:backup` against the cloud Redis, writing to storage the owner
    picks.
  - One restore drill into a scratch database, logged with real output.
  - Check that `scripts/redis-backup.sh` can work with Upstash (BGSAVE may not be
    available). If it cannot, write a logical dump script and test it.
- **Verify:** the drill log in PROGRESS and `docs/VERCEL_DATABASE.md`.

- **Done (iteration 15):**
  - **Why a new script:** `scripts/redis-backup.sh` cannot work on Upstash (it needs
    `docker exec`, `BGSAVE` and the RDB file).
  - **New:** `scripts/redis-dump.mjs` for a logical dump and restore, with
    `npm run redis:dump` and `npm run redis:dump-restore`.
  - **Tests:** 11 unit tests, plus a real-Redis integration round trip (own key prefix, no
    flush). File coverage: 95 % statements.
  - **Drill:** production dump 15 keys, 1.77 MB, 11.9 s. Restored into an empty local
    database 14 in 333 ms, with identical keys, types, values and TTLs. Both refusals were
    checked. The scratch database was cleared and the dump deleted. Details are in
    `docs/VERCEL_DATABASE.md`.
- **Blocked:** a schedule for the dump, which needs a destination (OA-6).

### V-13 Vercel documentation · done (drafted in iteration 11, completed with the live results by iteration 21)
- **Files:** `docs/VERCEL_ARCHITECTURE.md`, `VERCEL_DEPLOYMENT.md`,
  `VERCEL_ENVIRONMENT_VARIABLES.md`, `VERCEL_DATABASE.md`, `VERCEL_OPERATIONS.md` and
  `VERCEL_ROLLBACK.md`.
- Each describes only what was built and verified. Written as items land; finished last.

- **Drafted (iteration 11):** all six files exist and describe what is built.
  - Deployment-dependent claims are marked *(to verify in V-11)*.
  - Rollback is labelled as not yet exercised.
  - Commands were checked against the installed CLI's `--help` (rollback, promote, logs,
    list, project pause/resume). Routes were checked against `src`.

### V-14 Pin the Node.js version · done and verified (`fd2b5ed`; production deployment `nodeVersion: 22.x`)
- **Why:** `engines.node: ">=20.12"` resolves to 26.x on Vercel. The Docker image and CI
  use 22.
- **Need:** `"22.x"` (or a range that resolves to 22) after checking that nothing needs
  more, and CI and Docker on the same major.
- **Verify:** the preview build log shows Node 22; verify green.

- **Done (iteration 10):** `engines.node` is `">=20.12 <23"`.
  - On Vercel, the latest offered major (26, 24, 22) that the range allows is 22, the same
    as CI and the Docker image.
  - Locally, Node 20.12+ stays supported, as the README says; this machine runs 20.20.2.
  - No production dependency needs Node above 20, per the lockfile's `engines`.
  - A test applies Vercel's rule (the latest offered major in the range) and checks CI and
    Docker.

### V-15 Monitoring · done (iteration 12; speed/analytics scripts not added, owner's choice)
- Document runtime logs (`vercel logs`), function errors, build failures, and the existing
  `auth_failed`/job logs in the Vercel log view.
- Speed Insights and Web Analytics are optional (P3), and only with the owner's
  agreement, because they add a client script.

- **Done (iteration 12):** checked on production, without Redis.
  - `vercel logs` carries the app's JSON lines with request path, ID and level.
  - `cron_unauthorized` is logged without the token: one probe call, 0 matches for the
    probe string.
  - The logged client IP is the caller's public address (V-9's `TRUST_PROXY` part). The
    address is not recorded here.
  - The fail-fast Redis client answers data routes in 8–26 ms.
  - `docs/VERCEL_OPERATIONS.md` has the log fields, a filter command and the messages that
    matter.
  - Speed Insights and Web Analytics were not added (P3, owner's agreement needed).

### V-17 A missing `REDIS_URL` on Vercel should say so · done (iteration 13)
- **Seen on production:** with no `REDIS_URL`, the store falls back to
  `redis://127.0.0.1:6379`. Data routes answer **500** (`redis: unreachable`) and the logs
  show `ECONNREFUSED 127.0.0.1:6379`, which hides the real cause.
- **Need:**
  - on the `vercel` runtime (or in production), a missing `REDIS_URL` is a config warning
    that names it, and `/api/health` reports it;
  - data routes answer 503 rather than 500 when Redis is unreachable;
  - tests for both.
- **Built (iteration 13):**
  - **`server/config.mjs`:** with `VERCEL` set (Vercel sets `1`), an unset `REDIS_URL` is
    a config **error**. On Vercel every API call then answers 503 `config_invalid`, and
    `config_invalid` logs the reason. In production elsewhere it is a warning, and Docker
    always sets `REDIS_URL`. Development is unchanged.
  - **`server/app.mjs` `storeUnavailable()`:** errors that mean Redis is out of reach
    (message `redis:…`, codes `ECONNREFUSED`/`ETIMEDOUT`/…, node-redis's
    closed/offline/timeout errors) answer **503** `service_unavailable` with
    `Retry-After: 30` and `no-store`. Other errors stay 500.
  - **Unchanged:** the existing test "returns a stable 500 … when the store fails" throws a
    plain `Error('ECONNREFUSED')` with no `code`, so it is still a 500 and still passes.
  - **Tests:** +4 in `app.test.mjs`, +4 in `config.test.mjs`. 5 failed first, as expected.
  - **Docs:** `VERCEL` is documented in `.env.example` and the README table (the docs test
    required both), in the VERCEL.md 20.0.5a table and in
    `docs/VERCEL_ENVIRONMENT_VARIABLES.md`.

### V-18 Previews get their own database · done 2026-12-10 (owner's request; OA-10 done)
- **Why:** the repo is connected to Vercel, so every branch push makes a preview. Previews
  use `betpredict-redis`, the production database, and anything a preview writes lands in
  live data.
- **Done when:**
  - previews read and write a separate Redis, and production's `betpredict-redis` is
    connected to production only;
  - a preview's `/api/health` shows `redis:true`, and a key written through the preview is
    absent from production.
- **Tried (2026-12-10):**
  - a second Upstash database for the team (`betpredict-redis-preview`, iad1) was refused:
    "Upstash for Redis has no free plan available for this team ... Choose a paid plan";
  - Redis Cloud (`vercel integration add redis`) needs its marketplace terms accepted
    first (OA-10).
- **Not done meanwhile:** production's database stays connected to preview until the new
  one exists. Disconnecting it now would make every preview answer 503 `config_invalid`
  (V-17).
- **Done (2026-12-10, after OA-10):**
  - Redis Cloud `betpredict-redis-preview` created on the free plan ("Redis/30 MB", "One
    free database per account", no payment method), iad1;
  - production's store narrowed to production (dry run first), and the new one connected
    to preview (`REDIS_URL`, `rediss://`);
  - CLI preview `betpredict-k80fxrhte-…`: health `redis:true`;
  - **separation proven:** an account registered on the preview gave `user:email:…` exists
    1 in the preview database and 0 in production's (31 keys, unchanged); it was deleted
    (204);
  - the preview was seeded once via `/api/cron/fetch` (200, 144 matches; 4.7 MB used);
    production health and data unchanged (171 matches, settled 1).
- **Steps as planned:**
  1. `vercel integration add redis --name betpredict-redis-preview --meta Region=iad1
     --no-connect --no-env-pull --no-claim`, on its free plan. If there is none, stop and
     ask the owner.
  2. `vercel storage update betpredict-redis -e production`.
  3. Connect the new store to preview only, with the variable the app reads (`REDIS_URL`).
  4. Redeploy a preview, check health, and prove the separation with a throwaway key; then
     update docs and FACTS.

### V-16 Final report and acceptance table · done (iteration 16; refreshed when rows change)
- `docs/vercel/REPORT.md`, laid out as in 20.20, with every 20.19 row marked VERIFIED /
  PARTIALLY VERIFIED / BLOCKED / NOT IMPLEMENTED / NOT APPLICABLE, each with evidence from
  PROGRESS.
- Includes the Hobby-plan terms question from FACTS.

## 20.19 acceptance tracking

Full evidence: `docs/vercel/REPORT.md` (iteration 16).

| Requirement | Items | Status |
| --- | --- | --- |
| Vercel account | iteration 1 | VERIFIED |
| Project | V-10 | VERIFIED |
| Frontend | V-1, V-11 | VERIFIED |
| Backend | V-1, V-3, V-11 | VERIFIED |
| APIs | V-11 | VERIFIED |
| Database | V-8, V-11, V-12, OA-1 | VERIFIED |
| Authentication | V-11 (iteration 16) | VERIFIED |
| Predictions | V-3, V-7, V-11 | VERIFIED (scheduled settle settled a match, 12:35 UTC) |
| External integrations | V-11, OA-2 | VERIFIED |
| Background jobs | V-4, V-5 | VERIFIED |
| Scheduled jobs | V-4, V-6 | VERIFIED (scheduled settle and fetch succeeded; midnight run still to observe) |
| Secrets | V-4, OA-2 | VERIFIED |
| CI/CD | V-11, V-14 | VERIFIED (CI run 48533087462 green) |
| HTTPS | V-11 | VERIFIED |
| Monitoring | V-15 | VERIFIED |
| Recovery | V-12, V-13 | VERIFIED (rollback drill; Blob backup fetched and restored) |
