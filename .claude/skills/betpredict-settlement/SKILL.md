---
name: betpredict-settlement
description: Rules and checks for changing how BetPredict matches results to fixtures and grades tips, tickets and tracked slips (shared/predictions.mjs, shared/slip.mjs, scripts/settle.mjs, scripts/lib/results.mjs, scripts/lib/settlement.mjs, the result sources). Use for any change to grading, settlement, results sources or markets.
---

# Settlement and grading

A wrong grade goes into the public track record and is never revisited, so the rule is:
**grade only what the final score settles for certain; otherwise leave it void or pending.**

## Rules

1. **One grading function per meaning.** Tips, the ledger, tickets and users' slips must agree;
   `settleTip` and `gradeTip` differ (whole vs split results for quarter lines). A slip that
   pays a quarter line as a whole bet is a money bug.
2. **Match a result to the fixture, not just the teams.** Same-name pairings recur (two-legged
   ties, playoff series, league and cup). Check the date or kick-off, and never settle a match
   that has not kicked off. A score carries its sport (`addResult(..., sport)`, `resultKey`) and
   settles only that sport; only the manual override has none (iteration 170).
3. **Periods and units matter.** Full-time goals settle only full-time goals markets: half-time,
   first-half, corners, cards and team totals need their own data, else void. Regulation-time
   picks (`period: 'regulation'`) are graded only when overtime could not change them
   (iteration 67). A pick with a second condition ("to win and both teams to score", "to win to
   nil", "by 2+") is void, never graded on one part (`unsettleable` returns 'combined', iteration
   170). A result pick is read the other way round: it counts only when nothing but one side's name (or
   "draw") and a plain "to win" is left (`pickedSide`, iteration 200), so an unknown condition is void.
   Words added to a team's name must be club words (`DROP` and `GENERIC` in `shared/identity.mjs`); only "... to win" in full may carry a longer name
   (iteration 204). Never rely on a list of refused conditions: try the change on conditions written as titles, too. Before changing `unsettleable`, compare old and new grades on the picks the live site serves.
   Since iteration 215 every market the score settles is read that way, its name as well as its pick (`PLAIN_RESULT`,
   `PLAIN_TOTALS`, `PLAIN_BTTS`, `plainTotal`, `scoreNamed`): a new market or wording needs its own plain form, and is void until
   it has one. A scraper must not cut words off a pick (`withoutAsides` in `providers.mjs`): the grader cannot refuse what it never sees.
   A fault found in one market is looked for in all of them, in the reader, and in saved bets and the builder (`gradeSlipLeg`,
   `selectionOptions`), before it is called fixed (iteration 217 found it there).
   A match marked `postponed` is never graded, except by the owner's manual score (iteration 200).
4. **Know what each source's score means.** Extra time and penalties must not leak into a
   90-minute market; if a source cannot say, refuse its score for that market.
5. **Picks are locked at kick-off** (`scripts/lib/pick-lock.mjs`, iteration 123): only a pick first
   seen before the stated start is graded. New code that adds or replaces tips on a stored match
   must keep to it (`startedBy`, `noteLate`, `setAsideLate`).
6. **Validate feeds** (scripts/lib/feed-validation.mjs): reject impossible scores (`LIMITS.finalScoreMaxBySport`: give a new sport its own), record
   conflicts between sources, and keep the validation totals on the settle job.

## Checks for every change

- A unit test with the exact failure scenario (teams, dates, market, pick, score) that fails on
  the old code.
- Reproduction scripts for the 2026-12-22 code-review findings are in
  `docs/research/2026-12-22-code-review-repro/` (`node lookup.mjs` etc.); turn the one you fix
  into a regression test.
- The public "How we grade" page (`src/pages/HowWeGrade.jsx`) states these rules in plain words:
  update its text and examples with any rule it covers.
- Posted accumulators are fingerprinted (`scripts/lib/posted-record.mjs`). New code that changes a posted day's
  accumulators must call `recordPosted` after saving, so the change is a new version. Never edit or delete
  `posted:log`, `posted:index` or `posted:file:*`, and add no other source's picks, links or prices to the files.
- Old stored data keeps its grades unless a migration is deliberate and recorded.
