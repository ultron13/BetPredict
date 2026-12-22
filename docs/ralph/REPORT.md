# BETPREDICT hardening: report

> **Not the status file any more (2026-12-22).** The hardening loop's report, to 2026-12-14. Open items and status are tracked in
> one place: "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`. This file
> is kept unchanged because code comments and commits cite its IDs.

Branch `ralph/hardening` (from `main` at `38957a4`), refreshed at sweep 31 (2026-12-09). The
backlog is `docs/ralph/BACKLOG.md`, the log `PROGRESS.md`, and the scorecard
`docs/ENTERPRISE_AUDIT.md`.

## 1. Executive summary

BetPredict is a non-transactional prediction aggregator and bet tracker: it holds no funds and
places no bets.

What thirty iterations did:
- made the money arithmetic exact and the data writes atomic and race-safe;
- completed the authentication and account flows, except for email;
- added a container image, metrics, startup configuration checks, and secret and image scanning;
- removed the measured CPU hot spots (`/api/stats` p50 2,020 → 37 ms, `/api/slate` 993 → 89 ms at
  concurrency 10) and the 320 px reflow and contrast failures;
- shared the rate limits through Redis, added an admin audit trail, optional two-step sign-in
  (server and screens) and failed-sign-in security events.

Sweep 25 re-audited operations and observability. The image, rebuilt with today's code, passed CI's
smoke steps and the Trivy scan locally. It found one gap: failed sign-ins are not logged as
security events (B-40, P2).

All gates pass: verify (1266 tests) and e2e 20/20 at `91dee94` and after; storage tests against
real Redis 1266/1266 at `ccc2888` (no storage change since). B-40 was fixed in iteration 26 and B-31-b-2 in iteration 27. Sweep 28 audited accessibility in a
real browser and found two WCAG failures: the Sign in button has no accessible name on phones
(B-42, P2) and focus is lost in the two-step flows (B-43, P2). Both were fixed in iteration 29,
with checks that failed first in a real browser. Sweep 30 re-audited accessibility on 78 live
views (clean, with a control showing the checker catches injected faults) and repeated the
backup and restore drill (87/87 keys identical). It found no new P0–P2 item, so no P0–P2 item is
open. Sweep 31 re-measured performance (every route's p95 ≤ 155 ms at concurrency 10, unchanged
since sweep 20) and observability (failed-sign-in events, metrics and log hygiene on a running
API) and found nothing new. Verdict: conditionally production-ready for a small single-host launch under the
conditions in §10.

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
| verify (sweep 30, `6492cc8`) | `npm run verify` | **passed**: lint, typecheck, 1266 passed + 11 skipped (real-Redis tests without `REDIS_TEST_URL`), coverage 98.08 % statements, build |
| Real Redis (`ccc2888`, iteration 24) | `REDIS_TEST_URL=redis://127.0.0.1:6379/15 npx vitest run` | **passed** 1266/1266 |
| e2e (`91dee94`) | `npm run e2e` | **passed** 20/20 (re-run at the end of sweep 30, see PROGRESS) |
| Audit (iteration 24, after adding `otpauth`) | `npm audit`, `npm audit --omit=dev --audit-level=high` | **passed**: 0 vulnerabilities |
| Restore drill (sweep 30) | `scripts/redis-backup.sh`, `scripts/redis-restore.sh` into a new container | **passed**: 87/87 keys byte-identical; API on the copy served identical dates, slate and history |
| Container (sweep 25) | `docker build`, then CI's smoke steps locally; Trivy 0.58.1 | **passed**: health, live, site 200; uid 1000; `rl:*` keys in Redis; `SIGTERM` exit 0; bad `MFA_KEY` → `config_invalid`, value not printed; 0 HIGH/CRITICAL. **Not run** on GitHub (branch not pushed) |
| Flaky | B-15 | fixed in iteration 21; 2 UI timeouts came back at load 9.0 in iteration 27, and both passed alone (recorded per §5.9) |

## 7. Deployment readiness (executed, not only documented)

Executed: the image built and ran against a scratch Redis (live, health and site 200; migrations
ran; non-root; clean `SIGTERM`, exit 0; repeated at sweep 25 with the current code); a backup and restore drill (76/76 keys identical); the API
on the restored copy. Not executed: a deployment to a real host behind TLS, the compose stack with
a filled-in `.env`, several replicas, a managed Redis.

## 8. Scorecard

Current scores with their evidence: `docs/ENTERPRISE_AUDIT.md`.

Sweep 20 re-scored Performance 55 → 72, Accessibility 60 → 70, Data integrity 85 → 86 and
Testing 88 → 86. Sweep 25 re-scored Security 78 → 80 (B-29, B-31-a, B-31-b-1, image re-scan) and
Authorization 85 → 86 (audit trail). Iterations 26–27 raised Observability 70 → 72 (B-40) and
Authentication 75 → 80 (B-31-b-2). Sweep 28 lowered Accessibility 70 → 66 (B-42, B-43). Sweep 30 raised Accessibility 66 → 72 and
Operations 68 → 70 on new evidence. Operations (68) and Observability (70) were re-audited and
are unchanged.

The rest: architecture 80, authentication 75, prediction logic 82, financial calculations 88,
UI/UX 72, CI/CD 78, documentation 85.

## 9. Remaining work

- **P1:** none open and actionable.
- **P2:** none open.
- **P3:** B-41 (renew recovery codes), B-39 (performance budgets not enforced), B-38 (cache keeps an entry per requested date until the next refresh), B-35 (touch targets), B-13 (mixed-ticket AI summaries), B-14 (undated 8 Dec entries).
- **Owner decisions:** B-10 (which jurisdictions; is a self-declared 18+ gate enough?), B-11
  (optional stake budget and cool-off?), B-12 (which email provider, for password reset and
  verification?).

## 10. Verdict

**Conditionally production-ready** for a small launch on a single host behind TLS, under these
conditions: deploy to staging first; schedule off-host encrypted backups with one
restore drill; ship logs with the alerts in `docs/OPERATIONS.md`; decide B-10 before marketing
and B-12 before inviting users who need password resets. Several replicas are
untested: rate limits and the refresh lock are shared through Redis, but no multi-replica
deployment has been run. It is not ready for payments or for placing bets.
