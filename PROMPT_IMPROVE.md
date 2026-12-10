# Ralph task: make BetPredict measurably better

Follow the iteration protocol in `PROMPT.md` §0 (orient, baseline, tests first, implement,
`npm run verify`, update `BUILD_STATUS.md` and `TEST.md`, commit, stop) and its
non-negotiable rules in §4 and fixed decisions in §3. This file replaces PROMPT.md's backlog
for this loop only.

**One item per iteration**, the first unfinished one in the order below. "Better" means each
item's *Done when* is true and shown with evidence; it never means more features than listed.

## Before the first item (iteration 1 only)

- If the working tree has uncommitted changes when you start, do not discard or rewrite them.
  Run `npm run verify`; if it is green, commit them on their own ("accumulators: 2/4/5-leg
  sizes, spread rules, AI retry") before starting I-01. If it is red, fixing that is I-00.
- Record the baseline in `BUILD_STATUS.md` under a new heading `## Loop 5: improvements
  (PROMPT_IMPROVE.md)`: test count, coverage, `npm run e2e` result, and the numbers each item
  below measures (duplicate fixtures, TBD kick-offs, unsettled tipped matches, main bundle size).

## Items (priority order)

### P0: the numbers must be right

- **I-01 ★ Each fixture counts once.** Preview sites publish days ahead, so one fixture sits
  on several slates (on 2026-12-07, Chelsea v Liverpool was on both the 4 Dec and the 5 Dec
  slates) and is graded and counted twice: the 31-day hit rate showed n = 57 where about 37
  fixtures exist. Give every fixture one identity (`shared/identity.mjs`, the same team and
  kick-off date), count it once in `computeStats`, `accumulatorStats`, `summariseSlate`,
  Results and the source track records, and prefer the slate whose date is the kick-off date.
  Do not delete stored history; dedupe on read.
  *Done when:* a test with the same fixture on two slates counts it once everywhere above, and
  the real stats on this machine no longer double-count (record before/after n).
- **I-02 ★ Real kick-off times.** Most SportsMole legs show "TBD". Fill `kickoffUtc` from a
  permitted source that states it: the bettingexpert schema already parsed, the article's own
  schema.org data, or football-data.org `/v4/matches?date=` (the key is set; same paced
  client). Never guess a time. *Done when:* tests on saved fixtures; the count of tipped
  matches with "TBD" on today's slate drops (record before/after), and the rest still say TBD.
- **I-03 Settlement coverage is visible.** Tipped matches outside football-data.org's free
  competitions (Scottish Premiership, League One, NBA/NCAA basketball) never settle and stay
  "pending" forever. Per competition, report how many tipped matches have no result source,
  on the Data sources page and in the admin data-quality panel, and mark such a match
  "no result source" instead of pending once it is 48 h past kick-off. Add a free, permitted
  result source only if its terms and robots.txt allow it (record what you checked).
  *Done when:* tests; the page shows the real gaps for 4–7 Dec.

### P1: more and better predictions

- **I-04 A bigger pool of real picks.** Only 23 of 247 matches had an expert pick on
  2026-12-07, so accumulator tickets reuse the same games. Find at most one additional
  prediction source per iteration whose robots.txt and terms permit it; add a parser with a
  test on a saved HTML/JSON fixture, provenance, and an ingest report like the others. If no
  source is permitted, record each one checked and why in `BUILD_STATUS.md` and move on.
  `THE_ODDS_API_KEY` is the user's decision: list it under "Needs the user", never sign up.
  *Done when:* either a new source adds real picks on today's slate (record the count) or the
  checked-and-rejected list is recorded.
- **I-05 Statistics now that the key is set.** `FOOTBALL_DATA_API_KEY` is configured, so
  match statistics (B12: table, form, head-to-head) should show for covered matches. Run
  `npm run fetch`, check the match panels in the browser, fix what is wrong.
  *Done when:* a manual check with screenshots notes how many covered matches show statistics.
- **I-06 Open algorithm tests that need no download.** ALG-FIT-01..03 and ALG-BT-01..02 in
  `TEST.md` (synthetic data, seeded generator). ALG-DATA-01/02 wait for the user's decision on
  football-data.co.uk (PROMPT.md); do not download from it.

### P2: quality the user can feel

- **I-07 ★ End-to-end journeys pass and cover the new features.** Run `npm run e2e`; fix
  failures. Add journeys for: the accumulator size picker (2 to 30, default 6) and ticket
  switcher; Results with settled matches; the stale-slate notice (browser clock moved ahead);
  the admin Refresh panel. Mobile (375 px) included. *Done when:* `npm run e2e` is green.
- **I-08 SEC-06.** Saved-accumulator names and chat text containing `<script>` render as
  text. *Done when:* the test passes.
- **I-09 Speed.** Record the main JS chunk size from `npm run build`. Lazy-load the heaviest
  routes (charts, assistant, admin) if they are in the main chunk. *Done when:* the main chunk
  is smaller than the baseline and no page behaves differently (e2e green).
- **I-10 Definition-of-done sweep** (PROMPT.md §6): Performance page check, manual smoke of
  every page at 1280 and 375 px with no console errors, no-fake-data and secrets sweep
  (`git grep` for keys, `.env` never tracked). Record each with evidence.

### P3: user request (2026-12-08)

- **I-11 ★ Daily tickets, built at midnight and posted in the app.** The user: "our app should
  automatically create and post daily tickets everyday", "In the app and be build midnight".
  The API's hourly check drifts, so the build landed anywhere up to an hour after midnight,
  or not at all while the server was down. *Done when:* the running API wakes at 00:01 local
  every day and that run fetches (building the new date's tickets), a failed run is retried
  within minutes, `/api/admin/refresh` shows the next build time, the Overview and Accumulators
  pages say how many tickets were posted and when, and the cron fallback defaults to 00:01.
  No external posting (Telegram, email) and never placing bets.

### P4: user request (2026-12-11)

I-12 to I-23 were added and finished in earlier sessions; see `BUILD_STATUS.md`.

- **I-24 ★ More settled results.** On 2026-12-10 the live slate had 174 matches. Only **1**
  was settled; 92 tipped matches were pending and 81 had no tip. Settlement takes final
  scores from The Odds API (basketball and cricket; `THE_ODDS_API_KEY` is not set), manual
  overrides, football-data.org (its 12 free competitions), TheSportsDB (the free key returns
  only a few events a day) and SoccerVital pages (`scripts/lib/results.mjs`). Most tipped
  matches outside those 12 competitions, and in the other sports, can never be graded.
  - **Slice 1, measure:** for the slates in local Redis, count the tipped matches past
    kick-off by sport and competition, and how many each current source can settle. Record
    the baseline in `BUILD_STATUS.md` (n settled, n gradable, the biggest uncovered groups).
  - **Slice 2 onward, add sources:** for the biggest uncovered groups, add a result source
    that is **permitted and free without signing up** (an open API or a page whose
    robots.txt and terms allow it). Record what you checked for each source, as I-04 and
    I-14 did. Candidates to evaluate, not a promise that they qualify: OpenLigaDB (open API,
    German and other leagues), and the free tier of a source already in use. A source that
    needs a key or sign-up goes under "Needs the user" with the exact sign-up step; never
    sign up yourself.
  - **Rules:**
    - a score is used only when the source states it for that fixture: same teams, the
      fixture's own local date, and a finished status;
    - names are matched the way `results.mjs` already does;
    - never guess a score, never use a live or half-time score, and never settle a postponed
      match.
  - *Done when:* each new source has tests with recorded fixtures (no network in tests).
    On real data on this machine (`npm run settle` against local Redis), the number of
    settled tipped matches went up, recorded before and after with n. Results and the
    coverage panel show the new sources. Each source checked and rejected is recorded with
    the reason.

## Rules for this loop

- Never place bets, log in to or act on any betting site or account. Never handle passwords.
- Never commit `.env` or print a key. Never fabricate matches, picks, odds, times or results:
  if a source does not state something, the app says "Not available" or "TBD".
- Respect each source's robots.txt and terms; record what you checked when adding one.
- Nobody answers questions during the loop. A decision that is the user's (a new paid key,
  the Sportskeeda user-agent question, football-data.co.uk) goes under "Needs the user" in
  `BUILD_STATUS.md`; pick the reversible option or skip the item, and continue.
- Do not change accumulator rules, sizes or the stale-slate behaviour beyond what an item says.
- Keep `npm run verify` green at every commit (lint, 85 % coverage gate, build). Run
  `npm run e2e` whenever the UI changed. Restart the API and Vite dev servers before a manual
  check (`npm run server`, `npm run dev`); the age gate's localStorage key is `bp.age18`.
- Tests go in `TEST.md` as `IMP-<item>-<n>` and are ticked only when they pass.

## Completion

When every item is either done (its *Done when* is true and recorded) or blocked with the
reason and the user's decision it waits for, `npm run verify` and `npm run e2e` are green, and
`BUILD_STATUS.md` has a before/after table of the baseline numbers, end the loop in this order:

1. As your **last tool call**, run `rm -f .claude/ralph-loop.local.md`. The stop hook checks
   that file first, so the session stops even if the hook misses the promise (it reads the
   session log and can run before your last message is written there). This is the same as the
   user running `/ralph-loop:cancel-ralph`.
2. Then end your final message with this line, with no tool call after it:

<promise>BETPREDICT IMPROVED</promise>

Never output that phrase or remove the state file otherwise.
