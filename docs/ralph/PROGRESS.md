# BETPREDICT hardening: iteration log

## Iteration 1 (2026-12-09): Discovery
- Branched `ralph/hardening` from `main` (`38957a4`). `main` is untouched from here on.
- Carried-over work committed first as its own change: `c66600a` (I-23). It was finished before this loop
  (mixed tickets' own track record; phone layout of the day switch). Targeted tests passed
  before the commit, and the full baseline below ran on it.
- Baseline (exact commands and results in REPORT.md §2): lint pass; type check not configured;
  vitest 1124/1124; coverage 98.3 % statements; build pass; npm audit 0.
- Audit of security, data integrity, money logic, reliability, tests, UX/RG and docs
  → BACKLOG.md: 0 P0, 5 P1 (B-01, B-02, B-03, B-08, B-09), 7 P2, 3 P3, 2 blocked.
- No dependencies added. No code changed beyond the state files.
- Not done this iteration: e2e was not re-run (it last passed 15/15 earlier the same day,
  before the loop).

## Iteration 2 (2026-12-09): B-01, B-03, B-02
- Baseline re-check: the branch was unchanged since iteration 1's green baseline (docs only), so
  the full checks ran once after the changes (below).
- **B-01** `15f5381`: `shared/money.mjs` does exact decimal money (BigInt, rounded once, half
  away from zero). `slipSummary`, `settleSlip`, `settleTracked`, `trackerSummary` and
  `profitSeries` use it. Stored stake and cash-out are kept in whole cents. Real bug shown by
  a test: a stake of 1 at 1.015 showed a 1.01 return; the exact figure is 1.02. Tests:
  `tests/shared/money.test.mjs` (9). With the `slip.mjs` change stashed, 3 of them fail.
- **B-03** `14919aa`: sign-up throttle per address, 5 per hour (`registerLimitPerWindow`;
  the e2e server sets 1000). Test `B-03-1`; it fails with the limiter removed.
- **B-02** `f6989b9`: `kv.batch()` (MULTI/EXEC on Redis, synchronous in memory). It is used for
  saved accumulators and conversations (save, update, delete). A save racing past the
  per-user limit rolls itself back by position. Contract tests B-02-1..3 run on both
  adapters; all 6 fail before the change. Also checked against the local Redis container:
  batch applied with its TTL, and an unknown op rejected with nothing written.
- Verify (run this iteration): `npm run lint` pass; `npx vitest run --coverage` 1140/1140,
  85 files, statements 98.29 %; `npm run build` pass; `npm audit` 0. The suite passed with the
  dev servers running (no B-15 timeouts this time).
- No dependencies added. New finding: B-18 (user deletion is not batched).
