# Code review of BetPredict, iteration 166

_Researched 2026-12-28 · question: which defects are in the code written since the 2026-12-22 review, or in areas it did not reach, and do its fixes F1–F15 hold?_

Read-only review of commit `aa198a6`. Findings already in "Open items: the single register"
(`ENTERPRISE_PROGRESS.md`) or `docs/GO_LIVE.md` are left out. Confidence: **ran it** (reproduced by a
script), **read it** (from the code) or **plausible**. The scripts are in
`/tmp/claude-0/s/570008459259/scratchpad/review-code/` and use invented matches and accounts.

## Answer

| Severity | Count | Findings |
|---|---|---|
| P0 | 0 | |
| P1 | 1 | G1 |
| P2 | 3 | G2, G3, G4 |
| P3 | 9 | G5–G13 |

1. **G1 (P1, ran it).** A pick that combines two things, such as "Arsenal to win and both teams to
   score", is graded on one part only: "won" at 2-0. It can also become a ticket leg.
2. **G2 (P2, ran it).** Results carry no sport. A football score graded a basketball match between
   clubs of the same name.
3. **G3 (P2, ran it).** A bet tracked while the account's list is still loading disappears, with no error.
4. **G4 (P2, ran it; not reachable live today).** Two games of the same pairing on consecutive days
   both get the first game's score. F1's fix covers only gaps of more than one day.
5. **G5 (P3, ran it).** Closing line value is computed for picks the grader refuses.

F2 and F1 are only partly closed (G1, G4). The other thirteen earlier fixes were not found broken;
F9, F10 and F13 were not checked separately. No route was found that lets one account read another's
data, and no path around a running self-exclusion break.

## Findings

### P1

#### G1. Combined and qualified picks are graded on one part only

- **Where:** `shared/predictions.mjs` `unsettleable` (line 74), `namedOutcome` (113), `settleTip`
  (370 on), `gradeTip` (329 on); `shared/accumulators.mjs:83` `isGradable`. Source of such text:
  `scripts/lib/providers.mjs:275` `extractTipLines` (Sportskeeda "Tip N" lines).
- **What is wrong:** F2's fix refuses halves, corners and one team's total. It does not refuse a
  second condition. A result pick is won when it contains the winner's name; a BTTS or totals pick is
  read for its first yes/no or line. Words after that are ignored.
- **Failure scenario** (Arsenal v Chelsea; `node grade2.mjs`, `node grade3.mjs`):

  | Market | Pick | Score | Ledger | True |
  |---|---|---|---|---|
  | Match Result | Arsenal to win and both teams to score | 2-0 | won | lost |
  | Result | Arsenal to win to nil | 2-1 | won | lost |
  | Result | Arsenal to win and over 2.5 goals | 1-0 | won | lost |
  | Match Result | Arsenal to win by 2+ goals | 1-0 | won | lost |
  | Match Result | Arsenal not to win | 2-0 | won | lost |
  | Match Result | Arsenal -1 | 1-0 | won | void, or lost in a three-way market |
  | Result | Arsenal draw no bet | 2-0 | lost | won |
  | Both teams to score and over 2.5 goals | Yes | 1-1 | won | lost |
  | Total Goals | Over 2.5 and BTTS | 3-0 | won | lost |

  `isGradable` is true for all of them, so they can become ticket and slip legs. The grade is permanent
  and counts in the source's hit rate. Related, but not usable as a leg: Correct Score "Chelsea 2-1"
  (away side named first) is lost at 1-2 and won at 2-1.
- **How often:** not measured. `extractTipLines` passed four synthetic lines of this kind through
  unchanged. The one snapshot in `public/data` holds none. bettingexpert picks are not affected: its
  market map is anchored and sends unknown markets to "Other".
- **Severity / confidence:** P1, as for F2: wrong, permanent grades. Ran it. If a count over the stored
  slates finds none, P2 is fair.
- **Fix:** add a reason to `unsettleable`: `combined`. For result markets, remove the team name, "to
  win", "win", "draw" and the known double-chance form; for BTTS remove yes/no; for totals remove
  side, line and "goals". If words remain, the tip is void and not gradable. Put the table above in
  the settlement tests. First count matching picks in the stored slates, so the effect on the record is known.

### P2

#### G2. Results are not separated by sport

- **Where:** `scripts/lib/results.mjs:71–112` `addResult` (key is `home|away`);
  `scripts/lib/settlement.mjs:38–62` `lookup`, called by `settleSlate` for every sport.
- **What is wrong:** all sources write into one map and one list, and nothing records the sport.
  Olympiacos, Panathinaikos, Real Madrid, Barcelona, Bayern and others field teams in football and
  basketball, some also in handball and volleyball.
- **Failure scenario** (`node results.mjs`): the basketball match Olympiacos v Panathinaikos was settled
  2-1 from a football-data.org score, one hour after tip-off; Moneyline and Over 160.5 were both
  lost. The other way, a football Real Madrid v Barcelona was graded 85-79 from The Odds API and Under
  2.5 lost. It needs the same pairing in two sports within a day. The first direction can happen live;
  the second needs The Odds API key, which live does not have.
- **Severity / confidence:** P2: permanent and wrong, but rare. Ran it.
- **Fix:** put `sport` on every result row, in the map key and in `lookup`. Football-only sources pass
  `football`. A manual override without a sport stays valid for any sport, or requires one.

#### G3. A bet tracked while the account's list loads is lost without a word

- **Where:** `src/hooks/useSlip.js`: the load effect sets `server.current = null` and later
  `setSaved(items)`; the push effect returns while `server.current` is null. Buttons without a loading
  guard: `src/pages/Accumulators.jsx:246`, `src/components/MatchCombos.jsx:75`.
- **What is wrong:** the loaded list replaces the local one. Anything added in between was never sent.
- **Failure scenario** (`copy/tests/ui/zz-review.test.jsx`, case F): signed in, list pending, `track()`
  returns an id and the bet shows. The list arrives: saved 0, server calls none, error null. On a slow
  phone that window lasts as long as `/api/accumulators`. The page has already said "Tracked", so the
  person's record and monthly-limit total are short by one bet.
  By reading, the same window reopens on every reload (after a conflict on another device, or after the
  assistant saves), and then edits to existing bets are lost as well. If the first load fails, the
  status is "error" and what is added then is not sent either.
- **Severity / confidence:** P2. Ran it for the first load; read it for reloads.
- **Fix:** when the list arrives, keep local entries that were added since the load began (ids not on
  the server and not previously known) in front of it, and let the push effect create them. Reapply
  edits made during a reload, or disable the buttons until `sync.status` is `ready`.

#### G4. The same pairing on consecutive days takes the first game's score (F1, incomplete)

- **Where:** `scripts/lib/results.mjs:97` (a second score within one day is a "conflict" and is
  dropped); `scripts/lib/settlement.mjs:40–44` (`nearDates` accepts a day either side).
- **Failure scenario** (`node results.mjs`): Celtics v Knicks 120-99 on 26 December and 90-110 on
  27 December. The 27 December game was graded 120-99, "won"; the true score was logged as a conflict.
- **Severity / confidence:** P2. Ran it. It affects back-to-back games in basketball and cricket, which
  only The Odds API supplies, so it cannot happen live until that key is set. Fix it before then.
- **Fix:** keep one row per pairing and date. In `lookup`, prefer a row with the exact date; use the
  one-day tolerance only when a single row lies in the window. Scores of the same date stay a conflict.

### P3

#### G5. Closing line value is given to picks the grader refuses

- **Where:** `shared/closing.mjs:92` `totalsPick`, `:137` `closingValue`; used at
  `scripts/lib/track-record.mjs:134`.
- **Failure scenario** (`node grade2.mjs`), closing home 0.5 and over 2.5 at 0.5: "First half goals Over
  2.5" at 6 gives +2.0 (200 %), "Arsenal total goals Over 2.5" at 5 gives +1.5, "Half Time Result: Arsenal" at
  2.6 gives +0.3, "Total Corners Over 2.5" at 1.01 gives −0.495. Void rows count in the average on purpose,
  so one such pick moves a source's figure a lot.
- **Severity / confidence:** P3, since closing prices need The Odds API. Ran it.
- **Fix:** return null when `unsettleable(tip, home, away)`, including G1's new reason.

#### G6. Two breaks chosen at the same moment can leave the shorter one

- **Where:** `server/auth.mjs:532` computes the end from the user read at the start of the request;
  `scripts/lib/db.mjs:496–499` stores it as given.
- **Failure scenario** (`copy/tests/server/zz-review2.test.mjs`, output `race-output.txt`): with 15 ms per
  Redis call, one year and 24 hours sent together, in that order: 10 of 10 accounts ended with 24
  hours, although the first answer said one year. A break that is already running cannot be shortened
  this way, and the form blocks double presses, so it takes two devices or a script. With no added
  latency it did not occur in 20 tries.
- **Severity / confidence:** P3. Ran it.
- **Fix:** in `nextUser`, keep the later of the stored and the new end; that step already runs under compare-and-set.

#### G7. Starting a break shares a limit with other account actions

- **Where:** `server/auth.mjs:350` `accountLimit`, used at 527 and nine other routes (password, email,
  export, limit, two-step).
- **Failure scenario:** someone uses up the window on wrong passwords or two-step codes, then wants a break
  and is refused with 429 until the window ends.
- **Severity / confidence:** P3. Read it.
- **Fix:** a separate, generous limiter for `/self-exclusion`.

#### G8. A notice about new accumulators can arrive in the night

- **Where:** `server/push-notices.mjs:165`: a time to live of 6 hours.
- **Failure scenario** (`zz-review.test.mjs`, case E): sent at 22:41 local time to a phone that is off, it can be
  delivered until 04:41, outside the hours the code keeps for sending, when "today's" accumulators are
  yesterday's. A break started after the send does not recall it.
- **Severity / confidence:** P3. The time to live was run; delivery by the push service was not.
- **Fix:** cap the time to live at the device's evening cut-off.

#### G9. A failed registration can block an address for good

- **Where:** `scripts/lib/db.mjs:407–411`: the email is claimed, then the account is written separately.
- **Failure scenario** (`zz-review2.test.mjs`, case G): the account write fails once. The next attempt says
  "already registered", yet no account exists, so signing in is impossible too.
- **Severity / confidence:** P3. Ran it.
- **Fix:** release the claim when the write fails (as `updateUser` does with `releaseEmail`), and treat a claim whose account is missing as free after a short time.

#### G10. Replacing a leg can put the same selection in twice

- **Where:** `src/hooks/useSlip.js:332` `replace` (called at `src/pages/Builder.jsx:144`);
  `server/slip-tools.mjs`, `replace_selection`. `add` and `add_selection` do check.
- **Failure scenario** (`node slip-dup.mjs`, and case H): a slip with two legs; the first is replaced by the
  second's selection. Both legs are now "Chelsea v Derby, Over 2.5" and the odds become 1.8 × 1.8 = 3.24.
  `sanitizeSlip` keeps both. In the builder this takes two selections of one match, as the list offers
  only that match's; the assistant can do it across matches. Both legs also share one key.
- **Severity / confidence:** P3. Ran the hook and the tool; the builder's list was read.
- **Fix:** refuse, or drop the old leg, when the new key is present; remove repeated keys in `sanitizeSlip`.

#### G11. A bet is removed from the list when saving it fails on the network

- **Where:** `src/hooks/useSlip.js`, the error branch of `remote.create`.
- **Failure scenario** (case F2): the create call fails with "Failed to fetch". The entry is dropped and
  only that text is shown. A tracked bet has no other copy and must be entered again.
- **Severity / confidence:** P3. Ran it.
- **Fix:** on a network error keep the entry marked "not saved" and try again on `online`; drop it only
  when the server refuses it, for example at the 200 limit.

#### G12. Two recovery codes used at once: one stays listed

- **Where:** `server/auth.mjs` `spendSecondFactor`: it writes `mfa` from the record read earlier.
- **Failure scenario** (`zz-review2.test.mjs`, case M, which repeats the function's steps on the real database
  helpers): two of three codes are spent together and two remain in the record. The claim that blocks
  reuse lasts 24 hours, after which the spent code works again. By reading, a code used while two-step sign-in is
  being turned off can also turn it back on.
- **Severity / confidence:** P3: it needs valid codes and the password. Ran the steps, not the route.
- **Fix:** remove the code from the current record inside the compare-and-set step.

#### G13. A daily job that meets the lock is skipped until the next day

- **Where:** `server/cron.mjs:97–98`: status 200 and `skipped: locked`, for the backup and unused-account jobs too.
- **Failure scenario:** the hourly refresh overlaps the backup's one daily call. No backup is made that day and
  the call looks successful. The service-level page warns after 26 hours.
- **Severity / confidence:** P3. Read it; the lock is held only for a run's length, so how often is unknown.
- **Fix:** answer 503 for daily jobs, or let the next hourly run catch up a missed one.

### Where nothing was found

- **Money and odds:** whole-cent arithmetic, whole-bet odds (`totalOdds`), quarter lines, void legs,
  cash-out, mixed accumulators, same-match combo probabilities, mixed-currency totals.
- **Statistics:** hit rate, Wilson interval, ROI and its interval, archive de-duplication, scoring rules, calibration fits.
- **Dates:** slate day, midnight change in an open tab, kick-off lock, late picks, dated Sportskeeda slugs.
- **Security:** CSRF header, sessions, change of email (also during a break), owner checks, admin
  routes, share-page escaping, push address allow-list, bot guard, the assistant's tools (arguments are
  validated, limited to the owner, nothing is placed). A running break held on every path read, including
  the redirect in `vercel.json`, offline use and sign-out.
- **Privacy:** `deleteUser` and the export cover every per-user record found in `scripts/lib/db.mjs`. No
  personal data was seen in the log calls read.
- **Tests:** a scan of all 236 test files found no `expect(true)`, `.only` or `.skip`. It does not prove that every assertion is meaningful.

## Unverified or open

**Checked by reading in full:** most of `server/`, the slip, combo, history, grading, closing, break, limit and
notice modules in `shared/`; settlement, fetch, database, statistics, exclusions, un-settle and
accumulator-rebuild scripts; the slip, account, notice, push, limit and refresh hooks; `vercel.json`.
`shared/metrics.mjs` and `shared/calibration.mjs` were read in part.

**Not checked:**

- `shared/`: aggregate, value, forecasts, legPack, models, legal text.
- `scripts/`: the model fit pipeline; `lib/` store, http, odds-api, openligadb, statarea-results,
  soccervital-results, feed-validation, acca-ai, and the providers other than tip lines.
- `server/`: build, config, auto-update, refresh.
- `src/`: the Tracker, Builder and Accumulators pages in full, `lib/auth.js`, styles.
- The Playwright specs, the whole test suite, a build, performance measurements, a real Redis, the live site.
- Whether deleting or exporting an account by password alone, without the second factor, is intended.

**Open questions:** how many stored picks G1 affects, and whether G2 has happened, need a count over the
stored slates. A wrong grade already stored needs `npm run unsettle`, which on production requires a backup and the owner's written approval.

## Sources

- The repository at `aa198a6`; `ENTERPRISE_PROGRESS.md` (register), `docs/GO_LIVE.md`,
  `docs/research/2026-12-22-CODE_REVIEW.md`, and the settlement and data-rules skills.
- Scripts in `/tmp/claude-0/s/570008459259/scratchpad/review-code/`: `results.mjs` (G2, G4), `grade2.mjs` (G1,
  G5), `grade3.mjs` (G1), `slip-dup.mjs` (G10), `race-output.txt`; under `copy/tests/`:
  `server/zz-review.test.mjs` (G8), `server/zz-review2.test.mjs` (G6, G9, G12), `ui/zz-review.test.jsx` (G3, G10, G11).
- No outside source was used.
