# BETPREDICT hardening backlog

Status: `open` / `done` / `blocked`. Priority P0 (security hole, data corruption, broken
build) > P1 (auth, authz, critical business logic, reliability) > P2 (performance,
maintainability, UX, accessibility) > P3 (features, integrations, analytics).

Discovery (iteration 1) found **no P0**. The baseline is green, `npm audit` shows 0
vulnerabilities, and every saved-bet read and write checks the owner.

## P1

### B-01 Money figures use floating point with a half-way rounding error · done (`15f5381`)
- **Where:** `shared/slip.mjs` (`r2 = Math.round(n*100)/100`, `slipSummary`, `settleSlip`,
  `settleTracked`, `trackerSummary`, `profitSeries`). Stakes are not limited to 2 decimal places
  (`isValidStake`).
- **Risk:** returns, profit and ROI shown to users can be off by a cent. Example:
  `Math.round(1.005*100)/100 = 1` (1.005 is stored as 1.00499…). Sums of many bets drift
  before the final rounding. Odds × stake products carry binary error. The prompt's rule is
  exact decimal arithmetic for money and odds.
- **Fix:** a `shared/money.mjs` with integer minor units. Odds are scaled to integers with
  BigInt, and products round half-up exactly. Stakes are validated to ≤ 2 dp. `slip.mjs` uses
  it everywhere money is computed. Display stays the same for values that were already right.
- **Verify:** unit tests for 1.005-type half-way cases, long sums (0.1 × 1000), void and
  half-won/half-lost legs, extreme odds (1.01, 1000, 30 legs), stake 0/negative/3 dp rejected,
  cash-out; existing slip/tracker tests unchanged.

### B-02 Multi-key writes are not atomic · done (`f6989b9`); user deletion still sequential, see B-18
- **Where:** `scripts/lib/db.mjs`: `saveAccumulator` (count check, then `set` and `zAdd`),
  `deleteAccumulator`, `createConversation`, user deletion, job records.
- **Risk:** a crash or connection drop between the two writes leaves an orphan record or a
  dangling index entry. Two concurrent saves can both pass the `MAX_SAVED_PER_USER` check.
- **Fix:** add a `multi()`/transaction primitive to the kv interface. `redisKv` uses
  `MULTI/EXEC`; `memoryKv` applies the batch at once. Use it for record+index writes. Enforce the
  per-user limit inside the transaction (or check the count after adding and roll back).
- **Verify:** kv contract tests for `multi` on both implementations; a db test where the second
  write fails leaves no partial state; concurrent saves at the limit cannot exceed it.

### B-03 Registration has no dedicated throttle · done (`14919aa`)
- **Where:** `server/auth.mjs` `POST /api/auth/register`. Only the global 120/min `/api` limit
  applies; login has 10 per 15 min.
- **Risk:** automated account creation (each one costs scrypt CPU and Redis keys).
- **Fix:** a register limiter, e.g. 5 per hour per client IP, with the same JSON 429 shape as
  login.
- **Verify:** server test: the 6th registration from one IP within the window gets 429 and no user
  is created; another IP is unaffected.

### B-08 Edits to a tracked bet's stake / cash-out leave no audit trail · done (`7c59725`)
- **Where:** `scripts/lib/db.mjs` `updateAccumulator`, `server/accumulators.mjs` PUT.
- **Risk:** once stake, cash-out or placedAt change, the old values are lost. P/L history cannot be
  reconstructed or explained (prompt: stake/settlement operations need an audit trail).
- **Fix:** append `{ at, field, from, to }` entries to an `audit` list on the record when money
  or placement fields change (bounded, e.g. last 50). Return it to the owner only.
- **Verify:** db tests: changing stake/cashOut/placedAt appends entries; name/legs-only edits do
  not; the list is capped; another user cannot read it.

### B-09 Settlement idempotency is not pinned by a test · done (`fb8adc6`): already idempotent, now pinned
- **Where:** `scripts/lib/settlement.mjs` `settleSlate`, `shared/mixed.mjs` `stampMixedResults`,
  tracked-bet leg results.
- **Risk:** the settle job runs every hour. A re-run must not regrade, double-count or flip
  results.
- **Fix:** add a test that runs settlement twice on the same inputs and checks the output is
  identical, that the second run reports 0 newly settled, and that a later correction is the
  only way a grade changes. Fix if it fails.
- **Verify:** that test.

## P2

### B-04 Concurrent edits of one saved accumulator: last write wins · done (`dcbfcd5`); multi-process locking is B-20
- **Where:** `PUT /api/accumulators/:id`. **Fix:** optional `If-Match: updatedAt` returning
  409 on mismatch. **Verify:** server test.

### B-05 No request correlation id · done (`3687edd`)
- **Where:** `server/app.mjs` logging. **Risk:** an error log line cannot be tied to a request or
  user report. **Fix:** assign `X-Request-Id` (accept a well-formed incoming one), include it
  in every log line for the request and in 500 responses. **Verify:** server test.

### B-06 No type checking · done (`d6740e1`): `shared/` checked; server/scripts/src not yet (B-19)
- **Where:** whole repo (JS). **Fix:** `tsc --noEmit --checkJs` over `shared/` first
  (dev-only `typescript`; justify in PROGRESS.md), add `npm run typecheck` and run it in CI.
  **Verify:** the command passes in CI.

### B-07 No backup / restore / rollback runbook for Redis · done (`4ded389`): scripts plus docs/operations.md, rehearsed 2026-12-09
- **Where:** README "Deploying to production". `scripts/redis-up.sh` enables AOF, but nothing
  documents snapshots, restore, or app rollback. **Fix:** a runbook (RDB/AOF backup schedule,
  restore drill, release rollback). **Verify:** steps run against the local container.


### B-15 Heavy tests time out under CPU load · open (e2e UI-RESP-01 fixed in `626d649`; node tests 20 s in `51d9212`). Still seen in loop 2 at load ~5-6 with dev servers and a browser running: 1-2 UI cases per full run (timeouts, and one `findBy` 1 s wait), each passing alone and in a UI-only rerun. CI (a quiet runner) passes. Seen again in iteration 5: at load average ~9-11, 2 then 14 vitest cases hit the 5 s limit (all timeouts, no wrong results); the same suite passed 1149/1149 at load ~5. Fix: raise `testTimeout` for the heavy files, or run UI and node projects with fewer workers in CI
- `tests/ui/compare.test.jsx`, `tests/scripts/dixon-coles.test.mjs`,
  `tests/scripts/create-admin.test.mjs`, `tests/shared/calibration.test.mjs` exceeded the 5 s
  default with dev servers running (2026-12-09); they pass alone. **Fix:** per-test timeouts or
  a cheaper scrypt cost in tests. **Verify:** suite passes with the dev servers running.

### B-16 CI lacks e2e and runs only on pushes to `main` and on PRs · done (`8d0e28a`)
- **Fix:** an e2e job (Playwright, chromium) on PRs. **Verify:** workflow lint/dry run.

### B-18 User deletion writes many keys in sequence · done (`db7cd9c`)
- **Where:** `scripts/lib/db.mjs` `deleteUser`. It revokes sessions, then deletes accas, convs,
  indexes, the email claim and the user. A failure part-way leaves some keys behind. Re-running
  the delete finishes it, because each step is idempotent, but the email stays claimed until then.
- **Fix:** one `batch()` with every key gathered first. **Verify:** a db test with a failing
  batch leaves the user intact.

### B-19 Type check covers only `shared/` · done (`10e4d3f`): server/ and scripts/ too; src/ not yet
- **Where:** `tsconfig.json` `include`. Server, scripts and UI are unchecked.
- **Fix:** widen `include` a folder at a time (needs `@types/node` for server/scripts), fixing
  or annotating each finding. **Verify:** `npm run typecheck` green with the wider include.

### B-20 The per-accumulator lock is per process · done (`035353e`): compare-and-set in Redis (Lua)
- **Where:** `scripts/lib/db.mjs` `withLock`. One API process is fully serialised. With several
  API processes behind a load balancer, two could still pass the same `ifRev` at once.
- **Fix:** do the check and write in Redis (`WATCH acca:{id}` + `MULTI`, or a Lua script comparing
  `rev`). **Verify:** a test with two db instances over one Redis.

### B-21 No way to change a password · done (`d0b1362`, `1af1bf4`)
- Signed-in users could not change their password. Now `POST /api/auth/password`, plus
  Account settings in the UI.

### B-22 Users cannot delete their own account · done (`d0b1362`, `1af1bf4`)
- Only an admin could. Now `DELETE /api/auth/me` (password-confirmed, one transaction, last-admin
  guard) and Account settings in the UI. Relevant to privacy law (data subject erasure).

### B-23 Malformed settings were silently replaced by defaults · done (`9a3acbc`)
- `PORT=30O1` ran on 3001. `server/config.mjs` now checks every setting; a bad one exits 1.

### B-24 No access log, no metrics, no liveness separate from readiness · done (`496e8d2`)
- One `request` log line per API call; `GET /api/metrics` behind `METRICS_TOKEN`; `GET /api/live`.

### B-25 No reproducible deployment artefact · done (`72ed096`)
- Dockerfile (non-root, HEALTHCHECK), docker-compose.yml, CI job building and smoke-testing it.

### B-26 No secret or image scanning · done (`4c93fe6`)
- gitleaks over the history (146 false positives reviewed and allowlisted); Trivy on the image
  (46 HIGH/CRITICAL in the base image's npm and Alpine packages → 0).

### B-27 The offline fallback served snapshots frozen at build time · done (`e112e4d`)
- fetch/settle write public/data; the server served dist/data. Now public/data first.

### B-28 Listing accumulators/conversations made one Redis round trip per record · done (`2539131`)
- Median 55.7 → 5.6 ms for 200 records on local Redis.

### B-29 Rate limits are per process · open
- Needed before running more than one API replica: a Redis-backed store.

### B-30 `releaseLock` is read-then-delete · open
- Lua compare-and-delete. Narrow window after expiry; 30 min TTL.

### B-31 No admin audit log; no admin MFA · open

## P3

### B-13 Mixed tickets have no AI summaries · open
### B-14 8 Dec history lists 9 Dec games undated (from before I-22); counted once by the dedupe · open
### B-17 `CORS_ORIGIN` defaults to `*` · done (`9a3acbc`): none in production unless named
- Read-only methods, no credentials, so low risk. Document setting it in production.

## Blocked (need a human decision)

### B-10 Age verification is a self-declared 18+ gate stored in localStorage · blocked
- **Question:** in the jurisdictions you will operate in, is a self-declaration gate enough for
  a predictions/tips product that places no bets? Or is identity/age verification (KYC) required?
  Which jurisdictions?

### B-12 Registration reveals whether an email exists; there is no password reset · blocked
- **Where:** `POST /api/auth/register` answers 409 `email_taken`. A forgotten password cannot be
  recovered: the app sends no email. Login is not affected (same answer and timing).
- **Mitigation in place:** sign-ups are throttled to 5 per hour per address (B-03).
- **Question:** should BetPredict send email (an SMTP or transactional-email provider such as
  Postmark, SES or Resend, which is a paid service and holds user addresses)? With it: sign-up
  always says "check your inbox", and the existing owner gets a sign-in link, plus email password
  reset and verification.

### B-11 Personal stake budget / cool-off for tracked bets · blocked
- **Question:** do you want users to set a weekly stake budget (a warning when tracked stakes pass
  it) and a self-chosen cool-off that hides tips for a period? Both are product and
  responsible-gambling decisions. The app places no bets, so they would be advisory.
