# Enterprise readiness audit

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
| Security | 78 | scrypt, hashed session tokens, CSRF header, owner checks that return 404, role checks, throttles on every credential route, CSP and nosniff, secrets never reach the client or logs (tested); 0 dependency advisories; history secret scan clean; image scan 0 HIGH/CRITICAL; config checks (SECURITY.md) | no password reset or verification (blocked, B-12); no admin MFA; rate limits per process; no pen test |
| Authentication | 75 | sign-in, sign-up, sign-out, password change (ends all sessions), account deletion, disable by admin; same answer and timing for unknown email and wrong password; tests in `auth.test.mjs` | no reset, no verification, no MFA; sign-up reveals taken emails |
| Authorization | 85 | `requireUser` and `requireAdmin` on the server; ownership checked in the data layer; horizontal (another user's id → 404) and vertical (member → 403 on every admin route, self-change refused, sign-up cannot create admins, mass assignment ignored) tests | no fine-grained permissions beyond two roles (none needed yet); no admin audit log |
| Data integrity | 85 | transactions for record and index, per-user limit under races, compare-and-set edits across processes (real-Redis test), one-step user deletion, audit trail on money edits, idempotent settlement, additive migrations, rehearsed restore (DATABASE.md) | single Redis without a replica; `releaseLock` not atomic (B-30) |
| Prediction logic | 82 | proper scoring rules, calibration with walk-forward fitting, de-margined market probabilities, a model compared to the market on the same matches with a significance test, forecasts frozen before kick-off (in-play excluded), intervals and small-sample flags on every rate; extensive exact-value tests | the track record covers 31 days only; the model's edge over the market has no long-run evidence yet, and the app says so |
| Financial calculations | 88 | exact integer minor units with BigInt odds scaling, half-up rounding tested on half-cent cases, long sums, void and half-won legs, extreme odds; stakes limited to 2 dp; settlement idempotent | display-only probabilities use floats (by design) |
| Performance | 55 (sweep 15: was 65) | caching of raw slates (15 s), HTTP max-age, immutable hashed assets, route-level code splitting, an N+1 removed with a measured 10× gain, latency histograms exported | **sweep 15 measurement:** `/api/stats` costs ~0.5 s of synchronous CPU per request because computed results are not cached; under 10 concurrent clients p50 2.0 s, max 18.6 s, and unrelated routes stall (B-32, P1). No load test in CI; no performance budget |
| UI/UX | 72 | consistent design system and dashboards built on real data only; empty states, stale-data notices, error boundary, offline fallback (now with fresh snapshots), account settings with safe destructive flows | assessed from code and tests, not a user study; not redesigned in this loop |
| Accessibility | 60 (sweep 15: was 68) | role- and label-based component tests, focus traps, Escape handling, `aria-invalid` and alert messages, headings; sweep 15 Playwright audit of 12 pages × 2 widths × 2 themes found no unnamed controls, no unlabelled inputs and no images without alt text | **sweep 15:** 10–13 px sideways scroll at 320 px on four pages (B-33); 1.71:1 and 3.48:1 contrast on the selected day, 4.30:1 on sport-tab counts (B-34); the 320 px e2e check misses both (B-36); 20 px links on `/sources` (B-35). No screen-reader pass |
| Testing | 88 | 1,197 tests across unit, integration (in-memory and real Redis), UI (jsdom) and e2e (Playwright, desktop and mobile); 85 % coverage gate (actual ≈98 % statements); every fix in this loop came with a test shown failing first | UI tests time out under heavy local load (B-15) |
| CI/CD | 78 | CI on every branch: lint, type check, coverage gate, build, audit, real Redis, e2e, image build and smoke test, Trivy, gitleaks | no deployment pipeline, no release tagging, no staging; the new jobs have not yet run on GitHub |
| Observability | 70 | structured JSON logs with request ids, an access log, Prometheus metrics (latency by route, freshness, auto-update failure, store up, event-loop delay), liveness and readiness, admin data-quality and job views, alert rules written | nothing ships logs or scrapes metrics yet; no tracing or error tracker |
| Documentation | 85 | README (setup, settings, API table checked by a test), ARCHITECTURE, API, DATABASE, DEPLOYMENT, OPERATIONS, BACKUP_AND_RECOVERY, SECURITY, TESTING, TECHNICAL_DEBT, ROADMAP, CHANGELOG; claims checked against the code while writing | the container route's full compose run is documented but not executed end to end |
| Operations | 68 | backup and restore scripts with a recorded drill, RPO/RTO stated, rollback procedure, graceful shutdown verified in a container, incident runbook | never operated in production; backups are not scheduled off-host by default |

## Sweep 15 (2026-12-09)

Re-audited Performance and Accessibility (the lowest scores). Verify green at `902716b`
(1193 passed, 4 real-Redis tests skipped without `REDIS_TEST_URL`). New items B-32 (P1), B-33,
B-34, B-36 (P2), B-35 (P3). Both scores lowered on the measurements above. B-32 was fixed in iteration 16
(warm `/api/stats` p50 2,020 → 81 ms at concurrency 10), B-37 in iteration 17 (`/api/slate` p50 993 → 81 ms), and
B-33, B-34 and B-36 in iteration 18 (no sideways scroll on five day-strip pages at 320 and 375 px in
both themes; lowest measured ratio 4.92:1). Scores are revisited at the next sweep (iteration 20).

## Verdict

**Conditionally production-ready** for a limited launch: a single host behind TLS, run with
`docker-compose.yml`, for a small audience, with off-host backups scheduled and someone watching
the logs. The conditions:

1. Deploy to a staging host first and repeat the checks in DEPLOYMENT.md there.
2. Schedule off-host encrypted backups, and do one restore drill on that host.
3. Ship logs and set up the alerts in OPERATIONS.md (at least store down, stale data and 5xx rate).
4. Decide B-10 (jurisdictions and age checks) before any marketing, and B-12 (email) before
   inviting users who will need password resets.

It is **not ready** for multiple replicas (per-process rate limits), for payments or
subscriptions, or for any role in placing bets.
