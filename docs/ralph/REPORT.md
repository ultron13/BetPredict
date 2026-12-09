# BETPREDICT hardening: running report

> Loop 3 (2026-12-09) results, scorecard and verdict: see docs/ENTERPRISE_AUDIT.md.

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
- (merge to `main`) `51d9212` node tests get a 20 s timeout (B-15); `09c3958` the assistant
  route tests used the real Redis, which hung CI (red on `main` since 5 Dec) and wrote to the
  developer's Redis; they now use an in-memory db. CI green again.
- (loop 2) `4ded389` Redis backup/restore scripts and operations runbook, rehearsed (B-07);
  `dcbfcd5` revisions and a stale-edit check on saved accumulators, client included (B-04);
  `d0b1362` + `1af1bf4` change password and delete my account (B-21, B-22); `fb32b1e` API docs.

## 4. Critical issues fixed
- CI on `main` had failed on every push since 5 Dec: the assistant route tests needed a live
  Redis. Fixed in `09c3958`.
- No P0 found. P1 fixed:
  - Money rounding: half-cents rounded the wrong way. 1 × 1.015 showed 1.01, the exact
    figure is 1.02. Sums drifted (1000 × 0.1 ≠ 100 in floats) (B-01).
  - A saved bet could be half-written (record without index or the reverse). Concurrent saves
    could pass the 200-per-user limit (B-02).
  - A failure part-way through deleting a user left it half deleted, its email still claimed
    (B-18).
  - Stake and cash-out edits on tracked bets left no record of the earlier value (B-08).
  - There was no type check (B-06). It now runs in CI.
  - Users could not change their password or delete their own account (B-21, B-22).
  - An edit racing a delete could bring a deleted accumulator back. Two devices editing one
    accumulator silently overwrote each other (B-04).
  - There was no off-volume backup, and a restore had never been tried (B-07).

## 5. Security / architecture changes
- Sign-ups throttled per address, 5 per hour; 429 `rate_limited` (B-03).
- `X-Request-Id` on every response; incoming ids are validated so they cannot inject into log
  lines (B-05).
- Password change ends every session (B-21). Self-service deletion removes everything in one
  transaction (B-22). Both need the password and are throttled per account and IP, so a stolen
  session cannot be used to guess it.
- Optimistic concurrency on saved accumulators: `rev` + `ifRev`, 409 `conflict` (B-04).
- Operations: Redis backup and restore scripts, runbook `docs/operations.md` (B-07).
- Migrations: none. New fields (`rev`, `audit`) are additive; older records read as rev 0 and
  an empty trail.
- `kv.batch()` transaction primitive in the data layer (B-02, B-18). `shared/money.mjs` is the
  one place for money arithmetic (B-01). Server-written audit trail on tracked bets (B-08).
- No migrations. Stored stakes and cash-outs are normalised to whole cents when written; existing
  records are read as before.

## 6. Performance / UX changes
- `c66600a`: on phones, the day switch wraps 2 × 2. Before, "Mixed" was hidden behind a
  sideways scroll.
- Account settings dialog (B-21, B-22): labelled fields, `aria-invalid` and alert/status
  messages, a focus trap, Escape to close, scrolls within the viewport on small screens, and a
  destructive action that needs a ticked confirmation and the password. No dark patterns.
- Edit conflicts are explained ("changed somewhere else; the latest version is shown") rather
  than silently lost (B-04).
- No performance work in these loops beyond the existing caching. Not measured.

## 7. Test commands and results (latest: loop 2 iteration 2, branch head `fb32b1e`)
| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | pass |
| Type check | `npm run typecheck` (`shared/` only) | pass |
| Tests + coverage | `REDIS_URL=redis://127.0.0.1:6399 npx vitest run --coverage --maxWorkers=2` (Redis unreachable, as in CI) | 1167 / 1169: two UI cases failed under load (a 30 s timeout, a 1 s `findBy`). Both pass alone, and `npx vitest run --project ui --maxWorkers=2` passed **344 / 344**. The node project passed in full in the first run. See B-15 |
| Build | `npm run build` | pass |
| Dependencies | `npm audit` | 0 vulnerabilities |
| e2e | `npm run e2e` | 15 / 15 |
| CI | GitHub Actions on `main` `09c3958` | pass (the loop 2 commits are not pushed) |
| Restore drill | `scripts/redis-backup.sh` + `scripts/redis-restore.sh` | 76/76 keys identical; the API served the same slate from the restored copy |
| Browser check | live API + Vite | password change and account deletion end to end; no leftover keys |

Each new behaviour test was confirmed failing without its fix: B-01 (3), B-02 (6),
B-03 (1), B-08 (2), B-18 (2), B-06 (1), B-05 (2), B-04 (7 + 2 client), B-21/22 (4 API + 3 UI). B-09 pins behaviour that was already correct.

## 8. Remaining technical debt
Open in BACKLOG.md:
- B-15: UI tests still time out occasionally on a loaded developer machine (CI passes).
- B-16: e2e is not in CI, and CI runs only on `main` pushes and PRs.
- B-19: the type check covers `shared/` only, non-strict.
- B-20: the accumulator edit lock is per process; several API processes need Redis WATCH or Lua.
- B-13 mixed tickets have no AI summaries; B-14 old 8 Dec history entries are undated; B-17
  `CORS_ORIGIN` defaults to `*` (reads only, no credentials).
- Odds and probabilities for display use float rounding (`r2`): display only, not money.

## 9. Enterprise-readiness gaps
- **No email:** no password reset, verification or neutral sign-up reply (B-12, blocked on a
  provider decision).
- **Single instance:** one Redis holds everything, and the API's concurrency guard assumes one
  process (B-20). There is a rehearsed backup/restore (B-07) but no replica or automatic failover.
- **Observability:** JSON logs and request ids exist, but nothing ships them anywhere. There are
  no metrics, alerts or error tracker.
- **Delivery:** no staging environment, container image or deploy pipeline beyond `npm start`;
  e2e is not in CI (B-16).
- **Responsible gambling:** a self-declared 18+ gate and no personal limits (B-10, B-11,
  blocked).

## 10. Blocked items needing human decisions
- **B-10:** Is the 18+ self-declaration enough for where you plan to operate, or do you need
  real age or identity verification? Which countries?
- **B-11:** Should users get an optional weekly stake budget or cool-off period on tracked
  bets? These would be warnings only, since the app places no bets.
- **B-12:** Should BetPredict send email (a paid provider)? It would enable password reset,
  verification and a sign-up reply that does not reveal existing accounts.

## 11. Recommended next steps
1. Decide B-10, B-11, B-12.
2. B-16: add e2e to CI and run CI on every branch; then push `ralph/hardening` (loop 2 commits)
   to `main`.
3. B-20: Redis-side compare-and-set for accumulator edits before running more than one API process.
4. Ship logs to a store with alerts on `request_failed` and on `/api/health` 503. Schedule
   `npm run redis:backup` with off-host copies.
5. B-19: widen the type check to `server/` and `scripts/`.
