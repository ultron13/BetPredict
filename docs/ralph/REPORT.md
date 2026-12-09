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

## 4. Critical issues fixed
- None yet. No P0 found in discovery.

## 5. Security / architecture changes
- None yet.

## 6. Performance / UX changes
- `c66600a`: on phones, the day switch wraps 2 × 2. Before, "Mixed" was hidden behind a
  sideways scroll.

## 7. Test commands and results (latest)
- See §2.

## 8. Remaining technical debt
- See BACKLOG.md (open items).

## 9. Enterprise-readiness gaps
- Single Redis for everything, with no documented backup/restore drill (B-07).
- No type checking (B-06).
- No request correlation ids (B-05).
- e2e not in CI (B-16).

## 10. Blocked items needing human decisions
- B-10 (age verification beyond self-declaration), B-11 (personal stake limits / cool-off).
  Exact questions are in BACKLOG.md.

## 11. Recommended next steps
- Iteration 2: B-01 (exact money arithmetic), B-02 (atomic multi-key writes),
  B-03 (registration throttle).
