# Operations

Running BetPredict day to day: what runs on a schedule, what to watch, what to alert on, and
what to do when something breaks. Backups and restore are in
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md); deploying is in [DEPLOYMENT.md](DEPLOYMENT.md).

## What runs by itself

| Job | When | Where | Safe to re-run |
|---|---|---|---|
| Fetch (sources → today's and the next two days' slates → tickets) | when the newest slate is from an earlier local day or older than `AUTO_UPDATE_MINUTES` (default 60), and at 00:01 local time | API process, `server/auto-update.mjs`, as a child process | yes; tickets already posted keep their legs |
| Settle (final scores → grades → static snapshots) | every tick (hourly by default) | same | yes, idempotent (B-09 tests): a settled result is never flipped |
| Failed run retry | 5 min after a failure | same | yes |
| Notices to phones (`server/push-notices.mjs`) | every 15 min; not with `AUTO_UPDATE_MINUTES=0` | API process | yes: each notice is claimed in Redis before it is sent |
| Manual refresh | admin console, 3 per 10 min | `POST /api/admin/refresh` | one at a time (409 while running) |
| Backups | your cron (see BACKUP_AND_RECOVERY.md) | host | yes |

With several API replicas, a Redis lock (`acquireLock('refresh')`, 30 min TTL) lets only one run a
fetch at a time.

## Signals

**Logs.** JSON lines on stdout/stderr. The ones worth indexing:

| `msg` | Level | Meaning |
|---|---|---|
| `request` | info / error (5xx) | one per API call: `method`, `path` (no query string), `route`, `status`, `ms`, `requestId`, `userId` |
| `request_failed` | error | an unhandled error; the 500 body carries the same `requestId` |
| `auto_update_failed` | error | a scheduled fetch/settle failed (`exitCode`, `error`) |
| `refresh_finished` | info / error | every run, with each step's exit code |
| `assistant_upstream_failed` | error | OpenRouter timed out, was rate limited or failed |
| `mfa_enabled` / `mfa_disabled` | info | an account turned two-step sign-in on or off (`userId`) |
| `mfa_recovery_code_used` | warn | a recovery code was spent (`userId`, `left`); few left means the user should set up again |
| `client_error` | error (warn for `chunk`) | a crash in a user's browser (`POST /api/client-errors`): `kind` (`render`: a page failed to render; `error` / `rejection`: uncaught; `chunk`: a page's code missing after a deploy), `message`, `name`, `stack`, `componentStack`, `page` (path only), `release` (the main script's file name, so a report names its deploy), `requestId`, and `userId` when signed in. Counted in `bp_client_errors_total{kind}` |
| `auth_failed` | warn | a sign-in or password check failed: `reason` (`credentials`, `code`, `disabled`, `throttled`), `action` (`login`, `password_change`, `account_delete`, `mfa_setup`, `mfa_enable`, `mfa_disable`), `ip`, `requestId`, and `userId` when the account is known (never for a wrong password or an unknown email). Counted in `bp_auth_failures_total{reason}` (B-40) |
| `admin_audit_failed` | error | an admin change was applied but its audit entry could not be stored; the `entry` is in the log line. Alert on it |
| `rate_limit_store_fallback` | warn | Redis failed during a rate-limit check, so that check was counted in this process only (each later check tries Redis again). Logged once per limiter per process (`prefix`, `error`). Alert on it |
| `push_notices_run` | info | a run of the notices to phones: counts of `devices`, `sent`, `failed`, `removed` (the browser dropped it), `held` (break, or a bet lost), `left` (accounts not reached in time). Never who |
| `push_refused` / `push_failed` | warn | a push service answered with an error (`host`, `status`) or could not be reached. The next run tries again. `status` 401 or 400 for every device means the key pair or `APP_URL` is wrong |
| `backup_accounts_missing` | error | the daily backup holds fewer than half of the last good one's accounts. Alert on it; see Incidents |
| `config_invalid` / `config_warning` | error / warn | startup configuration (the process exits on `config_invalid`) |

**Metrics.** Set `METRICS_TOKEN` and scrape `GET /api/metrics` with `Authorization: Bearer <token>`
from every API process. Series are listed in the README's API table.

**Health.** `/api/live` (liveness) and `/api/health` (readiness, Redis), see DEPLOYMENT.md.

**Production smoke test (S-02).** `npm run smoke:prod` loads every public page on production
at 1280 and 375 px, one page at a time, and reads `/api/health`. It fails on:
- a console error or uncaught exception;
- a same-origin request that failed or answered 4xx/5xx (aborted requests are ignored);
- a page document that isn't 2xx;
- a page wider than the viewport at 375 px;
- `/api/health` not 200 or not `ok`;
- `slo.status` = `breach`.

It also checks the live headers (S-12), and `/api/slate`'s size against its budget in
`config/budgets.json` (S-13).

It is read-only: page loads and GETs, no sign-in and no writes. It takes about three
minutes (30 checks): it waits 5 s before each page, to stay within the site's own rate limits.
A check that fails is tried once more; one that then passes is listed as `flaky` and is no
alarm. It stops after five failures.
- **To check another deployment,** for example a preview: `SMOKE_URL=https://<preview>
  npm run smoke:prod`.
- **When it runs:** daily, set for 04:23 UTC (`.github/workflows/smoke-prod.yml`; GitHub emails
  a failure, and often starts it hours late: 09:48 to 11:26 from 18 to 24 December 2026), after a deploy, and whenever something looks wrong.
- **The checks are tested themselves:** `e2e/smoke-faults.spec.mjs`, in the normal e2e run,
  serves one broken page per fault and shows that each check catches its fault and passes a
  clean page.

**Service-level objectives (M-34).** `/api/health` carries `slo`, and the admin console's Data
quality panel shows the same objectives. They are cached for a minute and never change the
health status code: a stale pipeline must not fail a deploy check.

| Objective | Met | Missed, look soon | Missed |
|---|---|---|---|
| Slate freshness: the latest slate's build time | ≤ 90 min | ≤ 4 h | > 4 h |
| Matches listed: the latest slate's match count (iteration 127) | ≥ 10 | 1 to 9 | none |
| Settlement: the last successful `cron:settle` run, or `settle` run (also `partial`) where the server updates itself | ≤ 90 min | ≤ 4 h | > 4 h |
| Backup (S-10): the last successful `cron:backup` (daily, 04:15 local) | ≤ 26 h | ≤ 50 h | > 50 h |
| Model refit: the newest fit date in `config/models/football-dc.json` | ≤ 10 days | ≤ 14 days | > 14 days (the gate is off) |

- No model file counts as **off**, not missed. So does the backup where no Blob store is
  connected (no `BLOB_READ_WRITE_TOKEN`): only Vercel runs the scheduled backup.
- The settlement and backup ages come from the last successful job of each type, stored as
  `jobs:lastok:<type>`. That record outlives the 200-job list, so the daily backup stays
  visible among about 48 hourly jobs a day.
- An objective that can't be measured is **unknown**: no slate stored, no successful settle
  among the last 30 jobs, or job records unavailable.
- Alert on `slo.status` = `breach`. A paused schedule, as on 2026-12-10, shows up here first.
  So does an empty site (2026-12-25), as `objectives.matches`. The daily smoke run fails on it;
  for an alert within the hour, point an uptime monitor at `/api/health` and match on
  `"breach"`.

The admin console's **Data quality** panel (`GET /api/admin/quality`) shows slate age, unpriced
matches, matches without probabilities, unsettled past matches and failing sources, and its
**Jobs** panel lists every fetch and settle with its failures. Each settle run, however it was
started (cron, Refresh now, the automatic updater or the command line), records a `settle` job:
`status` is `partial` when a result source failed, and `meta` holds `settled`, `backfilled`,
`days`, `finals`, `sources` (final scores per result source), `validation` (`rejected`,
`conflicts`, the first five `reasons`), `sourceErrors` and `archivedDays`. A scheduled run also
keeps its `cron:settle` record. The settlement objective reads the newer of the two.

## Suggested alerts

These rules use the metrics the API exposes today. Thresholds are starting points, not tuned
against production traffic (there is none yet).

```yaml
groups:
  - name: betpredict
    rules:
      - alert: BetPredictDown
        expr: up{job="betpredict"} == 0
        for: 2m
      - alert: BetPredictStoreDown
        expr: bp_store_up == 0
        for: 2m
      - alert: BetPredict5xxRate
        expr: sum(rate(bp_http_requests_total{status=~"5.."}[5m])) / sum(rate(bp_http_requests_total[5m])) > 0.02
        for: 10m
      - alert: BetPredictSlowAPI
        expr: histogram_quantile(0.95, sum by (le) (rate(bp_http_request_duration_seconds_bucket{route!="/api/assistant"}[10m]))) > 1
        for: 15m
      - alert: BetPredictStaleData            # no new slate for 3 h (the fetch runs hourly)
        expr: bp_slate_age_seconds > 3 * 3600
        for: 15m
      - alert: BetPredictAutoUpdateFailing
        expr: bp_auto_update_enabled == 1 and bp_auto_update_last_failed == 1
        for: 30m                            # the retry after 5 min did not fix it
      - alert: BetPredictEventLoopBlocked
        expr: bp_event_loop_delay_p99_seconds > 0.5
        for: 10m
      - alert: BetPredictSignInFailures       # password guessing or credential stuffing (B-40)
        expr: sum(rate(bp_auth_failures_total{reason=~"credentials|code"}[15m])) * 900 > 50
        for: 15m
      - alert: BetPredictSignInsThrottled
        expr: sum(rate(bp_auth_failures_total{reason="throttled"}[15m])) * 900 > 20
        for: 15m
```

For a sign-in alert, look for `auth_failed` lines in the logs. Many `ip` values with one `action`
means credential stuffing; one `ip` across many requests means one source guessing.

`/api/assistant` is left out of the latency rule because model replies take seconds by design.

## Incidents

- **A user reports an error.** Every response carries `X-Request-Id`; 500 bodies return it as
  `requestId`. Search the logs for it: the `request` and `request_failed` lines share it.
- **`/api/health` is 503 / `bp_store_up` is 0.** Redis is down or slow. `redis_no_answer` in the log: it
  held its connections but did not answer a command in 10 s; the app closed the connection and tries again after 5 s. Check `docker ps`,
  `docker logs betpredict-redis` (or `docker compose logs redis`), and disk space (AOF growth).
  The site keeps working from its static snapshots (`public/data/*.json`) for reading; sign-in
  and saved bets need Redis.
- **Accounts are missing** (`slo.objectives.backup` is `breach` with a note about missing data, or `backup_accounts_missing`
  in the log with `accountsBefore` and `accountsLeft`). The newest backup holds fewer than half of the accounts in the last
  good one, usually because the database restarted empty. The site looks normal, as the matches come back by themselves, but
  accounts, saved bets, calls and **self-exclusion breaks are gone**. Found at the next daily backup, so up to a day late.
  1. Close the site or sign-ups if you can: until it is fixed, people on a break can come back in.
  2. Nothing is being deleted: the copies stay until a good one is made. `npm run redis:backup-fetch` downloads the newest
     *good* copy, not the newest one.
  3. Restore it and set the newer breaks again (BACKUP_AND_RECOVERY.md). Accounts made since the restart are lost by a
     restore with `--replace`: dump the current database first.
  4. Call `POST /api/cron/backup` again. With the accounts back, the objective is met. In the first 6 minutes after a
     restore it can answer `skipped` (`locked`), as the copy holds the lock of the backup that made it: then call again.
  If the accounts were deleted on purpose, run `npm run redis:backup-accept`, then the backup again. For
  `scripts/redis-backup.sh` (exit code 3, `*.suspect.rdb`), run it once with `ACCEPT_FEWER_ACCOUNTS=1`.
- **Stale data (`bp_slate_age_seconds` high).** Admin console → Jobs for the failing step, then
  Sources for a provider returning errors. A provider outage is not fatal: the fetch builds the
  slate from the sources that answer. Re-run with Refresh now.
- **Results stay pending.** Usually missing provider keys (`FOOTBALL_DATA_API_KEY`,
  `THE_ODDS_API_KEY`) or a provider limit. Settlement is idempotent, so re-running it after the
  fix is safe.
- **Assistant errors.** `assistant_upstream_failed` lines; check the OpenRouter key and quota.
  An admin can switch the assistant off in Settings without a deploy.
- **Restart loop after a deploy.** `config_invalid` in the logs names the bad setting.
- **Suspected account compromise.** Admin console → Users → disable the account (ends every
  session at once). The user's own password change also ends every session.

## Routine tasks

### Taking out the offline worker

Visitors' browsers keep a small worker (`/sw.js`, iteration 148) that opens the site without a
connection. It asks the network first, so a normal deploy reaches everyone at once. If it ever has
to go, do not delete the file: browsers would keep the old one. In `vite.config.js` change
`offlineWorker()` to `offlineWorker({ retired: true })` and deploy. Each browser then removes the
worker and what it saved on its next visit. Keep that deployed for as long as visitors may return.

| Task | How | How often |
|---|---|---|
| Restore drill | BACKUP_AND_RECOVERY.md | quarterly, and after changing the scripts or the Redis version |
| Dependency updates | `npm outdated`, `npm audit`; CI fails on high-severity production advisories | monthly |
| Image rebuild (OS fixes) | `docker build` (runs `apk upgrade`); CI's Trivy step fails on fixable HIGH/CRITICAL | monthly, or when CI flags one |
| Review the source registry | admin console → Sources | when a source changes its layout (jobs show failures) |
| Refit the football model | "Weekly model refit" below | weekly, and after each `history:load` |

### Stopping the notices to phones

Set `PUSH_NOTICES=0` and restart or redeploy: nothing is sent and nobody can turn them on. People's choices are
kept. Do not delete `push:keys` in Redis: every device would stop getting notices until its owner next opens the site.

### Weekly model refit (M-14)

The site shows Dixon–Coles probabilities only for leagues where the model beat the closing
market in the backtest, and only while the fit is at most 14 days old (M-12). Without a weekly
refit, each league turns itself off after two weeks. That is safe, but the model disappears.
On the owner's machine:

1. `npm run history:load`: downloads this season's football-data.co.uk files. It obeys
   robots.txt, takes each file at most once a day and keeps the files private in
   `data/football-data-uk/`. Claude never runs this step.
2. `npm run model:names`: checks the share of covered fixtures whose teams match.
   - For each unmatched name that is really a team in the file, add an alias to
     `FDUK_ALIASES` in `shared/models/fduk-names.mjs`, with a test.
   - An unmatched team never gets a wrong forecast, only none.
3. `npm run model:fit`: backtests and fits each division, then writes
   `config/models/football-dc.json`. Read the per-division verdicts it prints.
   - Only `model` verdicts reach the site.
   - "market stays" is the expected answer for most leagues.
4. Commit `config/models/football-dc.json` on a branch and open a pull request. Merging deploys
   it; the file is in the function bundle through `vercel.json`'s `includeFiles: "config/**"`.
5. Check it arrived, after the next hourly fetch: open Data sources. Under Providers, the
   "BetPredict Model" row shows one of:
   - **ok**, with a count: model forecasts are on the slate;
   - **"No match today is in a league where tests show the model beats bookmakers' prices"**: the file
     loaded, but no league qualifies today;
   - **"Failed", "The published model file could not be read…"**: the file is there but unreadable or
     invalid. The fetch log has a `[model]` warning that says why;
   - **"Still being tested…"**: production has no model file. That is right until one is published;
     after publishing one, the file is missing from the deploy's function bundle.

A league can also turn itself off between fits (M-30). Settled matches with both a model and
a market forecast feed a live e-value test. Once the market has clearly beaten the model
(e-value ≥ 20, at most a 5 % false-alarm risk), the gate turns that league off. The Data
sources model row and the fetch log (`[model] … live monitor tripped`) say so. The league
returns with the next `model:fit`, if the backtest still says "model".

Status (2026-12-20): no model file is shipped yet. The chosen model is the static Dixon–Coles
fit; the dynamic challenger and the 50/50 blend did not qualify. The last refit (E0 only) said
`too_few`: 150 scored matches, 200 needed. Ship the file from the first refit that gives any
division a `model` verdict. Loading more divisions with `history:load` may qualify one sooner
than E0, which needs about five more rounds.

To turn the model off at once, delete `config/models/football-dc.json` in a pull request. Each
league then shows what it showed before: the market's probabilities, or none.

