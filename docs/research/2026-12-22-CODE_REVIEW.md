# Code review, 2026-12-22 (read-only, evidence-based)

Scope: settlement and grading, money and odds math, dates, track record, auth and routes,
reliability of the pipeline steps, caching, frontend storage, and tests. I checked each finding
against "Open items: the single register" in `ENTERPRISE_PROGRESS.md` and the rest of that file.
Free vs Pro tiers are out of scope. Scratch scripts used to confirm findings are in
`/tmp/claude-0/s/570008459259/scratchpad/` (`lookup.mjs`, `grade.mjs`, `slip.mjs`, `drip.mjs`).

## Summary

| Severity | Count |
|---|---|
| P0 | 0 |
| P1 | 4 |
| P2 | 5 |
| P3 | 6 |

Top 5:

1. **P1. Results are looked up by team names only, with no date.** A match on today's slate
   that has not started can be settled with the score of an earlier game between the same
   teams: the first leg of a two-legged tie (reversed), an NBA playoff game 1, or a league game
   and a cup game. Confirmed by running.
2. **P1. Grading ignores the period and the unit of a market.** "Half Time Result", "First Half
   Winner", "1st half goals", "Total Corners" and "Arsenal total goals" are graded as the
   full-time result or match goals. The Sports Mole parser also turns "First half goals: Over
   1.5" into full-match Total Goals. Confirmed by running.
3. **P1. Saved and tracked slips grade quarter-line totals as whole wins or losses.** "Over
   2.75" on a 3-goal match pays as a full win in the Builder and Tracker, while the ledger says
   half-won. European Handicap legs are void in slips but graded in the ledger. Confirmed by
   running.
4. **P1. Football-data.org's `score.fullTime` is taken as the 90-minute score.** For a cup or
   Champions League knockout that went to extra time or penalties, it includes those goals.
   Every other results source already refuses such scores. Plausible (from the provider's
   API, not run).
5. **P2. The HTTP helper's timeout stops covering the request once the headers arrive.**
   Reading the body has no time limit and no size cap. Combined with settle's sequential loop
   over 31 days, one slow source can push a run past Vercel's 300 s limit. Confirmed by
   running.

## Findings

### P1

#### F1. Final scores are matched on team names, not on the date (settlement of games not yet played)

- **Where:** `scripts/lib/settlement.mjs:34-37` (`lookup`: exact key, then the reversed key,
  neither checked against a date). `scripts/lib/results.mjs:81-89` (`addResult`: the map key is
  `normName(home)|normName(away)`, no date). `scripts/lib/settlement.mjs:102-108` (`settleSlate`
  settles every retained slate, today's included, and does not check the kick-off).
  `scripts/lib/results.mjs:196` (manual overrides `"Home|Away"` carry no date either).
- **What is wrong:** the results map holds every final score of the window (31 days of
  TheSportsDB and football-data.org, the whole OpenLigaDB season, 3 days of The Odds API),
  keyed by team names only. A pending match whose pairing already has a final score in that
  window takes that score.
- **Failure scenario (run):** football-data.org has Chelsea 2-0 Arsenal on 2027-02-17 (first
  leg). Today's slate (2027-02-24) has Arsenal v Chelsea, kick-off 20:00 UTC. A settle run at
  10:00 UTC gives `{ status: 'lost', score: '0-2', tipResults: ['lost'] }`, ten hours before
  kick-off (`scratchpad/lookup.mjs`). Settled headlines are never re-graded (`settleMatch`), so
  the wrong grade is permanent. It reaches the stats, the archive, BetPredict tickets
  (`gradeLeg`), and tracked bets, whose results are stored (`gradeWithStored`). Basketball hits
  the same order exactly: NBA playoff games 1 and 2 are at the same arena two days apart,
  inside The Odds API's 3-day window. Two sources reporting two different games with the same
  pairing are also logged as a "conflict", and the first score is kept.
- **Severity:** P1. **Confidence:** confirmed by running.
- **Fix:** keep each result's local date in the map key, or check `ResultRow.date` against the
  match's kick-off date (or slate date, +1 day) for exact-key and reversed hits too. Never
  settle a match whose `kickoffUtc` is in the future.

#### F2. A market's period and unit are not checked when grading (half-time, corners, team totals)

- **Where:**
  - `shared/predictions.mjs:46-48`: `isResultMarket` matches `/result|moneyline|winner/`.
  - `shared/predictions.mjs:376-385`: `settleTip` totals match `/total|goals|points|over\/under/`,
    with only "team goals" excluded.
  - `shared/predictions.mjs:73`: `namedOutcome` returns `'draw'` whenever the pick contains
    "draw".
  - `shared/accumulators.mjs:62-69`: `isGradable` uses the same regexes, so such tips become
    slip options and ticket legs.
  - `scripts/lib/providers.mjs:295-296`: Sports Mole `extractTipLines` maps any market
    containing "goals" plus an over/under pick to `Total Goals`.
- **Failure scenarios (run, `scratchpad/grade.mjs`), with Arsenal v Chelsea:**
  - "Half Time Result: Draw" at 2-1 FT is graded **lost** from the full-time score. "First Half
    Winner: Arsenal" is graded **won**.
  - "1st half goals: Over 0.5" at 0-1 is graded **won**. "Second half - total goals: Under 1.5"
    at 3-1 is graded **lost**.
  - "Total Corners: Over 9.5" at 2-1 is graded **lost** (against goals), counted under
    "Corners" in the backtest. "Total cards: Under 3.5" is graded **won**.
  - "Arsenal total goals: Over 1.5" at 2-1 is graded as a match total (**won**).
  - Match Result "Draw or Arsenal" at 2-1 is graded **lost**, and "Arsenal to win or draw" at
    2-1 would be lost too: the word "draw" wins.
  - Sports Mole HTML "Tip 1: First half goals: Over 1.5" and "Tip 2: Arsenal goals - Over 1.5"
    both parse as `Total Goals / Over 1.5`.
- **Note:** bettingexpert is safe: `marketOf` puts unknown codes under "Other (code)". The
  Sportskeeda shape seen in `public/data/predictions.json` ("Over 10.5 corners: Yes") is
  correctly void. The exposure is free-text markets, Sports Mole today and any new source
  later.
- **Severity:** P1 (wrong grades in the public track record). **Confidence:** confirmed by
  running (synthetic inputs; how often the live Sports Mole text has these shapes is not
  measured).
- **Fix:** grade a market only after canonicalising it. Treat any market that names a period
  (half, 1st/2nd, quarter, period, inning, "HT") or a non-goal unit (corner, card, booking,
  shot, foul) as void. Have `extractTipLines` keep the original market when it names a half or
  a team. In result markets, treat "X or draw" as double chance.

#### F3. Slips and tracked bets grade quarter-line totals as whole bets (inconsistent with the ledger)

- **Where:** `shared/slip.mjs:635-653` (`gradeSlipLeg` sends everything except DC, DNB, AH and
  correct score to `settleTip`). `shared/predictions.mjs:307-312`: only `gradeTip` handles
  quarter totals and European handicap.
- **Failure scenario (run, `scratchpad/slip.mjs`):** a slip leg "Total Goals: Over 2.75" on a
  2-1 match grades `won` in the slip and `half-won` in the ledger. "Under 2.75" grades `lost`
  against `half-lost`. With a 10.00 stake at 1.90, `settleSlip` returns 19.00 instead of the
  14.50 a bookmaker pays (half at 1.90, half refunded). "European Handicap: Arsenal -1" is
  `void` in the slip and `lost` in the ledger. `isGradable` accepts "Over 2.75", so the
  Builder offers such a leg. Tracked results are persisted (`cleanResults`), so the wrong
  figure stays after the slate expires.
- **Severity:** P1 (money figures shown to the user). **Confidence:** confirmed by running.
- **Fix:** in `gradeSlipLeg`, call `gradeTip` instead of `settleTip` for the remaining markets.
  It already returns half grades, which `legFactor` and `payoutCents` support. Add a test for
  quarter totals and European handicap in `tests/shared/slip.test.mjs`.

#### F4. football-data.org scores after extra time or penalties are taken as 90-minute scores

- **Where:** `scripts/lib/results.mjs:151-154` (`m.score.fullTime` whenever `status ===
  'FINISHED'`).
- **What is wrong:** in football-data.org v4, `score.duration` is `REGULAR`, `EXTRA_TIME` or
  `PENALTY_SHOOTOUT`. For the last two, `fullTime` includes the extra-time goals (and, for
  shootouts, the penalties), and `regularTime` holds the 90-minute score. Every other source
  refuses such scores (TheSportsDB AET/PEN `results.mjs:219-222`; OpenLigaDB `NOT_90_MINUTES`;
  Statarea `EXTRA_TIME_POSSIBLE`); this one does not.
- **Failure scenario:** a Champions League round-of-16 second leg (free-plan competition) is
  1-1 after 90 minutes and 2-1 after extra time. "Draw", "Under 2.5" and BTTS picks are graded
  on 2-1, so the Draw tip is lost instead of won. Euros and World Cup knockouts are affected the
  same way.
- **Severity:** P1. **Confidence:** plausible (from the provider's documented v4 response, not
  fetched; no test covers `duration`).
- **Fix:** use `score.regularTime` when `score.duration !== 'REGULAR'`, or skip those matches,
  as the other sources do. Add a fixture with `duration: 'EXTRA_TIME'`.

### P2

#### F5. The fetch timeout does not cover the response body, and there is no size cap

- **Where:** `scripts/lib/http.mjs:29-46`, 53-55 (`clearTimeout` in `finally` before `getHtml`
  calls `.text()`).
- **Failure scenario (run, `scratchpad/drip.mjs`):** a server sends headers, then drips one byte
  every 500 ms. `getHtml(url, { timeoutMs: 300, retries: 0 })` resolves after **3,020 ms**. A
  source that stalls mid-body holds a fetch or settle step until the platform kills it, and an
  unexpectedly large page is read whole into memory.
- **Severity:** P2. **Confidence:** confirmed by running.
- **Fix:** read the body inside the `try` before clearing the timer (`const text = await
  res.text()`), or keep the abort timer until the body is consumed. Cap the bytes read (for
  example, stream and stop at 5 MB).

#### F6. A settle run has no overall time limit, and its network calls run one at a time

- **Where:**
  - `scripts/lib/results.mjs:214-230`: TheSportsDB is called once per retained date, in
    sequence, with `timeoutMs: 15000` and `retries: 1`.
  - `scripts/settle.mjs:41-60`, 201: Sports Mole lookups, `COMPETITION_LOOKUPS = 25`
    sequential `getHtml` calls with the defaults (20 s, 2 retries).
  - SoccerVital and Statarea pages are also sequential.
- **Failure scenario:** with TheSportsDB slow but not down, 31 days × (15 s + 0.8 s + 15 s) ≈
  **955 s** for that loop alone, against the 300 s Vercel function limit
  (`server/cron.mjs:3`). The step is cut off: `run()` never reaches `closeJob`, so the `settle`
  job stays `running`, nothing is archived, and no match settles. This repeats on every
  scheduled run while the source is degraded. F5 makes it worse.
- **Severity:** P2. **Confidence:** confirmed by reading.
- **Fix:** give `run()` a deadline (for example, 240 s on Vercel) checked between sources and
  pages. Fetch TheSportsDB days with a small concurrency, and only for dates with unsettled
  football matches. Close the job as `partial` when the deadline is hit.

#### F7. A stored summary can pair a new slate revision with old data, and is then served for up to 35 minutes

- **Where:** `server/app.mjs:257-277` (`summarised`, `statsFor`, `datesIndex`) and 288-295
  (`loadRetained` is cached in process for `cacheTtlMs`, 15 s).
- **What is wrong:** `summarised` reads the current `slate:rev` from Redis, then computes from
  `loadRetained()`, which may return slates cached in process before that revision was
  written. The result is saved as `{ rev: <new>, value: <old data> }`. Every instance then
  trusts it while `rev` matches, for up to `SUMMARY_MAX_AGE_MS` (35 min).
- **Failure scenario:**
  1. Instance A served `/api/slate` 10 s ago, so `retained` is warm.
  2. A settle run on another instance or process (cron, the CLI's `daily-update.sh`) writes
     slates, and `rev` goes from 41 to 47.
  3. A `/api/stats` request reaches A. The in-process `stats:31` entry has expired, the stored
     summary's rev is 41 against 47, so A computes from the 10-second-old slates and saves rev
     47.
  4. `/api/stats` and `/api/dates` on every instance show the pre-settlement figures until the
     next slate write or 35 minutes pass.

  On Vercel, `warmSummaries` on the cron instance usually overwrites this, but A's save is
  fire-and-forget and can land after it. The CLI and container runs have no warm step.
- **Severity:** P2 (stale public numbers). **Confidence:** confirmed by reading.
- **Fix:** have `loadRetained` read `rev` before loading the slates and return it. Use that
  rev, not a fresh `getRev()`, when saving the summary. Alternatively, include `rev` in the
  in-process cache key.

#### F8. A second sign-in factor can be guessed from many addresses without limit

- **Where:** `server/auth.mjs:232-240` (the sign-in limit is per `IP|email`) and 293-298 (a
  wrong code is logged but not counted against the account). `server/mfa.mjs:29-36` (window 1,
  so 3 valid 6-digit codes at a time).
- **Failure scenario:** an attacker with a user's password (reused or phished) sends sign-ins
  with guessed TOTP codes. Each IP or IPv6 /56 gets 10 tries per 15 minutes. With 1,000
  addresses, that is about 40,000 guesses an hour against roughly 3 in 10⁶ valid codes, so a
  match is expected in about 8 hours. Nothing locks the account or raises an alert.
  Administrators are the obvious target.
- **Severity:** P2. **Confidence:** confirmed by reading (the attack rate is arithmetic, not
  run).
- **Fix:** add a per-account counter of failed second-factor attempts (for example, 10 an hour,
  then refuse codes for 15 minutes; recovery codes too), keyed by user id and shared through
  Redis like the other limiters. Alert on `auth_failed reason=code` bursts.

#### F9. The admin "Refresh now" and the host cron script run fetch and settle without the shared Redis lock

- **Where:** `server/admin.mjs:160-166` (`refresher.start`, no `acquireLock`).
  `scripts/daily-update.sh:25-27` (runs both scripts directly). Only the auto-updater
  (`server/auto-update.mjs:101`) and the cron routes (`server/cron.mjs:83`) take `lock:refresh`.
- **Failure scenario:** in the container route with two API replicas, or with
  `setup-cron.sh` installed alongside the API's automatic updater, an admin refresh on replica
  A runs settle while the auto-updater on replica B runs fetch. Both read the same slate and
  `saveSlate` it whole. The later write drops the other's changes: fresh results or the new
  tips. The in-process `current` guard only covers one process.
- **Severity:** P2 (P3 while production runs on Vercel only, where the admin refresh is not
  offered). **Confidence:** confirmed by reading.
- **Fix:** take `lock:refresh` around `refresher.start` in the admin route (answer 409 when it
  is held), and in `fetch-predictions.mjs` and `settle.mjs` when they run as CLIs (or in
  `daily-update.sh`).

### P3

#### F10. The CDN serves cached prediction API responses to a browser on a self-exclusion break

- **Where:** `server/app.mjs:118` (`PUBLIC_CACHE`: `CDN-Cache-Control: max-age=60,
  stale-while-revalidate=300` on `/api/slate`, `/api/dates`, `/api/stats`, `/api/backtest`,
  `/api/accumulators/history`) and 372-376 (the break is enforced inside the function).
- **What is wrong:** the register's iteration-62 note says the static `/data/*.json` files skip
  the check, and that the break "is enforced on the API". But cached API GETs are answered by
  Vercel's edge without running the function, and nothing varies on the cookie. A browser
  carrying `bp_break` (or a signed-in excluded account) that calls `/api/slate` directly gets
  the cached 200.
- **Severity:** P3 (the app's break screen still shows, and the data is public).
  **Confidence:** plausible (the Vercel edge behaviour is not checked on the deployment).
- **Fix:** record this as a known limit next to the `/data` note, or send `Vary: Cookie` (which
  costs the CDN hit rate). Checking `curl -H 'Cookie: bp_break=…'` against production would
  settle it.

#### F11. The sign-in limiter writes email addresses into Redis key names

- **Where:** `server/auth.mjs:238` (key `${ip}|${email}`) and `server/rate-store.mjs`
  (`rl:login:<key>`).
- **Failure scenario:** every address tried at sign-in, registered or not, sits in plain text in
  Redis key names for 15 minutes. It is visible to `redis-cli KEYS` and can reach a backup taken
  then (`cron:backup`). The project already hashes addresses in `exclusion:email:{sha256}` for
  this reason.
- **Severity:** P3 (privacy). **Confidence:** confirmed by reading.
- **Fix:** use a keyed hash of the email (HMAC with a server secret) in the key.

#### F12. TOTP replay and recovery-code reuse are checked without compare-and-set

- **Where:** `server/auth.mjs:330-348` (`useSecondFactor` reads `user.mfa`, checks, then
  `updateUser`).
- **Failure scenario:** two sign-in requests with the same TOTP code or the same recovery code,
  sent in parallel, both pass the `lastStep` and recovery check before either write lands, so a
  one-time code works twice. This needs the password and a captured code, so the impact is
  small.
- **Severity:** P3. **Confidence:** confirmed by reading.
- **Fix:** record the step or code atomically (a Redis `SET NX` on `mfa:used:<user>:<step|hash>`
  with a short TTL) before accepting it.

#### F13. Importing accumulators accepts leg results from the client

- **Where:** `server/accumulators.mjs:109` (`saveAccumulator(uid, { ...it, clientId })` keeps
  `it.results`) and `scripts/lib/db.mjs:524` (`cleanResults` keeps any final grade for a leg
  key).
- **Failure scenario:** `POST /api/accumulators/import` with `results: { <legKey>: 'won' }`
  stores a win for a leg whose match is pending or expired. The router's own comment says
  results "come from grading, never from the client" (`PUT` strips them; `POST /` sets `{}`).
  The effect is limited to the user's own tracker totals.
- **Severity:** P3. **Confidence:** confirmed by reading.
- **Fix:** drop `results` on import as `POST /` does, or keep only those the live grade
  confirms.

#### F14. Concurrent questions in one conversation can lose messages

- **Where:** `scripts/lib/db.mjs:637-648` (`appendMessages`: read, then write the whole record,
  no lock or version check).
- **Failure scenario:** two tabs ask in the same conversation at once. Both read N messages and
  each writes N+2, so one question-and-answer pair is lost.
- **Severity:** P3. **Confidence:** confirmed by reading.
- **Fix:** use the same `ver`-checked write as `updateAccumulator`, or store messages in a Redis
  list (`RPUSH` + `LTRIM`).

#### F15. The assistant keeps calling the model after the client has gone

- **Where:** `server/app.mjs:664-686` and `server/assistant.mjs` (up to `MAX_TOOL_ROUNDS_LIMIT`
  8 rounds × 45 s `timeoutMs`; nothing listens for `req.on('close')`).
- **Failure scenario:** a user closes the panel mid-answer. The function keeps making model
  calls, up to 6 minutes of rounds against the shared 50-a-day free allowance (which the
  iteration-76 debt note says the mixed summaries also draw on), and Vercel cuts it off at
  300 s.
- **Severity:** P3. **Confidence:** confirmed by reading.
- **Fix:** pass an `AbortSignal` tied to `req`/`res` `close` into `chat`/`chatStream`, and bound
  the total time of a reply (for example, 120 s).

## Test gaps (critical paths without a failing test for the behaviour above)

- `lookup` and `settleSlate` have no test with an earlier score for the same or reversed
  pairing, or with a kick-off in the future (F1).
- `gradeSlipLeg` is not tested with quarter totals or European handicap (F3); the existing
  quarter-line test (`tests/shared/slip.test.mjs:431`) covers Asian handicap only.
- `footballDataResults` is not tested with `duration: 'EXTRA_TIME'` or `'PENALTY_SHOOTOUT'`
  (F4).
- `fetchWithRetry` and `getHtml` have no slow-body test (F5).
- `settleTip` and `isGradable` have no negative cases for half-time, period, corners, cards or
  team-total markets, and no "X or draw" pick in a result market (F2).

## Already tracked (found in review, listed in the register or the progress file)

- The static `/data/*.json` snapshots skip the self-exclusion check on Vercel (Phase 4,
  iteration-62 limits).
- `updateAccumulator`'s lock is per process; several processes would need WATCH (B-20, noted in
  `db.mjs`).
- `ADMIN_REQUIRE_MFA` is off ("Decisions for the owner").
- One Redis without a replica; logs to stdout only; metrics per process ("Needs a deployment
  decision").
- The terms of bettingexpert's tipster pages have not been reviewed ("Decisions for the
  owner").
- The mixed summaries and the assistant compete for the 50-a-day free model allowance
  (iteration-76 debt).
- The B-14 undated 9 Dec games ("Code and test debt").

## What looked solid

- **Money:** `shared/money.mjs` uses BigInt decimals, rounds once, and handles half grades in
  `payoutCents`.
- **Auth basics:**
  - scrypt hashing, with a dummy hash for unknown emails (no timing leak).
  - Session tokens stored hashed.
  - SameSite=Lax cookies plus the CSRF header, with CORS limited to GET.
  - Constant-time bearer checks for cron and metrics.
  - Admin self-change refused; the last-admin delete guarded.
- **Routes:** owner-scoped records return 404 for another user's ids; idempotency keys are
  scoped to the user, method and path.
- **Redis:** locks are released with a compare-and-delete Lua script. Slates are validated on
  write and on read, and corrupt values are logged rather than thrown.
- **Scrapers:** the URLs they follow are pinned to fixed origins (Sports Mole, SoccerVital and
  Statarea regexes), so following scraped links carries no SSRF risk. External links in the UI
  come from the same pinned origins.
- **Slate merging:** settled matches keep their tips frozen in `carryForward`, so `tipResults`
  stays aligned by index.
- **Grading rules:** the regulation-time rules are correct (`regulationGrade`): an under at the
  final whistle stands, and a result stands only beyond the overtime margin.
- **Response bodies:** they are built once per cache period with an ETag and Brotli, and the
  in-process cache is bounded.
- **Frontend:** `localStorage` reads are guarded and sanitised (`sanitizeSlip`), and there is
  no `dangerouslySetInnerHTML`.
