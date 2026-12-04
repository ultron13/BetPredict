# Build status
_Last iteration: 2026-12-05 (loop 2, iteration 1) · commit see `git log -1` · tests 424/424 · coverage 98.9 % statements_

Loop 2 goal (user): rectify the project against `PROMPT.md`, `TEST.md` and `README.md` with
scientific, mathematical and engineering rigour. Work the `PROMPT.md` §5 backlog top-down, one
task per iteration, tests first.

## Current task / next priority
- Next: **A2 Proper scores and intervals** (`shared/metrics.mjs`; `stats.mjs` emits `ci`, `n`,
  log loss, RPS, Brier), because accuracy figures today have no intervals and no proper score.

## Backlog (PROMPT.md §5)
### P0-A Prediction integrity
- [x] A1 De-margining: ALG-DM-01..08 ✅ (iteration 1)
  - `shared/odds.mjs`: `impliedRaw`, `booksum`, `demargin` (proportional, additive, power default,
    shin, oddsRatio; bisection to machine precision), `shinTwoWay`.
  - `eventToEntry` uses power, keeps `probs` unrounded and records
    `market: { method, param, booksum, bookmakers, snapshotAt }`, which the slate keeps on the match.
  - Shin's closed form (flagged "verify" in the research) checked two ways: it reproduces the
    research vector (z = 0.027923) and, on every two-way book tested, equals the additive closed
    form, which is the known two-outcome identity. It is the formula used by the `implied` R package.
- [ ] A2 Proper scores and intervals
- [ ] A3 Retire the seeded model
- [ ] A4 Score-matrix module
- [ ] A5 Same-match joint probability and honest acca risk
### P0 Foundation
- [ ] B1 Persistence layer
- [ ] B2 Auth
- [ ] B3 Age gate and RG
### P1
- [ ] B4 Saved accumulators API · [ ] B5 Compare accumulators
- [ ] B6 Missing assistant tools · [ ] B7 Conversation persistence
- [ ] B8 Streaming replies: largely done in loop 1 (SSE `step` / `delta` / `done`); check AI-STREAM-* IDs before ticking
- [ ] B9 Chat UI completeness · [ ] B6a Golden conversation
### P2 / P2-A
- [ ] B10 Source registry and jobs · [ ] B11 Admin · [ ] B12 Match statistics · [ ] B13 Markets
- [ ] A6 Data loader · [ ] A7 Fitted Dixon–Coles · [ ] A8 Backtest · [ ] A9 Calibration
- [ ] A10 Consensus as probability · [ ] A11 Ratings · [ ] A12 Risk tiers
### P3
- [ ] B14 Dashboard: partly done in loop 1 (consensus, featured acca, quick actions, tracked bets)
- [ ] B15 Tracking: partly done in loop 1 (Performance 7/14/31 days, bet tracker)
- [ ] B16 Dark theme and responsive: dark theme default + toggle and two axe audits done in loop 1
- [ ] B17 E2E · [ ] B18 Docs

## Bugs / blockers
- (fixed, iteration 1) `tips[].bookmakers` counted bookmakers that priced no h2h market
  (3 instead of 2 in the test fixture) → now counts only books that priced the market.
- (fixed, iteration 1) `npm run lint` failed on `research_notes/` worked-example scripts →
  excluded from lint (reference notes, not app code).

## Test log (newest first, keep last 10)
- 2026-12-05 verify ✅ 424/424, cov 98.93 %, build ok; e2e n/a; IDs ticked: ALG-DM-01..08

## Manual checks
- (none yet in loop 2)

## Loop 1 (enterprise feel and bet tracking), committed as 9458f77
Bet tracker (placed bets graded from final scores with stored leg results, cash-out, reporting
periods, highlights, sortable table, CSV / print / backup), BetPredict accumulator history API,
dark theme default with toggle, Overview dashboard panels, command palette, SSE streaming
assistant, focus traps, two axe-core audits (0 violations), `TRUST_PROXY` (fixed an
X-Forwarded-For rate-limit bypass), cross-tab sync (fixed multi-tab data loss), asset caching
and deployment docs. Full log: `git show 9458f77:BUILD_STATUS.md`.
