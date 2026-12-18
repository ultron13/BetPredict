# Enterprise upgrade progress

State file for the enterprise-upgrade loop. Each iteration reads this file, picks the
highest-priority open item, implements it completely, passes `npm run verify` (lint, type
check, tests with coverage, build, bundle budget), commits, and records the result here.
Never repeat an item marked `[x]`.

Stack as found (2026-12-18): Express 5 API (`server/`), React 18 + Vite SPA (`src/`), shared
domain logic (`shared/`), pipeline scripts (`scripts/`), Redis store, Vitest (2,000+ tests),
Playwright e2e, Vercel Function entry (`api/`). JavaScript checked by `tsc` (`checkJs`, not
strict).

Legend: `[x]` done (this loop) · `[~]` already present before the loop (audited, not redone) ·
`[ ]` open.

## Phase 1: Foundation, type safety and reliability

- [x] **RFC 7807 API errors** (iteration 1, 2026-12-18). `server/problem.mjs`: one middleware,
  mounted right after the request-id middleware, turns every 4xx/5xx JSON body that carries an
  `error` code into `application/problem+json` with `type` (`urn:betpredict:problem:<code>`),
  `title`, `status`, `detail`, `instance` (path, no query) and `requestId` (correlation id).
  The legacy `error` / `message` / route-specific members stay as extension members, so the web
  client and scripts keep working; standard members can never be overwritten by an extension.
  Health 503 status reports are deliberately left as plain JSON. The Vercel config-invalid
  fallback and cron failures (`cron_step_failed`) are problems too. Tests:
  `tests/server/problem.test.mjs`; docs: `docs/API.md#errors`.
- [~] Centralised environment validation, failing fast: `server/config.mjs` (every bad value
  reported together, exit 1; Vercel answers 503 `config_invalid`). Hand-written, not Zod.
- [~] Structured JSON logging with request correlation ids (`X-Request-Id`, `server/app.mjs`,
  `defaultLog` in `server/build.mjs`).
- [~] UI error boundary: `src/components/ErrorBoundary.jsx`.
- [ ] Route the last raw `console.*` calls through the structured logger
  (`server/index.mjs` startup/shutdown lines; `ErrorBoundary.jsx` should report to a client
  logger) and add a lint rule (`no-console`) for `server/` and `shared/`.
- [ ] Stricter static typing: turn on `strict` (or at least `noImplicitAny`) in
  `tsconfig.json` file group by file group (start with `shared/`), and include the JSX
  components; zero explicit `any` (`/** @type {any} */` casts exist, e.g. `server/vercel.mjs`).

## Phase 2: Database, caching and data integrity

- [~] In-process compute cache and CDN `stale-while-revalidate` on public reads
  (`PUBLIC_CACHE`, `server/app.mjs`); Redis store with packed slates.
- [~] Idempotent accumulator import (each item id imported once); optimistic concurrency
  (`ifRev`, 409 `conflict`) on saved accumulators.
- [ ] Audit Redis key layout and secondary indexes for match / odds / prediction lookups;
  document them and add any missing index sets.
- [ ] Generic `Idempotency-Key` header support for state-changing POSTs (replayed response
  within a TTL), backed by the shared Redis store.
- [ ] Schema validation of external source payloads at ingestion (reject or quarantine
  malformed feeds before they reach a slate), with tests per source.

## Phase 3: Prediction engine and domain features

- [~] Model probabilities vs implied odds, EV (`shared/models/evalue.mjs`), calibration
  (`shared/calibration.mjs`), backtesting CLI (`scripts/backtest.mjs`), accuracy analytics page.
- [~] Rate limiting on all `/api` routes, stricter limits on auth and the assistant, shared
  store across instances (`server/rate-store.mjs`).
- [ ] Confidence intervals on model probabilities exposed in the API and UI.
- [ ] Backtesting dashboard filters (league, market, date range, yield) over the stored
  history, if not fully covered by the Analytics page (audit first).
- [ ] Bot protection on public prediction endpoints beyond rate limits (e.g. user-agent /
  burst heuristics), only if needed after the audit.

## Phase 4: Security, auth and compliance

- [~] Sessions with secure cookies, CSRF header guard, admin role, optional/required admin MFA.
- [~] Security headers via helmet (CSP, HSTS, frame-ancestors) + Permissions-Policy; CORS
  restricted to GET with configurable origins.
- [~] Age gate (`AgeGate.jsx`), responsible-gambling page with help lines and self-exclusion
  schemes.
- [ ] Tiered RBAC (free vs pro) if the product introduces paid tiers (today: user/admin only).
- [ ] In-app self-exclusion / cool-off toggle on the account (hides tips for a chosen period,
  enforced server-side).

## Phase 5: Performance, testing and observability

- [~] Unit tests for odds, EV and settlement math; supertest integration tests for API routes;
  Playwright e2e and a11y; coverage gate in `npm run verify`.
- [~] Lazy-loaded pages (`src/lib/lazyPage.js`), skeleton states, bundle budget
  (`scripts/check-budgets.mjs`).
- [~] `/api/health` (Redis + SLOs), `/api/live`, Prometheus `/api/metrics`, CI workflow.

## Technical debt found

- `ENTERPRISE_PROGRESS.md` overlaps older state files (`BUILD_STATUS.md`, `ROADMAP.md`,
  `docs/ralph/BACKLOG.md`); consolidate when the loop finishes.
- The web client's `ApiError` ignores `detail`/`type`; it reads the legacy `message`/`error`
  members. Fine today; switch when the legacy members are retired.
