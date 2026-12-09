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

## Iteration 3 (2026-12-09): B-08, B-09, B-18 (+ B-15 e2e)
- Baseline: unchanged since iteration 2's green run except the data snapshots the running API
  rewrites (not committed). Full checks ran after the changes.
- **B-08** `7c59725`: tracked bets keep `audit` entries `{ at, field, from, to }` for stake,
  cashOut, currency and placedAt. Server-built (a client-sent `audit` is ignored), capped at
  50, owner-only. Test B-08-1 on both kv adapters (failed before).
- **B-09** `fb8adc6`: tests show settlement and mixed-leg stamping are already idempotent: a
  re-run changes nothing (settledAt included) and counts 0, and a later conflicting score
  cannot flip a result. No code change. While writing it, I checked that the result matcher keeps
  U19, B-team and women's sides apart from the senior team (probe; no cross-match).
- **B-18** `db7cd9c`: deleting a user gathers every key, then makes one `batch()`. Test B-18-1
  failed before the change: a failure part-way left the user half deleted.
- **B-15 (part)** `626d649`: e2e UI-RESP-01 loads every page and took 28.7 s of a 30 s
  budget (all assertions passed at 120 s); it now has 90 s.
- Verify (this iteration): `npm run lint` pass; `npx vitest run --coverage` 1147/1147, 86
  files, statements 98.3 %; `npm run build` pass; `npm audit` 0; `npm run e2e` 15/15 (after
  `626d649`; the run before it had 14/15, UI-RESP-01 timing out).
- No dependencies added. All P1 items are now done. Type check is still not configured (B-06),
  so the completion bar is not met.

## Iteration 4 (2026-12-09): B-06
- Baseline: green at `8155438` (iteration 3). Only the data snapshots the running API
  rewrites were modified (not committed).
- **B-06** `d6740e1`: `tsconfig.json` (`allowJs`, `checkJs`, `noEmit`, non-strict) over
  `shared/**/*.mjs`; `npm run typecheck`; added to `npm run verify` and to CI after lint.
  It reported 22 findings. 21 were inference gaps in untyped JS, fixed with JSDoc on
  destructured options, an explicit `any[]`, and `Number()` around boolean subtraction (same
  result). One was a real defect: `slateZone()` defaulted to `process.env` without a guard, so it
  throws where there is no `process`. It now uses `globalThis.process?.env`. Test B-06-1
  fails without the fix and passes with it.
- **Dependency added:** `typescript` ^5.9.3, dev only, no runtime code. Why: it is the
  standard checker for JS via `checkJs`, needs no source rewrite, and the loop requires a
  passing type check. `@types/node` was not needed for `shared/` (types: []).
- Verify (this iteration, after the change): `npm run lint` pass; `npm run typecheck` pass;
  `npx vitest run --coverage` 1148/1148, 86 files, statements 98.3 %; `npm run build` pass;
  `npm audit` 0. e2e was not re-run: nothing in this change reaches the UI beyond
  `slateZone`, which the UI does not import. Last run: 15/15 in iteration 3.
- State: every P1 is done, B-10/B-11 are blocked with questions, and there is no P0. New
  finding: B-19 (widen the type check).

## Iteration 5 (2026-12-09): B-05
- Baseline at `41611f0`: all checks had passed in iteration 4.
- **B-05** `3687edd`: every response sets `X-Request-Id`. A well-formed incoming id
  (`[A-Za-z0-9._-]{8,64}`) is kept; anything else is replaced with a UUID, so a client cannot
  inject into logs. `request_failed` log lines and 500 bodies carry `requestId`. Test B-05-1
  failed before the change. Three existing tests compared the 500 body exactly; they now
  expect the id, which is the documented change.
- Verify (this iteration): `npm run lint` pass (after fixing one useless escape in the new
  test); `npm run typecheck` pass; `npm run build` pass; `npm audit` 0.
  `npx vitest run --coverage`:
  - first run: 2 failures;
  - second run: 14 failures, all `Test timed out in 5000ms`, at load average 9-11 while an
    earlier verify command was still running in the background;
  - third run, alone at load ~5: **1149/1149**, 86 files, statements 98.3 %.
  This is recorded under B-15; the timeouts are not hidden. e2e was not re-run, because the
  only UI-facing change is a response header. Last run: 15/15 in iteration 3.
- No dependencies added.
