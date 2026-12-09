# BETPREDICT hardening: running report

Branch `ralph/hardening` (from `main` at `38957a4`). Kept current every iteration.

## 1. What the system is (discovery, iteration 1)

**Product.** BetPredict is a prediction aggregator and personal bet tracker. It pulls each day's
fixtures and expert previews from public sources, adds a transparent model and bookmaker odds
where configured, and builds its own accumulator tickets. Users can build their own
accumulators, record bets they placed **elsewhere**, and see them graded. **It holds no
balances, takes no deposits and places no bets.** The money it handles is figures the user
types in (stake, cash-out) and figures it derives from them (returns, profit, ROI).

**Stack.** Node 22, ESM JavaScript, no TypeScript. React 19 + Vite 6 SPA (`src/`). Express 5
API (`server/`). Redis 7 is the only store, holding slates and application data. Shared pure
logic lives in `shared/` and runs on both server and client. Vitest + Testing Library cover
unit, integration and UI tests; Playwright covers end-to-end. GitHub Actions CI
(`.github/workflows/ci.yml`) runs lint, coverage (85 % gate), build and `npm audit`.

**Entry points.**
| Entry | What |
|---|---|
| `server/index.mjs` → `server/app.mjs` | API, `/api/*`. Also serves `dist/` and runs the in-process auto-update (hourly, plus 00:01 local) |
| `scripts/fetch-predictions.mjs` | Builds today's slate, the next two days' slates and the tickets, from the sources |
| `scripts/settle.mjs` | Collects final scores, grades tips and tickets, writes static snapshots |
| `scripts/rebuild-accas.mjs`, `migrate.mjs`, `create-admin.mjs` | Operations tools |
| `src/main.jsx` | SPA. Falls back to `public/data/*.json` snapshots when the API is down |

**Data model (Redis).** `slate:{date}` + `slate:index` (31-day TTL; the next two days are
stored without an index entry). `user:{id}`, `user:email:{email}` (claimed with `SET NX`),
`session:{sha256(token)}` (30-day TTL, only the hash stored), `acca:{id}` +
`user:{id}:accas` (saved/tracked accumulators, owner-scoped), `conv:{id}` (assistant
conversations), `job:{id}` (fetch/settle runs), `settings`. Versioned migrations
(`npm run migrate`).

**Auth.** Email + password. Passwords use scrypt (N 2^15) with constant-time comparison.
Sessions use an opaque random token in an HttpOnly, SameSite=Lax cookie (Secure in
production); only its hash is stored. Roles are `user` and `admin`; admin routes check the
role on the server. A CSRF guard covers state-changing requests. Login is throttled to 10 per
15 minutes. There is a global `/api` rate limit (120 per minute) and a separate assistant limit.

**Core workflows.** Fetch (sources → slate → tickets) → API/snapshots → UI (Predictions,
Accumulators, Builder, Tracker, Results, Performance). Settlement grades tips from final scores.
Tracked bets are graded from the legs' results, which are stored on the bet. The money figures
are computed in `shared/slip.mjs` (`slipSummary`, `settleSlip`, `settleTracked`,
`trackerSummary`, `profitSeries`).

## 2. Baseline (iteration 1, 2026-12-09, branch head `c66600a`)

| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | pass (exit 0, 24 s) |
| Type check | none configured (no `tsc`, `jsconfig`, or `@ts-check`) | **n/a**: backlog B-06 |
| Unit/integration/UI tests | `npx vitest run` | **1124 / 1124 passed**, 84 files, 2 m 24 s |
| Coverage | `npx vitest run --coverage` | statements 98.3 % (9128/9285), branches 93.03 %, functions 98.07 %, lines 99.2 % |
| Build | `npm run build` | pass; main chunk 310.35 kB (gzip 102.08 kB) |
| Dependencies | `npm audit` and `npm audit --omit=dev` | 0 vulnerabilities |
| End-to-end | `npm run e2e` | 15 / 15 passed (run 2026-12-09 05:5x UTC, before this loop; not re-run in iteration 1) |

Earlier the same day, a full run with the dev servers and a browser also running had 5
timeouts in heavy tests (compare, Dixon–Coles fit, create-admin, calibration). The same files
pass when run alone. Recorded as B-15.

## 3. Summary of changes
- (iteration 1) Discovery only. One carried-over commit: `c66600a` (I-23, finished before
  this loop: mixed track record, phone day-switch layout).
- (iteration 2) `15f5381` exact decimal money (B-01); `14919aa` sign-up throttle (B-03);
  `f6989b9` atomic record+index writes and a race-safe per-user limit (B-02).
- (iteration 3) `7c59725` audit trail for tracked-bet money/placement edits (B-08);
  `fb8adc6` settlement idempotency pinned by tests (B-09); `db7cd9c` user deletion in one
  transaction (B-18); `626d649` e2e every-page check given headroom (B-15, part).
- (iteration 4) `d6740e1` type check of `shared/` with `tsc --checkJs`, in `verify` and CI
  (B-06). It found and fixed `slateZone()` throwing where `process` is undefined.
- (iteration 5) `3687edd` request ids on every response, in failure logs and in 500 bodies
  (B-05).

## 4. Critical issues fixed
- No P0 found. P1 fixed:
  - Money rounding: half-cents rounded the wrong way. 1 × 1.015 showed 1.01, the exact
    figure is 1.02. Sums drifted (1000 × 0.1 ≠ 100 in floats) (B-01).
  - A saved bet could be half-written (record without index or the reverse). Concurrent saves
    could pass the 200-per-user limit (B-02).
  - A failure part-way through deleting a user left it half deleted, its email still claimed
    (B-18).
  - Stake and cash-out edits on tracked bets left no record of the earlier value (B-08).
  - There was no type check (B-06). It now runs in CI.

## 5. Security / architecture changes
- Sign-ups throttled per address, 5 per hour; 429 `rate_limited` (B-03).
- `X-Request-Id` on every response; incoming ids are validated so they cannot inject into log
  lines (B-05).
- `kv.batch()` transaction primitive in the data layer (B-02, B-18). `shared/money.mjs` is the
  one place for money arithmetic (B-01). Server-written audit trail on tracked bets (B-08).
- No migrations. Stored stakes and cash-outs are normalised to whole cents when written; existing
  records are read as before.

## 6. Performance / UX changes
- `c66600a`: on phones, the day switch wraps 2 × 2. Before, "Mixed" was hidden behind a
  sideways scroll.

## 7. Test commands and results (latest: iteration 5, branch head `3687edd`)
| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | pass |
| Type check | `npm run typecheck` (`tsc -p tsconfig.json`, `shared/` only) | pass |
| Tests + coverage | `npx vitest run --coverage` | 1149 / 1149, 86 files; statements 98.3 %, branches 93.02 %, functions 98.09 %, lines 99.19 % (third run this iteration; the two earlier runs under heavy load had 2 and 14 timeouts, see B-15) |
| Build | `npm run build` | pass |
| Dependencies | `npm audit` | 0 vulnerabilities |
| e2e | `npm run e2e` | 15 / 15 in iteration 3; not re-run since (no UI change) |

Each new behaviour test was confirmed failing without its fix: B-01 (3), B-02 (6),
B-03 (1), B-08 (2), B-18 (2), B-06 (1), B-05 (2). B-09 pins behaviour that was already correct.

## 8. Remaining technical debt
Open in BACKLOG.md, all P2/P3:
- B-04 concurrent edits of one saved accumulator: last write wins (no version check).
- B-12 registration answers 409 `email_taken`, which reveals that an account exists.
- B-15 heavy vitest suites time out under CPU load (seen again in iteration 5: 14 timeouts at
  load ~10, then 1149/1149 at load ~5). The e2e case is fixed.
- B-19 type check covers `shared/` only, and is non-strict.
- B-13 mixed tickets have no AI summaries; B-14 old 8 Dec history entries undated; B-17
  `CORS_ORIGIN` defaults to `*` (reads only, no credentials).
- Money is exact in tracked bets and slips. Odds and probabilities for display still use
  float rounding (`r2`), which is display only and not money.

## 9. Enterprise-readiness gaps
- One Redis instance holds everything (sessions, users, slates), and there is no documented
  backup / restore / rollback drill (B-07).
- Request ids exist now (B-05), but there is no centralised error reporting. Logs are
  structured JSON but not shipped anywhere.
- e2e is not in CI, and CI runs only on pushes to `main` and on PRs (B-16).
- No staging environment or deploy pipeline is described beyond `npm run server`.
- Age verification is self-declared, and there are no user stake limits (B-10, B-11, blocked).

## 10. Blocked items needing human decisions
- **B-10:** Is the 18+ self-declaration enough for where you plan to operate, or do you need
  real age or identity verification? Which countries?
- **B-11:** Should users get an optional weekly stake budget or cool-off period on tracked
  bets? These would be warnings only, since the app places no bets.

## 11. Recommended next steps
1. Answer B-10 and B-11.
2. B-07: write and rehearse a Redis backup/restore runbook (RDB/AOF snapshot, restore into
   a scratch container, smoke test).
3. B-15: timeout headroom for the heavy vitest files. B-16: e2e in CI on every branch.
4. B-19: widen the type check to `server/` and `scripts/`, then the UI.
5. B-04: optimistic version check on saved-accumulator edits. B-12: neutral sign-up reply.
