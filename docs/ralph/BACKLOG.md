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


### B-15 Heavy tests time out under CPU load · done (`da616d6`): the slowest UI tests use visibility-checked role queries without the per-candidate walk; two full verify runs passed at load 4.6–5.4. Earlier notes: (e2e UI-RESP-01 fixed in `626d649`; node tests 20 s in `51d9212`). Still seen in loop 2 at load ~5-6 with dev servers and a browser running: 1-2 UI cases per full run (timeouts, and one `findBy` 1 s wait), each passing alone and in a UI-only rerun. CI (a quiet runner) passes. Seen again in iteration 5: at load average ~9-11, 2 then 14 vitest cases hit the 5 s limit (all timeouts, no wrong results); the same suite passed 1149/1149 at load ~5. Fix: raise `testTimeout` for the heavy files, or run UI and node projects with fewer workers in CI
- `tests/ui/compare.test.jsx`, `tests/scripts/dixon-coles.test.mjs`,
  `tests/scripts/create-admin.test.mjs`, `tests/shared/calibration.test.mjs` exceeded the 5 s
  default with dev servers running (2026-12-09); they pass alone. **Fix:** per-test timeouts or
  a cheaper scrypt cost in tests. **Verify:** suite passes with the dev servers running.
- **Sweep 20 evidence:** in iterations 17–19, 5 of 6 full verify runs on this machine (dev servers and the hourly auto-update running, load 5–8) had 1–2 UI timeouts. Always the same two cases: `tests/ui/a11y.test.jsx` "the assistant panel, when open, names every control too" (fails at ~10 s waiting for the textbox) and `tests/ui/builder.test.jsx` "starts empty and adds selections from the picker" (30 s limit). Both pass alone every time (52/52). No wrong results. Each costs a full re-run (~10 min) before a commit.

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

### B-29 Rate limits are per process · done (`0c297db`): Redis store for every limiter, per-process fallback; two real processes share the limit
- **Priority:** P2 (P1 once more than one replica runs)   **Area:** security
- Needed before running more than one API replica: a Redis-backed store.

### B-30 `releaseLock` is read-then-delete · done (`0088fed`): Lua compare-and-delete; mock and db15 race tests
- **Priority:** P2   **Area:** data   **Where:** `scripts/lib/store.mjs` `releaseLock`
- **Evidence:** `GET` then `DEL` in two commands (lines 94–98). **Fix:** Lua compare-and-delete. **Verify:** db15 test: a lock re-taken by another owner is not released. Narrow window after expiry; 30 min TTL.

### B-31-a No admin audit log · done (`853b905`): `admin_audit` trail (ids, before/after, newest 1000), `GET /api/admin/audit`, "Admin changes" panel
- **Priority:** P2   **Area:** security (split from B-31 in iteration 23).

### B-31-b-1 No second factor for admins (server) · done (`ccc2888`): optional TOTP + recovery codes, encrypted secret, `MFA_KEY`
- **Priority:** P2   **Area:** security (split from B-31-b in iteration 24). Dependency `otpauth` 9.6.0 (MIT, one MIT dependency; `npm audit` 0).

### B-31-b-2 Two-step sign-in has no screens · done (`a267129`): code step at sign-in, setup and turn-off in settings, admin column, E2E-07
- **Priority:** P2   **Area:** security / UX (split from B-31-b in iteration 24).
- **Where:** `src/` sign-in dialog (`401 mfa_required` → ask for a code and resend with `code`), account settings (set up: show the secret and `otpauth://` URI, confirm with a first code, show the 8 recovery codes once; turn off with password and code), the admin users table (`mfaEnabled`).
- **Risk until done:** the feature is API-only; an account that turns it on cannot sign in through the site.
- **Fix:** the three screens above. No QR library unless needed (authenticator apps accept the secret typed in).
- **Verify:** UI tests for each state; an e2e journey: set up, sign out, sign in with a code, sign in with a recovery code, turn off.

### B-32 Stats, history and dates are recomputed on every request; a single client can saturate the API · done (`b92bdb6`): computed answers cached per key, in-flight builds shared
- **Priority:** P1   **Area:** reliability / performance
- **Where:** `server/app.mjs` `/api/stats` (`computeStats`), `/api/accumulators/history` (`accumulatorHistory`), `/api/dates` (`summariseSlates`). Only `loadRetained()` is cached (15 s); the computation over the 31 retained slates runs synchronously on every request.
- **Evidence (sweep 15, 2026-12-09, live data, scratch API on :3095, load ~2–3):** sequential `curl` ×6: `/api/stats` 0.48–0.69 s, `/api/stats?days=7` 0.48–0.55 s, `/api/accumulators/history` 0.15–0.19 s, `/api/dates` 0.07–0.09 s, `/api/sports` 0.004 s. Under 10 concurrent clients (access log of 1,646 requests): `/api/stats` p50 2,020 ms, max 18,647 ms; `/api/accumulators/history` p50 715 ms, max 8,462 ms; and the cheap `/api/dates` reached max 4,375 ms because the event loop was blocked.
- **Risk:** the default limit (120 requests/min per IP) allows one client 120 × 0.5 s = 60 s of CPU per minute on `/api/stats`, which saturates the single-threaded API for every user; a few visitors on the Performance page slow every route.
- **Fix:** cache the computed responses per key (`stats:{days}`, `history:{status}`, `dates`) with the same 15 s TTL and invalidation (`clearCache` after a refresh) as `loadRetained`. Optionally serialise once.
- **Verify:** a test that the second `/api/stats` within the TTL does not call the computation again (spy) and that `clearCache` makes it recompute; re-run the latency script (scratch `sweep/lat.mjs`) and record warm p50/p95 before and after.

### B-33 Pages scroll sideways at 320 px (WCAG 1.4.10 Reflow) · done (`2633c66`): the strip contains its sr-only text; the day switch wraps
- **Priority:** P2   **Area:** a11y
- **Where:** the day-chip strip (`.daychip`, its `span.sr-only`) on `/predictions` and `/results`; the segmented `.day-switch` on `/accumulators`.
- **Evidence (Playwright, 320 × 800, live data, both themes):** `scrollWidth − clientWidth` = 13 px on `/predictions`, `/insights`, `/results`; 10 px on `/accumulators`. On `/predictions` and `/results` the page's scroll width (333) equals the right edge of `span.sr-only` inside `.daychip` (an absolutely positioned element escaping the scroll strip); on `/accumulators` it equals the right edge of a `.day-switch` button (330).
- **Risk:** content cut off or sideways scrolling on small phones and at 400 % zoom.
- **Fix:** make the scrolling strip the containing block (`position: relative`) or clip the sr-only span; let the day switch shrink at 320 px.
- **Verify:** an e2e check at 320 px with a fixture that has enough days to make the strip scroll (see B-36): `scrollWidth === clientWidth` on every page.

### B-34 Text below 4.5:1 contrast on the selected day and sport-tab counts (WCAG 1.4.3) · done (`dc841e9`): selected labels take the button colour; counts use ink-2; ratios ≥ 4.92:1
- **Priority:** P2   **Area:** a11y
- **Where:** `src/styles.css`: `.muted` inside the selected `.day-switch` button (`.is-on`); `.sporttab-count`.
- **Evidence (computed colours, Playwright):** dark theme: `rgb(141,153,171)` on `rgb(23,128,88)` = **1.71:1** ("Wed 9 Dec" in the selected day button); light theme: `rgb(102,113,127)` on `rgb(15,27,45)` = 3.48:1 (same element); `.sporttab-count` `rgb(102,113,127)` on `rgb(236,239,243)` = 4.30:1.
- **Fix:** the selected button's muted text inherits the button's foreground; darken the count colour to the existing muted token that passes on that background.
- **Verify:** a UI or e2e test computing the contrast of those elements in both themes (≥ 4.5).

### B-35 Small touch targets · done (2026-12-14): `.ext-link` min-height 24 px everywhere; on touch phones (pointer: coarse, ≤ 480 px) buttons, icon buttons, sport tabs, day chips, builder options, selects and text fields are at least 44 px
- **Priority:** P3 (the WCAG 2.2 AA 24 px minimum is met everywhere except the case below; 44 px is RALPH_LP's own bar and AAA)
- **Area:** a11y
- **Evidence:** `/sources`: 7 `a.ext-link` 20 px high (88–105 × 20) at 320 and 1280 px, below 24 px (they may qualify for the spacing exception; not measured). Controls under 44 × 44: 658 on `/predictions` and 242 on `/tracker` at 320 px (mostly tip chips and table actions).
- **Fix:** padding on `.ext-link`; a 44 px minimum for primary touch controls at ≤ 480 px, page by page.

- **Sweep 28:** also the "Open in an authenticator app" link (165 × 16 px) and the delete-account checkbox (18 × 18 px) in Account settings.
### B-36 The 320 px e2e check misses real-data overflow · done (`8e7d8e2`): root cause was the measurement (innerWidth grows with isMobile), plus a fixture with a scrolling strip
- **Priority:** P2   **Area:** testing
- **Where:** `e2e/` 320 px every-page check and `e2e/server.mjs` fixtures.
- **Evidence:** the check passes in CI and locally, while the live data overflows at 320 px (B-33); the fixture slate does not produce the scrolling day strip or the 4-day switch.
- **Fix:** add retained days and the next-days slates to the e2e fixture so the day strip and day switch render as with live data.
- **Verify:** with the fixture change and before the B-33 fix, the check fails on the overflow.

### B-37 Large responses are serialised and compressed on every request · done (`f8a9dd9`): body, gzip and ETag cached; 304 on If-None-Match
- **Priority:** P2   **Area:** performance
- **Where:** `server/app.mjs` `/api/slate` (1.29 MB JSON, 84 KB gzip on live data) and `/api/accumulators/history` (468 KB, 12 KB gzip): `res.json()` runs `JSON.stringify` and compression per request on a cached object.
- **Evidence (iteration 16, scratch API on :3095, live data, 300 requests at concurrency 10, load ~5–6):** `/api/slate` p50 993 ms, p95 2,020 ms; `/api/accumulators/history` p50 262 ms, p95 319 ms; the computed routes after B-32: `/api/stats` p50 81 ms.
- **Risk:** the Overview and Predictions pages load the slate on every visit; under concurrent use it is now the CPU hot spot.
- **Fix:** cache the serialised body (and an ETag) with the cached object; answer `If-None-Match` with 304; optionally pre-compress.
- **Verify:** a test that a second request does not stringify again and that `If-None-Match` gets 304; latency script before and after.

### B-40 Failed sign-ins are not logged as security events · done (`5ca5bdb`)
- **Priority:** P2   **Area:** observability / security (OWASP A09)
- **Where:** `server/auth.mjs` sign-in (`invalid_credentials`, `invalid_code`, `mfa_required`), the account routes' password checks, and every 429 from the credential limiters; `docs/OPERATIONS.md` alerts.
- **Evidence (sweep 25, code reading):**
  - A failed sign-in is only a generic access-log line (`request`, status 401 or 429) with no reason and no client address. `server/app.mjs` logs `method`, `path`, `route`, `status`, `ms`, `requestId`, `userId`.
  - `bp_http_requests_total{route="/api/auth/login",status="401"}` counts them, but no alert rule uses it.
  - So password guessing or credential stuffing against many accounts would go unnoticed, and an investigation could not tell where it came from.
- **Fix:**
  - A `auth_failed` warn line with `reason` (wrong password or unknown email, without saying which; wrong code; throttled), the client address as Express sees it (`TRUST_PROXY`), the `requestId`, and the user id when known. No email or password.
  - A counter `bp_auth_failures_total{reason}`.
  - An alert rule in OPERATIONS.md.
  - Document the address in the logs as personal data (retention follows the log store).
- **Verify:** tests that each failure kind logs one line with its reason and address and no email or password, and that the counter increases; the alert expression names a real metric.

### B-42 The Sign in button has no accessible name on phones · done (`91dee94`): label hidden visually, not with display: none
- **Priority:** P2   **Area:** a11y (WCAG 4.1.2 Name, Role, Value), found in sweep 28
- **Where:** `src/components/AccountMenu.jsx` (`.account-signin`: a `LogIn` icon and `<span className="account-label">Sign in</span>`); `src/styles.css:982` hides `.account-label` with `display: none` at ≤ 720 px.
- **Evidence (Playwright, e2e server, sweep 28):** the button's aria snapshot is `button "Sign in"` at 1280 and 721 px, and a bare `button` at 720, 375 and 320 px. Keyboard focus lands on it at 375 px with no name. Every signed-out phone user's screen reader announces only "button". The phone e2e specs never sign in, so nothing caught it. Sweep 20's "no unnamed controls" claim was wrong for this control.
- **Fix:** keep the name when the text is hidden (`aria-label="Sign in"` on the button, or hide the label visually with the `sr-only` pattern instead of `display: none`).
- **Verify:** a UI test that the button is named "Sign in" whatever the CSS; a phone e2e check that `getByRole('button', { name: 'Sign in' })` resolves at 375 px. Both fail before the fix.

### B-43 Focus is lost in the two-step sign-in flows · done (`91dee94`): keyed code input focused by an effect, hint linked; focus moved after each settings step
- **Priority:** P2   **Area:** a11y (WCAG 2.4.3 Focus Order), found in sweep 28
- **Where:** `src/components/AccountMenu.jsx`: `AuthDialog` (code step) and `TwoStepSection` (after "Turn on", after "I have saved these codes").
- **Evidence (Playwright at 1280 and 320 px, light and dark, sweep 28):**
  - After the password step is submitted with a mouse click, `document.activeElement` is `<body>`, not the "Authentication code" input. Submitting with Enter does focus the input.
  - After "Turn on" and after "I have saved these codes", focus is on `<body>`.
  - The focused control is disabled while busy, or removed, and nothing moves focus to the new content. Keyboard and screen-reader users lose their place inside a modal.
  - The code-step hint (`…-code-hint`) is not referenced by `aria-describedby`.
- **Fix:** move focus on each step explicitly, with a ref and an effect on the step change: to the code input; to the recovery-codes heading or list (with `tabIndex={-1}`); and back to the section heading or status. Link the hint with `aria-describedby`.
- **Verify:** UI tests that focus is on the expected element after each transition, triggered by click; an e2e assertion in E2E-07. Both fail before the fix.

## P3

### B-41 Recovery codes cannot be renewed · done (2026-12-14): `POST /api/auth/mfa/recovery`, count left in settings
- **Priority:** P3   **Area:** security / UX (found in iteration 27)
- **Where:** `server/auth.mjs` (no route), account settings.
- **Evidence:** a user who has spent most of their 8 recovery codes can only get new ones by turning two-step sign-in off and on again; the server logs `mfa_recovery_code_used` with `left`, but the user is not told how many remain.
- **Fix:** `POST /api/auth/mfa/recovery` (password and a code) returning 8 new codes and replacing the old hashes; show the count left in settings.
- **Verify:** server test that old codes stop working and new ones work once; UI test.

### B-39 Performance budgets are measured but not enforced · done (2026-12-14): bundle (S-13, verify and CI) and API latency (p95 per public route in config/budgets.json, `npm run smoke:prod`)
- **Priority:** P3   **Area:** performance / CI
- **Where:** `npm run verify` / `.github/workflows/ci.yml`; RALPH_LP §5.8 names the budgets (main chunk size, API p95 per route).
- **Evidence (sweep 20):** main chunk 316.82 kB (103.84 kB gzip), the same as at the loop's start; public routes p95 ≤ 155 ms at concurrency 10. No check would fail if either regressed.
- **Risk:** a regression like B-32 or a doubled bundle lands unnoticed until the next sweep.
- **Fix:** a build-size check (e.g. fail when `dist/assets/index-*.js` exceeds 350 kB) in verify; an API latency smoke test against the e2e server with a generous p95 bound.
- **Verify:** the check fails on an artificially inflated bundle, then passes.
- **2026-12-14:** main JS 343,880 B of its 358,000 B budget (96 %), up from 325,403 B on 2026-12-11. Next growth will trip the check; look at what to split before raising it.

### B-38 The in-process cache keeps an entry for every date ever asked for · done (2026-12-14): expired entries swept past 100, hard cap 500 (oldest first)
- **Priority:** P3   **Area:** performance / reliability
- **Where:** `server/app.mjs` `cached()`: `slate:{date}` (and `slate-body:{date}`) entries are stored for any valid date, including dates with no slate (a cached `null`), and expired entries are only replaced, never evicted.
- **Evidence:** code reading in iteration 17. Keys are bounded by `DATE_RE` plus calendar validation, not by the retained dates; the map is emptied by `clearCache()` after each refresh (hourly with the default auto-update), so growth is at most one small entry per distinct date requested per hour.
- **Risk:** slow memory growth under scripted requests for many dates, between refreshes. Low.
- **Fix:** sweep expired entries on insert (or cap the map), and do not cache a `null` slate under a date outside the retained window.
- **Verify:** a test that requesting N distinct unknown dates leaves the map bounded.

### B-44 A missing /assets file's 404 carries the one-year immutable cache header · done (2026-12-14): missing assets rewritten to the function, 404 no-store
Found 2026-12-14 after PR #174: `vercel.json` sets `Cache-Control: public, max-age=31536000, immutable` on `/assets/(.*)` by request path, so a 404 there (an old bundle name) is marked cacheable for a year; its body is now the 404 shell. Pre-existing (the header rule applied to the platform 404 too). Low impact: hashed names never return. A fix needs the header only on files that exist (Vercel header rules match paths, not status), e.g. a function answering missing assets with `no-store`; check the Vercel docs for precedence first.
### B-13 Mixed tickets have no AI summaries · done (2026-12-17): one mixed batch a day, ticket 1 of each size
- **Owner's choice (2026-12-17):** ticket 1 of the latest batch, 11 requests a day (free allowance 50, shared).
- **Fix:** `mixedBatchForSummaries` (shared/mixed.mjs) picks the latest batch once it has stood 2 h, and keeps it until done; the scheduled `summaries` step writes it only after the day's own tickets, and stops for the day when the allowance runs out. The report is kept on the batch (`batch.ai`), and the prompt gives each leg's day. Other batches say which batch has the summaries.
- **Tests:** tests/shared/mixed.test.mjs, tests/scripts/fill-summaries.test.mjs, tests/shared/accumulators.test.mjs, tests/ui/accumulators.test.jsx.
### B-14 8 Dec history lists 9 Dec games undated (from before I-22); counted once by the dedupe · script ready (2026-12-17); production run waits on the owner
- **Owner's choice (2026-12-17):** a repair script.
- **Fix:** `npm run date-undated -- --date 2026-12-08 --from 2026-12-09 [--apply]` (scripts/date-undated.mjs) copies each undated game's kick-off from the later slate that dates it (same sport and teams, a kick-off no earlier than the repaired day) and notes `datedFrom`. A dry run unless `--apply`. `store.replaceSlate` keeps the key's expiry (KEEPTTL, XX), so retention is not extended.
- **Still to do:** run it against production after a backup and with the owner's approval (VERCEL.md). Production Redis was unreachable on 2026-12-17. The day expires about 2027-01-08 either way.
- **Tests:** tests/scripts/date-undated.test.mjs, tests/scripts/store.test.mjs, plus a real-Redis TTL check in store-redis.integration.test.mjs.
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
