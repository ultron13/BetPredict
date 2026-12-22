# Enterprise readiness audit

> **Not the status file any more (2026-12-22).** The readiness scorecard as of 2026-12-09. Open items and status are tracked in
> one place: "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`. This file
> is kept unchanged because code comments and commits cite its IDs.

Evidence-based assessment of BetPredict on 2026-12-09, at the end of the third hardening loop
(branch `ralph/hardening`). Each score is justified by what was implemented **and verified**;
anything not verified is said to be. Scale: 0–39 critical gaps, 40–59 immature, 60–74
developing, 75–89 strong, 90–100 enterprise-grade evidence.

## Scope and method

- Read the code (`server/`, `scripts/`, `shared/`, `src/`), the tests, CI and the docs.
- Ran every quality gate locally (results below), the real-Redis integration tests, the
  Playwright journeys, a gitleaks scan of the full history, a Trivy scan of the built image, a
  container smoke test, and before/after measurements for the one performance change.
- Not done: a deployment to a real host, load testing, a penetration test, a screen-reader
  accessibility audit, or a legal review. None of these can be inferred from the code.

## Product, as found

A prediction aggregator and personal bet tracker for football, basketball and cricket: daily
slates from public previews plus bookmaker odds and a transparent model, its own accumulator
tickets, settlement against final scores, a public track record with proper scoring rules
(log loss, Brier, RPS, calibration, Wilson intervals, Diebold–Mariano), accounts, saved and
tracked accumulators, an AI assistant with tools, and an admin console. **No money is held and no
bets are placed.** That one fact sets the risk profile: the "financial" data is figures users type in.

## Verification run (2026-12-09)

Branch head `2539131` plus the documentation in this commit; load average 1.7 to 4.1 during the run.

| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | **pass** |
| Type check | `npm run typecheck` (`shared/`, `server/`, `scripts/`) | **pass**, 0 errors |
| Unit, integration, API, UI tests + coverage | `REDIS_URL=redis://127.0.0.1:6399 REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run --coverage` | **1197 / 1197 passed**, 89 files (real-Redis integration tests included). Coverage: statements 98.24 %, branches 92.88 %, functions 98.11 %, lines 99.22 % (gate 85 %) |
| Build | `npm run build` | **pass**; main chunk 316.82 kB (103.84 kB gzip) |
| Dependencies | `npm audit` | **0 vulnerabilities** |
| End-to-end | `npm run e2e` (Playwright, desktop + 375 px) | **15 / 15 passed** (2.1 min) |
| Container | build, run with scratch Redis, `/api/live` `/api/health` `/`, `migrate`, `docker stop` | **pass**: 200/200/200, uid 1000, exit 0 |
| Image scan | Trivy 0.58.1, HIGH/CRITICAL | **0** (46 before the runtime stage dropped npm and ran `apk upgrade`) |
| Secret scan | gitleaks v8.24.2, 111 commits | **0** after allowlisting 146 reviewed false positives |
| Benchmark | list 200 saved accumulators, local Redis, 30 runs | median **55.7 → 5.6 ms**, p90 95.9 → 13.1 ms |
| CI on GitHub | — | **not run**: the branch has not been pushed in this loop, so the new `image` and `secrets` jobs have never run there |

## Scorecard

| Dimension | Score | Evidence | What holds it back |
|---|---|---|---|
| Architecture | 80 | Clear layers (`shared/` pure domain logic used by server and browser, `scripts/` pipeline, `server/` HTTP, `src/` UI); a single data-access layer with an in-memory double and a contract suite; child processes isolate the pipeline from the API (ARCHITECTURE.md) | some large modules (`shared/slip.mjs` 790 lines, `scripts/lib/providers.mjs` 559); one Redis is the only store |
| Security | 80 (sweep 25: was 78) | rate limits counted in Redis and shared by every process (B-29); optional TOTP with single-use recovery codes and encrypted secrets, checked against RFC 6238 vectors (B-31-b-1); admin audit trail (B-31-a); image rebuilt with the new dependency and scanned again: 0 HIGH/CRITICAL; scrypt, hashed session tokens, CSRF header, owner checks that return 404, role checks, throttles on every credential route, CSP and nosniff, secrets never reach the client or logs (tested); 0 dependency advisories; history secret scan clean; image scan 0 HIGH/CRITICAL; config checks (SECURITY.md) | no password reset or verification (blocked, B-12); no pen test |
| Authentication | 80 (iteration 27: was 75; optional two-step sign-in end to end, server and screens, E2E-07 in a real browser) | sign-in, sign-up, sign-out, password change (ends all sessions), account deletion, disable by admin; same answer and timing for unknown email and wrong password; tests in `auth.test.mjs` | no reset, no verification; two-step sign-in optional, not enforced for admins; recovery codes cannot be renewed (B-41); sign-up reveals taken emails |
| Authorization | 86 (sweep 25: was 85) | `requireUser` and `requireAdmin` on the server; admin changes in an audit trail with before and after values, ids only, rejected changes not recorded (B-31-a, tested); ownership checked in the data layer; horizontal (another user's id → 404) and vertical (member → 403 on every admin route, self-change refused, sign-up cannot create admins, mass assignment ignored) tests | no fine-grained permissions beyond two roles (none needed yet); two-step sign-in exists on the server but has no screens yet (B-31-b-2) |
| Data integrity | 86 (sweep 20: was 85) | transactions for record and index, per-user limit under races, compare-and-set edits across processes and atomic lock release (real-Redis tests), one-step user deletion, audit trail on money edits, idempotent settlement, additive migrations, rehearsed restore (DATABASE.md) | single Redis without a replica |
| Prediction logic | 82 | proper scoring rules, calibration with walk-forward fitting, de-margined market probabilities, a model compared to the market on the same matches with a significance test, forecasts frozen before kick-off (in-play excluded), intervals and small-sample flags on every rate; extensive exact-value tests | the track record covers 31 days only; the model's edge over the market has no long-run evidence yet, and the app says so |
| Financial calculations | 88 | exact integer minor units with BigInt odds scaling, half-up rounding tested on half-cent cases, long sums, void and half-won legs, extreme odds; stakes limited to 2 dp; settlement idempotent | display-only probabilities use floats (by design) |
| Performance | 72 (sweep 20: was 55) | computed stats, history and dates cached with shared in-flight builds (B-32); slate and history bodies serialised and gzipped once per cache period with strong ETags and 304s (B-37); N+1 list reads removed (B-28); route-level code splitting, immutable hashed assets; latency histograms exported. **Sweep 20 measurement** (live data, 300 requests per route at concurrency 10, load ~4.5): p95 ≤ 155 ms on every public route (`/api/slate` p50 89 ms, p95 155 ms; `/api/stats` p50 37 ms); warm slate 3–6 ms server-side in the access log; RSS 171 MB; main chunk 316.82 kB (103.84 kB gzip), unchanged since the loop began | cold rebuild ~365 ms per slate every 15 s TTL (one request pays it); one process only; no load test in CI; budgets not enforced (B-39, P3) |
| UI/UX | 72 | consistent design system and dashboards built on real data only; empty states, stale-data notices, error boundary, offline fallback (now with fresh snapshots), account settings with safe destructive flows | assessed from code and tests, not a user study; not redesigned in this loop |
| Accessibility | 72 (sweep 30: was 66; B-42 and B-43 fixed with checks that failed first; 78-view audit on live data clean, with an injected-fault control proving the checker) | role- and label-based component tests, focus traps, Escape handling, `aria-invalid` and alert messages, headings. **Sweep 20 Playwright audit on live data** (12 pages × 320, 375 and 1280 px × light and dark = 72 views): no sideways scroll, no text below 4.5:1, no unlabelled inputs (its "no unnamed controls" was wrong: the Sign in button is unnamed at ≤ 720 px, B-42), no images without alt text. Reflow and contrast are guarded by e2e checks that were shown to fail before their fixes (B-33, B-34, B-36) | many controls under 44 px and 20 px links on `/sources` (B-35, P3); no screen-reader or keyboard-only pass by a person |
| Testing | 86 (sweep 20: was 88) | 1,210 vitest tests (unit, integration in memory and against real Redis, UI in jsdom) and 17 e2e (Playwright, desktop and mobile); 85 % coverage gate (actual 98.21 % statements); every fix came with a test shown failing first, including a check that could not fail before (B-36) | UI tests time out under local load more often than before: the assistant-panel case failed in 3 of 4 full runs in iterations 18–19 (load 6–8); each passed alone (B-15) |
| CI/CD | 78 | CI on every branch: lint, type check, coverage gate, build, audit, real Redis, e2e, image build and smoke test, Trivy, gitleaks | no deployment pipeline, no release tagging, no staging; the new jobs have not yet run on GitHub |
| Observability | 72 (iteration 26: was 70; failed sign-ins logged with reason and address, counted, and alerted on, B-40, tested) | structured JSON logs with request ids, an access log, Prometheus metrics (latency by route, freshness, auto-update failure, store up, event-loop delay), liveness and readiness, admin data-quality and job views, alert rules written | nothing ships logs or scrapes metrics yet; no tracing or error tracker |
| Documentation | 85 | README (setup, settings, API table checked by a test), ARCHITECTURE, API, DATABASE, DEPLOYMENT, OPERATIONS, BACKUP_AND_RECOVERY, SECURITY, TESTING, TECHNICAL_DEBT, ROADMAP, CHANGELOG; claims checked against the code while writing | the container route's full compose run is documented but not executed end to end |
| Operations | 70 (sweep 30: was 68; backup and restore drill repeated at the current code, 87/87 keys byte-identical, API on the copy served identical data) | backup and restore scripts with a recorded drill, RPO/RTO stated, rollback procedure, graceful shutdown verified in a container, incident runbook | never operated in production; backups are not scheduled off-host by default |

## Sweep 15 (2026-12-09)

Re-audited Performance and Accessibility (the lowest scores). Verify green at `902716b`
(1193 passed, 4 real-Redis tests skipped without `REDIS_TEST_URL`). New items B-32 (P1), B-33,
B-34, B-36 (P2), B-35 (P3). Both scores lowered on the measurements above. B-32 was fixed in iteration 16
(warm `/api/stats` p50 2,020 → 81 ms at concurrency 10), B-37 in iteration 17 (`/api/slate` p50 993 → 81 ms), and
B-33, B-34 and B-36 in iteration 18 (no sideways scroll on five day-strip pages at 320 and 375 px in
both themes; lowest measured ratio 4.92:1). Scores were revisited in sweep 20.

## Sweep 20 (2026-12-09)

Re-audited Performance and Accessibility again (still the lowest; both had fixes since sweep 15).
Verify green at `74573b4` (1210 passed, 7 real-Redis tests skipped without `REDIS_TEST_URL`).
- **Performance:** measured as recorded in the table.
- **Accessibility:** a 72-view audit on live data found only B-35. A re-probe after data loaded
  (four day chips, four-button day switch) found 0 px sideways scroll at 320 and 375 px in both
  themes, where sweep 15 measured 13 px.
- **New item:** B-39 (P3): §5.8's budgets (main chunk, API p95) are measured but not enforced.
- **Re-scored:**
  - Performance 55 → 72 and Accessibility 60 → 70, on the measurements above.
  - Data integrity 85 → 86: atomic lock release, tested against real Redis (B-30).
  - Testing 88 → 86: B-15 timeouts are now frequent on a loaded machine.
- The owner questions (B-10, B-11, B-12) are unanswered.

## Sweep 25 (2026-12-09)

Re-audited Operations (68) and Observability (70), the lowest scores. Verify green at `9cde924`
(1255 passed, 11 skipped; coverage 98.11 %).
- **Operations:**
  - Every outside call has a timeout and bounded retries (`http.mjs`, `odds-api.mjs`, `openrouter.mjs`, `match-stats.mjs`).
  - The image was rebuilt with today's code and the new dependency, and CI's smoke steps were repeated locally. Health, liveness and site answered 200; the process ran as uid 1000; rate-limit counters were in Redis; `SIGTERM` gave exit 0.
  - A malformed `MFA_KEY` stopped startup with `config_invalid`, without printing the value.
  - Trivy: 0 HIGH/CRITICAL.
  - Still never operated in production, and no off-host backup schedule.
- **Observability:**
  - Every metric the alert rules name exists.
  - New log events since sweep 20 are documented: `rate_limit_store_fallback`, `admin_audit_failed`, `mfa_*`. One description was wrong (the rate-limit fallback does not last "until restart") and is corrected.
  - Gap: failed sign-ins are not security events (B-40, P2).
- **Re-scored:**
  - Security 78 → 80: B-29, B-31-a, B-31-b-1 and the image re-scan; B-40 and B-31-b-2 are open.
  - Authorization 85 → 86: the admin audit trail.
  - Operations 68 and Observability 70 are unchanged: re-verification is not new capability, and B-40 offsets the new log events.
- The owner questions (B-10, B-11, B-12) are unanswered.

## Sweep 28 (2026-12-09)

A sweep because no P0–P2 item was open. I re-audited Accessibility (70, the lowest after
Operations 68, which sweep 25 covered with nothing changed since) and read every code path changed
since sweep 25: B-40 (failed sign-in events), B-31-b-2 (two-step screens). Verify green at
`2be9d78` (1265 passed, 11 skipped).
- **Method:** Playwright (Chromium) against the e2e server.
  - Real flows: sign-up, then two-step setup, turn on, sign out, and sign in with a code. Measured at 1280 and 320 px in light and dark themes: contrast of every text node in the dialog, overflow, target sizes, focus after each step, and the `aria-describedby` links.
  - Keyboard order at 375 px.
  - The accessible name of the Sign in button at 1280, 721, 720, 375 and 320 px.
- **Passed:**
  - No text below 4.5:1 in the new screens in either theme.
  - No sideways scroll at 320 px with the key and the recovery codes shown.
  - The wrong-code alert is linked to the field.
  - Focus is drawn with a box shadow.
  - The closed menu drawer is skipped by Tab.
- **Found:**
  - B-42 (P2): the Sign in button has no accessible name at ≤ 720 px. This was present at sweep 20, whose "no unnamed controls" claim is corrected above.
  - B-43 (P2): focus drops to `<body>` after a mouse submit of the password step, after "Turn on" and after "I have saved these codes"; the code hint is not linked.
  - The "Open in an authenticator app" link (16 px high) and the delete checkbox (18 px) are recorded under B-35 (P3).
- **B-40 and B-31-b-2 code review:**
  - No email, password or code reaches a log line.
  - `useSecondFactor` compares recovery hashes in constant time.
  - No new issue.
- **Re-scored:** Accessibility 70 → 66, on the two new failures. The others are unchanged.
- The owner questions (B-10, B-11, B-12) are unanswered.

## Sweep 30 (2026-12-09)

Scheduled sweep. Verify green at `6492cc8` (1266 passed, 11 skipped). I re-audited the two lowest
scores, Accessibility (66) and Operations (68).
- **Accessibility:**
  - Playwright (Chromium) against the Vite dev server with live data: 13 pages × 320, 375 and 1280 px × light and dark (78 views).
  - Unnamed controls were read from the accessibility tree, the method that shows B-42, not from DOM text.
  - Also checked: text contrast against the effective background (4.5:1, or 3:1 for large text), sideways scroll, unlabelled inputs, images without `alt`, one `h1` per page.
  - **Result: 0 problems in 78 views.**
  - **Control:** the same script on `/sources` with an unnamed icon button, 1.92:1 text and a 2000 px block injected reported all three. A clean result is not a blind checker.
  - B-42 and B-43 are guarded by e2e and UI checks that failed before the fixes.
- **Operations:**
  - Backup and restore drill repeated at the current code: 87/87 keys byte-identical after restore.
  - The current API served the same dates, slate and history from the copy (details in BACKUP_AND_RECOVERY.md).
  - Not covered: account, audit, rate-limit and two-step keys, because the local instance has none (they are tested against real Redis in the db15 suite).
  - Still never operated in production; no off-host backup schedule.
- **Docs:** one stale debt line ("No MFA for administrators") was corrected. A cross-check found no fixed item listed as open in TECHNICAL_DEBT, ROADMAP, REPORT or this file (the remaining mentions are history).
- **Found:** no new P0–P2 item.
- **Re-scored:** Accessibility 66 → 72, Operations 68 → 70. The others are unchanged.
- The owner questions (B-10, B-11, B-12) are unanswered.

## Sweep 31 (2026-12-09)

The loop restarted after its completion check, so per §7 a sweep came first. Verify green at `766a243`
(1266 passed, 11 skipped). Performance (72) and Observability (72) were re-measured; sweep 30
covered the two lowest.
- **Method:** the current API (auto-update off) against a restored copy of the live data (the
  sweep-30 backup in a new container; 86 keys, one cache key with a TTL having expired), never
  the live instance.
- **Performance:**
  - Each route cold, then 300 requests at concurrency 10 (load ~4).
  - p95: `/api/slate` 155 ms, `/api/accumulators/history` 80 ms, `/api/stats` 53 ms, `/api/dates` 26 ms, `/api/sports` 36 ms, `/api/health` 40 ms.
  - The same as sweep 20's ≤ 155 ms: no regression from iterations 21–30.
  - The 120/min limit returned 429 to the measuring client until it was raised for the run, as it should. Shared counters (B-29) were seen in Redis.
- **Observability:**
  - A wrong password and an unknown email each wrote one `auth_failed` line (same reason, address, request id, no user id).
  - `bp_auth_failures_total{reason="credentials"}` read 2, with the other reasons at 0.
  - `/api/metrics` answered 401 without the token.
  - All 1809 `request` lines carried a `requestId`.
  - The log held no email, password or metrics token.
- **Found:** no new P0–P2 item.
- **Scores:** unchanged. These are re-measurements of existing behaviour, not new capability.
- The owner questions (B-10, B-11, B-12) are unanswered.

## Verdict

**Conditionally production-ready** for a limited launch: a single host behind TLS, run with
`docker-compose.yml`, for a small audience, with off-host backups scheduled and someone watching
the logs. The conditions:

1. Deploy to a staging host first and repeat the checks in DEPLOYMENT.md there.
2. Schedule off-host encrypted backups, and do one restore drill on that host.
3. Ship logs and set up the alerts in OPERATIONS.md (at least store down, stale data and 5xx rate).
4. Decide B-10 (jurisdictions and age checks) before any marketing, and B-12 (email) before
   inviting users who will need password resets.

It is **not ready** for payments or
subscriptions, or for any role in placing bets. Rate limits are now shared through Redis (B-29), but no
multi-replica deployment has been run.
