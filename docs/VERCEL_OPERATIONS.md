# Running BetPredict on Vercel

## Background jobs and schedules

Vercel Schedules (`vercel.json` `schedules`), all in `Africa/Johannesburg`. Each one is a
POST with `Authorization: Bearer $CRON_SECRET`.

> **Active.** The owner paused all four schedules then in place on 2026-12-10 and resumed them on
> 2026-12-11 (`vercel schedules enable <name>`); `vercel schedules list` shows them `active`.
> - **Deploys:** Vercel docs say "A static schedule keeps the state you set across later
>   deployments", so merges and redeploys do not change that state.
> - **To pause again:** `vercel schedules disable <name> --scope belo-s-projects` for
>   `fetch-hourly`, `settle-hourly`, `summaries-overnight`, `summaries-daytime`, `backup-daily`, `accounts-daily`, `backup-missed`, `accounts-missed` and `notices-half-hourly`. While paused,
>   the site serves the data it has but gets no new matches, settlements, midnight tickets,
>   AI summaries or daily backups.

| Schedule | Cron | Endpoint | What it does |
|---|---|---|---|
| `fetch-hourly` | `1 * * * *` | `/api/cron/fetch` | 00:01 builds the new day's slate and tickets. Other hours refresh a slate 45 minutes old or more; otherwise skipped (`fresh`) |
| `settle-hourly` | `31 * * * *` | `/api/cron/settle` | settles finished matches |
| `summaries-overnight` | `*/15 0-3 * * *` | `/api/cron/summaries` | writes pending AI ticket summaries, 150 s at a time |
| `summaries-daytime` | `46 4-23 * * *` | `/api/cron/summaries` | hourly retry for tickets rebuilt after 04:00 (added 2026-12-12); a no-op when no summary is pending |
| `backup-daily` | `15 4 * * *` | `/api/cron/backup` | dumps Redis into the private Blob store `betpredict-backups` (cdg1), keeps 30 |
| `accounts-daily` | `45 4 * * *` | `/api/cron/accounts` | deletes accounts nobody uses (iteration 138). Off until `UNUSED_ACCOUNT_MONTHS` is set ([LEGAL_PAGES.md](LEGAL_PAGES.md)); until then it only notes from when an account without a recorded sign-in counts |
| `backup-missed`, `accounts-missed` | `15 5-9 * * *`, `45 5-9 * * *` | `/api/cron/backup-missed`, `/api/cron/accounts-missed` | runs the daily job when it has not succeeded that day: skipped at the lock, failed or never delivered (iteration 178); otherwise answers `skipped`, `done` |
| `notices-half-hourly` | `11,41 * * * *` | `/api/cron/notices` | sends the notices people asked for to their devices (iteration 151, `server/push-notices.mjs`). `PUSH_NOTICES=0` stops them |

- **Runs (when active):** 4,464 in a 31-day month, against 5,000 allowed on Hobby.
- **Timing:** Hobby adds up to 15 minutes of jitter. Production schedules start Active,
  preview ones Inactive.
- **Repeats are safe:**
  - one shared Redis lock (6 minutes) means a second call answers
    `{status:'skipped', reason:'locked'}`;
  - a fetch of a fresh slate is skipped;
  - every run writes a `cron:<task>` job record, visible in the admin console.
- **Answers:** 401 for a wrong token, 503 when `CRON_SECRET` is not set, 500 when the step
  fails, 200 otherwise.
- **Checking that schedules ran:** `vercel schedules list --scope belo-s-projects` (state
  `active`) and `vercel schedules executions list fetch-hourly --scope belo-s-projects`
  (`status` succeeded/failed, `firedAt`). The first scheduled settle on production
  succeeded at 10:35 UTC on 2026-12-10.
- **Running a job by hand:**
  ```
  set -a; . /home/belo/.config/betpredict/vercel-secrets.env; set +a
  curl -sS -X POST -H "Authorization: Bearer $CRON_SECRET" https://<production-host>/api/cron/fetch
  ```
  Or use GitHub Actions → "Scheduled endpoints" → Run. That needs the repository secret
  `CRON_SECRET` and the variable `APP_URL`.
- **Switching to GitHub Actions as the scheduler:** uncomment `schedule:` in
  `.github/workflows/schedule.yml` and remove `schedules` from `vercel.json`, or every job
  runs twice.

## Monitoring

**Checked on production, 2026-12-10.** `vercel logs` returns one JSON record per log line.
- `data.message` is the app's own JSON log line.
- `data.requestPath`, `data.requestId` and `data.level` let you filter.
- A Redis client error arrives as a plain `[redis] …` message at level `error`.

Recent problems only:

```
vercel logs --scope belo-s-projects --since 1h 2>/dev/null | python3 -c "
import sys, json
for l in sys.stdin:
    try: d = json.loads(l)['data']
    except Exception: continue
    if d.get('level') in ('error', 'warning') or '\"warn\"' in d.get('message', ''):
        print(d['timestamp'], d.get('requestPath'), d['message'][:160])"
```

Messages worth knowing:

| Message | Meaning |
|---|---|
| `request` | one per request: method, route, status, ms (level `error` when status ≥ 500) |
| `request_failed` | a handler threw; `error` names the cause, e.g. `redis: unreachable` |
| `[redis] connect …` | the Redis client could not connect |
| `rate_limit_store_fallback` | Redis unreachable, so the rate limits are per instance until it is back |
| `cron_unauthorized` | a scheduled endpoint got a wrong or missing token. Task and client IP are logged; the token never is (checked: a probe token appeared 0 times) |
| `settings_unavailable` | admin settings could not be read; defaults used |

Client IPs in these lines are the caller's public address, not Vercel's, because
`TRUST_PROXY=1` is set (checked on production).


- `vercel logs --scope belo-s-projects`: the last 30 minutes by default, `--since 1h` for
  more, `--json` for machine-readable output.
  - The app logs one JSON line per event.
  - Look for `cron_unauthorized` (a wrong token; the token is never logged), `auth_failed`,
    job start and finish, and `[redis]` connection errors.
- `vercel inspect <url>`: build state and build log.
- `/api/health`: 200 `{"status":"ok","redis":true}`, or 503 `degraded` when Redis can't be
  reached within 2 s. `/api/live` is 200 whenever the function runs.
- `/api/metrics` (bearer `METRICS_TOKEN`): counters are **per function instance**, so do
  not read them as site totals.
- Speed Insights and Web Analytics are not on. They would add a client script, so only
  with the owner's agreement.

## Troubleshooting

| Symptom | Likely cause | Check / fix |
|---|---|---|
| Every API call gives 503 `{"error":"config_invalid"}` | a required variable is missing or invalid (e.g. `CRON_SECRET` under 16 characters, bad `MFA_KEY`) | `vercel logs`: the error names the variable, never its value. Fix it and redeploy |
| `/api/health` 503, `"redis":false` | Redis unreachable, or `REDIS_URL` missing | `vercel env ls`; the provider's console; `[redis]` lines in the logs |
| `[redis] ERR … reached current Fixed plan limits` in the logs | the database's plan quota is used up (Upstash, 2026-12-17): every command is refused | upgrade the plan, or move to another Redis and restore the newest backup (`docs/VERCEL_DATABASE.md`) |
| `[redis] OOM command not allowed` in the logs | the 30 MB Redis Cloud database is full (`noeviction`) | `INFO memory`; `npm run repack-slates` if old slates are unpacked; move to a bigger database (OA-11) |
| Tickets show "The AI summary is still being written" after 04:00 | the summaries runs failed or hit the model's limit | `cron:summaries` jobs in the admin console; call `/api/cron/summaries` by hand; lower `ACCA_AI_MAX` |
| No new slate in the morning | the 00:01 fetch failed or was skipped | `cron:fetch` job records and `vercel logs --since 12h`; run the fetch by hand |
| Admin "Refresh now" gives 503 | expected on Vercel | use `/api/cron/fetch` |
| A deep link gives 404 | the SPA rewrite is missing | `vercel.json` rewrites; the config test |
| Preview URL asks for a Vercel login | Deployment Protection (expected) | `vercel curl <url>` |
| `403` HTML with `x-vercel-mitigated: challenge` | Vercel's platform protection is challenging that IP, e.g. after a burst of requests (seen 2026-12-10 after 125 parallel calls) | browsers pass the challenge automatically; scripts are blocked until it lifts. Do not load-test production from your own IP |
