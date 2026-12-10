# Ralph task: today's predictions and settled results always show

Follow the iteration protocol in `PROMPT.md` §0 (orient, baseline, tests first, implement,
`npm run verify`, update `BUILD_STATUS.md` and `TEST.md`, commit, stop) and its
non-negotiable rules in §4. This file replaces PROMPT.md's backlog for this loop only.

## The problem (reported 2026-12-07)

The running app (`npm run server` on :3001, `npm run dev` on :5173, Redis on 6379) shows the
**2026-12-05** slate. Today's matches are missing and the user cannot see **settled
results** (won / lost / void) for past matches.

Known facts at the start:

- No cron job is installed (`crontab -l` → "no crontab"), so `scripts/daily-update.sh`
  (`fetch-predictions.mjs` then `settle.mjs`) never runs on its own.
- `public/data/history/` holds only 2026-12-04 and 2026-12-05.
- The snapshot's top-level keys are `schemaVersion, generatedAt, slateDate, totals, sources,
  ingest, sports, statsMeta, accumulators, accumulatorsMeta`.

## Goal

1. **Find the root causes**, not only the missing cron. Use systematic debugging: run
   `npm run fetch` and `npm run settle` yourself and read their output. Check, at least:
   - Does `fetch-predictions.mjs` produce a slate for today's date (time zone: the slate date
     must be the user's local date, Africa/Johannesburg)? Do providers return matches, or do
     they fail silently?
   - Does `settle.mjs` grade finished matches from previous slates (not only today's), write
     results to Redis and re-materialise `public/data/history/*.json` and stats?
   - Does the server/UI read the newest slate from Redis, or a stale static file? Does any
     cache (server memory, HTTP cache headers, service worker, React state) keep old data?
   - Where in the UI are settled results shown (Results / history / track record pages),
     and do they render won/lost/void once the data has them?
2. **Fix each cause in code, with tests first** (Vitest; mock `fetch`, never hit the network
   in tests).
3. **Keep data fresh without manual runs.** Add a server-side refresher in the API process:
   - On start-up and then on an interval (env `AUTO_UPDATE_MINUTES`, default 60; `0`
     disables), if the newest slate's date is before today, or its `generatedAt` is older
     than the interval, run fetch then settle; otherwise run settle only (results land during
     the day).
   - Only one run at a time (a lock, also in Redis so two servers don't both run).
   - Failures are logged and retried next tick, never crash the server.
   - Expose the last run's status, time and error in an existing admin/health endpoint.
   - Document `AUTO_UPDATE_MINUTES` in `.env.example` and the README.
   - Do **not** install a crontab entry; `scripts/setup-cron.sh` stays an opt-in for the user.
4. **The UI says how fresh the data is**: show the slate date and "updated N min ago"; when the
   slate date is not today, show a clear notice instead of silently showing old matches.
5. **Run it for real**: run `npm run update` once, confirm today's slate (2026-12-07 or the
   current local date) exists in Redis and in `public/data/predictions.json`, and that matches
   from 2026-12-04/05 now show settled outcomes. Restart the API and Vite dev servers so the
   running app picks up the changes, and check the pages in the browser (Playwright from the
   scratchpad is fine; the age gate's localStorage key is `bp.age18`).

## Rules

- Never fabricate matches, tips or results. If a provider returns nothing, show that honestly.
- Respect each provider's robots.txt and terms, as the existing code does.
- Never place bets or touch real betting accounts. Never commit `.env` or secrets.
- Keep `npm run verify` green (lint, coverage gate 85 %, build).

## Tests (add to TEST.md as `FRESH-*`, tick them when they pass)

- FRESH-01 ★ The slate date is the Africa/Johannesburg local date (test near midnight UTC).
- FRESH-02 ★ `settle` grades finished matches on earlier slates and updates their history files.
- FRESH-03 ★ The refresher fetches when the slate is from an earlier day, settles only when it
  is today's, does nothing when disabled, and never runs twice at once.
- FRESH-04 A refresher failure is logged and reported in the status endpoint; the server stays up.
- FRESH-05 ★ The API serves the newest slate after a refresh without a restart (no stale cache).
- FRESH-06 ★ UI: settled legs show won/lost/void; a stale slate shows the "not today" notice.
- Every root cause you find gets its own regression test.

## Iteration plan (max 2)

- **Iteration 1:** diagnose (record each root cause in `BUILD_STATUS.md`), fix the
  fetch/settle/serving causes, FRESH-01, 02, 05 and the regression tests. Run
  `npm run update`. Verify, commit.
- **Iteration 2:** the refresher, the freshness UI, FRESH-03, 04, 06, docs. Restart the
  servers and confirm in the browser that today's matches and settled results show. Record
  the manual check. Verify, commit.

When FRESH-01..06 pass, `npm run verify` is green, and the running app shows today's slate and
settled results for earlier days, end the loop in this order:

1. As your **last tool call**, run `rm -f .claude/ralph-loop.local.md`. The stop hook checks
   that file first, so the session stops even if the hook misses the promise (it reads the
   session log and can run before your last message is written there). This is the same as the
   user running `/ralph-loop:cancel-ralph`.
2. Then end your final message with this line, with no tool call after it:

<promise>FRESH DATA DONE</promise>

Never output that phrase or remove the state file otherwise.
