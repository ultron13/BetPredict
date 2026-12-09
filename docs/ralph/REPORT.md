# BETPREDICT hardening: report

Branch `ralph/hardening` (from `main` at `38957a4`), refreshed at sweep 20 (2026-12-09). The
backlog is `docs/ralph/BACKLOG.md`, the log `PROGRESS.md`, and the scorecard
`docs/ENTERPRISE_AUDIT.md`.

## 1. Executive summary

BetPredict is a non-transactional prediction aggregator and bet tracker: it holds no funds and
places no bets.

What twenty iterations did:
- made the money arithmetic exact and the data writes atomic and race-safe;
- completed the authentication and account flows, except for email;
- added a container image, metrics, startup configuration checks, and secret and image scanning.

Sweep 15 found that the statistics endpoints recomputed on every request, enough for one client
to saturate the API (B-32, P1), plus WCAG 2.2 AA failures at 320 px and in two text colours.
Iterations 16–19 fixed these and the large-response cost (B-37) and made the lock release atomic
(B-30). Sweep 20 re-measured: every public route's p95 is at most 155 ms at concurrency 10, and
72 page views on live data have no reflow or contrast failures.

All gates pass at `74573b4`: verify (1210 tests), e2e 17/17 at `0088fed`, and storage tests
against real Redis. The open P2 item is B-31-b-2 (screens for two-step sign-in, whose server side, B-31-b-1, was done in
iteration 24); the admin audit trail (B-31-a) was done in iteration 23. B-15 (UI test timeouts) was fixed
in iteration 21 and B-29 (rate limits shared through Redis) in iteration 22. Verdict: conditionally
production-ready for a small single-host launch under the conditions in §10.

## 2. Changes since the start of the loop, by area

| Area | Changes (commit) |
|---|---|
| Money | exact integer minor units, stakes ≤ 2 dp (`15f5381`, B-01) |
| Data | atomic refresh-lock release (`0088fed`, B-30); record + index in one transaction (`f6989b9`, B-02); audit trail on money edits (`7c59725`, B-08); settlement idempotency pinned (`fb8adc6`, B-09); user deletion in one step (`db7cd9c`, B-18); revisions and stale-edit checks (`dcbfcd5`, B-04); compare-and-set in Redis across processes (`035353e`, B-20); N+1 list reads removed (`2539131`, B-28) |
| Security | optional two-step sign-in, server side (`ccc2888`, B-31-b-1); admin audit trail with before/after (`853b905`, B-31-a); rate limits shared through Redis (`0c297db`, B-29); sign-up throttle (`14919aa`, B-03); CORS none by default in production (`9a3acbc`, B-17); startup config checks (`9a3acbc`, B-23); gitleaks and Trivy in CI, runtime image without npm (`4c93fe6`, B-26) |
| Accounts | change password and delete my account, API and UI (`d0b1362`, `1af1bf4`, B-21, B-22) |
| Observability | request ids (`3687edd`, B-05); access log, `/api/metrics`, `/api/live` (`496e8d2`, B-24) |
| Performance | slate and history bodies cached with ETags and gzip (`f8a9dd9`, B-37); stats, history and dates cached, shared in-flight builds (`b92bdb6`, B-32) |
| Accessibility | no sideways scroll at 320 px (`2633c66`, B-33); AA contrast on the selected day and counts (`dc841e9`, B-34); phone e2e checks that can fail (`8e7d8e2`, B-36) |
| Reliability / ops | Redis backup/restore scripts, rehearsed (`4ded389`, B-07); container image and compose stack (`72ed096`, B-25); offline fallback serves fresh snapshots (`e112e4d`, B-27) |
| Types / CI | `tsc --checkJs` over `shared/` (`d6740e1`, B-06), then `server/` and `scripts/` (`10e4d3f`, B-19); CI on every branch with Redis and e2e (`8d0e28a`, B-16) |
| Docs | full docs set (`902716b`) |

## 3. Critical issues found, and their status

| Issue | Priority | Status |
|---|---|---|
| CI red on `main` since 5 Dec (tests needed a live Redis) | P0 | fixed `09c3958` |
| Half-cent rounding errors and drifting sums in returns and profit | P1 | fixed B-01 |
| Half-written saved bets; per-user limit passable under races | P1 | fixed B-02 |
| Racing edit could resurrect a deleted accumulator; silent overwrites | P1 | fixed B-04, B-20 |
| Offline fallback showed data as old as the last deploy | P1 | fixed B-27 |
| `/api/stats` recomputed per request: ~0.5 s CPU each; one client can saturate the API | P1 | fixed B-32 (`b92bdb6`) |
| No password reset or email verification; sign-up reveals registered emails | P1 | **blocked B-12** (email provider) |

## 4. Security, data integrity, money and prediction logic

See `docs/SECURITY.md` (each control with its test) and `docs/DATABASE.md` (each integrity
guarantee with its test). In short: scrypt, hashed sessions revoked on password change, CSRF
header, owner checks returning 404, admin checks returning 403, throttles on every credential
route, secrets never in responses, logs or the bundle; transactions, compare-and-set, an audit
trail, idempotent settlement, additive migrations; money in exact minor units with half-cent
tests; forecasts scored with proper scoring rules, intervals and small-sample flags, in-play
forecasts excluded.

## 5. Performance and UX: before and after

| Measurement | Before | After |
|---|---|---|
| List 200 saved accumulators (local Redis, median / p90) | 55.7 / 95.9 ms | 5.6 / 13.1 ms (B-28) |
| Container image HIGH/CRITICAL findings | 46 | 0 (B-26) |
| `/api/stats` under 10 concurrent clients, warm (p50 / p95) | 2,020 ms / not reached (run stopped after 5 min) | 81 / 171 ms (B-32; load ~5–6) |
| `/api/slate` under 10 concurrent clients (p50 / p95) | 993 / 2,020 ms (iteration 16, load 5–6) | 81 / 152 ms (B-37, load 2–5) |
| Sideways scroll at 320 px | 10–13 px on 4 pages (live); 173 px on the e2e fixture | 0 px on every page, 320 and 375 px, both themes (B-33; e2e-guarded by B-36) |
| Lowest text contrast | 1.71:1 (dark theme, selected day) | 4.92:1 (B-34; e2e-guarded) |
| Every public route at concurrency 10 (sweep 20, live data, load ~4.5) | `/api/stats` p50 2,020 ms (sweep 15) | p95 ≤ 155 ms on all; warm slate 3–6 ms server-side |
| Main JS chunk | 316.82 kB (103.84 kB gzip) | unchanged (no budget enforced: B-39) |

## 6. Tests run

| Check | Command | Result |
|---|---|---|
| verify (sweep 20, `74573b4`) | `npm run verify` | **passed**: lint, typecheck, 1210 passed + 7 skipped (real-Redis tests without `REDIS_TEST_URL`), coverage 98.21 % statements, build |
| Real Redis (`0088fed`, iteration 19) | `REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run` | **passed** for every storage and server test, including the new lock-race test; 2 UI timeouts (B-15), passed alone |
| e2e (`0088fed`) | `npm run e2e` | **passed** 17/17 (includes the phone reflow and contrast checks); **not run** at sweep 20 (no code change since) |
| Audit (sweep 20) | `npm audit` | **passed**: 0 vulnerabilities |
| Container smoke + Trivy + gitleaks | see `docs/ENTERPRISE_AUDIT.md` | **passed** locally; **not run** on GitHub (branch not pushed) |
| Flaky | B-15: UI timeouts at load ≥ 5 | 5 of 6 full runs in iterations 17–19 had 1–2 UI timeouts; none at sweep 20, and none in 3 full runs after the fix (`da616d6`, B-15; load 4.6–5.4) |

## 7. Deployment readiness (executed, not only documented)

Executed: the image built and ran against a scratch Redis (live, health and site 200; migrations
ran; non-root; clean `SIGTERM`, exit 0); a backup and restore drill (76/76 keys identical); the API
on the restored copy. Not executed: a deployment to a real host behind TLS, the compose stack with
a filled-in `.env`, several replicas, a managed Redis.

## 8. Scorecard

Current scores with their evidence: `docs/ENTERPRISE_AUDIT.md`.

Sweep 20 re-scored four areas on new measurements:
- Performance 55 → 72 (B-32, B-37; p95 ≤ 155 ms);
- Accessibility 60 → 70 (B-33, B-34, B-36; 72-view audit clean except B-35);
- Data integrity 85 → 86 (B-30);
- Testing 88 → 86 (B-15 more frequent).

The others are unchanged: architecture 80, security 78, authentication 75, authorization 85,
prediction logic 82, financial calculations 88, UI/UX 72, CI/CD 78, observability 70,
documentation 85, operations 68.

## 9. Remaining work

- **P1:** none open and actionable.
- **P2:** B-31-b-2 (two-step sign-in screens).
- **P3:** B-39 (performance budgets not enforced), B-38 (cache keeps an entry per requested date until the next refresh), B-35 (touch targets), B-13 (mixed-ticket AI summaries), B-14 (undated 8 Dec entries).
- **Owner decisions:** B-10 (which jurisdictions; is a self-declared 18+ gate enough?), B-11
  (optional stake budget and cool-off?), B-12 (which email provider, for password reset and
  verification?).

## 10. Verdict

**Conditionally production-ready** for a small launch on a single host behind TLS, under these
conditions: deploy to staging first; schedule off-host encrypted backups with one
restore drill; ship logs with the alerts in `docs/OPERATIONS.md`; decide B-10 before marketing
and B-12 before inviting users who need password resets. It is not ready for several replicas,
for payments, or for placing bets.
