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
