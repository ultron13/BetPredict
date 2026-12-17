# Build status
_Last iteration: 2026-12-17 (B-13 mixed-ticket AI summaries, B-14 repair script) · commit see `git log -1` · tests 2100/2100 (13 skipped), e2e 67/67 in the affected suites · coverage 97.67 % statements_

Loop 2 goal (user): rectify the project against `PROMPT.md`, `TEST.md` and `README.md` with
scientific, mathematical and engineering rigour. Work the `PROMPT.md` §5 backlog top-down, one
task per iteration, tests first.

## 2026-12-17 — Mixed tickets get AI summaries (B-13); a repair script for undated games (B-14)

- **Found first (production):** the scheduled smoke test failed on 15, 16 and 17 Dec. `/api/health` answers 503 with `"redis":false`, so every data route answers 503. The app's code is unchanged since the 15 Dec deploy. Suspected cause: the Upstash free plan's 500K-commands-a-month limit (not confirmed; the dashboard was not reachable from this session). Not fixed in this change.
- **B-13 (owner: "ticket 1, latest batch"):** one mixed batch a day gets summaries for ticket 1 of each size (11 requests). The batch is the latest once it has stood 2 h, written by the `summaries` step after the day's own tickets. The prompt names each leg's day.
- **B-14 (owner: "repair script"):** `npm run date-undated` dates a slate's undated games from a later slate. It is a dry run by default and keeps the slate's expiry. It has not been run on production yet.
- **Tests:** 15 new (5 step, 3 selection, 1 prompt, 3 UI, 8 script/store, 1 real Redis). verify green; e2e features, journeys, a11y and mobile 67/67.

## 2026-12-15 — Icons no longer squeezed beside long text

- **Problem (live, 375 px):** an icon in a flex row next to text that wraps shrank: Data sources' external-link icon drawn 6.1 of 14 px wide, System health's ticks 13 of 18 px (beside two-line details), the Builder's add-pick icons, a Sports label and a provider status icon; at 320 px the Builder's down to 5.5 of 14 px.
- **Fix:** `.lucide { flex-shrink: 0; }` in src/styles.css (every icon is a lucide SVG).
- **Tests:** new e2e test scans every page at 320 and 375 px for an icon narrower than its size (fails on the old CSS); the existing no-sideways-scroll and target-size tests still pass.

## 2026-12-15 — Ticket legs' match details sent once

- **Problem:** the 14 Dec slate was 1.51 MB for 134 matches (over the 1,000,000 B raw budget in the 14 Dec smoke run): 1.19 MB were six mixed batches whose legs each repeated teams, kick-off and preview link.
- **Fix:** `/api/slate?legs=packed` (shared/legPack.mjs) sends each distinct set of leg match details once in `legMatches`; legs point at it with `m`; `normalizeSlate` restores them, so no page changed. Grouped by exact values, so never-rebuilt batches keep their own kick-off. Opt-in: the app and the preload ask for it; a request without it gets whole legs, so a tab on the previous bundle keeps working. Nothing stored changes.
- **Effect on the 14 Dec slate:** raw 1,511,813 → 892,255 B; gzip 55,571 → 40,100 B; identical after unpacking. The production smoke test now measures the packed URL (what the app downloads).
- **Tests:** tests/shared/leg-pack.test.mjs (6; 3 fail on the old code), slate URL test, e2e preload/day tests use the new URL.

## 2026-12-15 — Scheduled runs store fresh summaries

- **Problem:** stored stats/dates summaries were only written by a reader and expired after 15 min, while the schedules run at :01, :31 and :46. Between runs, cold instances still computed them (2-3 s), so the 04:00 UTC smoke test kept failing its 2 s p95.
- **Fix:** after every successful fetch/settle/summaries run, the cron route clears the instance cache and stores freshly computed summaries before answering (`afterRun`, failures logged as `cron_after_run_failed`, never failing the run; backup skipped). Lifetime raised to 35 min (the longest gap between runs); the 48 h no-result-source mark tolerates that.
- **Tests:** 4 new in tests/server/stored-summaries.test.mjs (3 fail on the old code).

## 2026-12-15 — /api/stats and /api/dates answer cold instances from a stored summary

- **Found (production):** the daily smoke test failed on 14 Dec (20:18 UTC) and again when run by hand today: `/api/stats` p95 3.2–3.5 s and `/api/dates` 2.1 s against the 2 s budget. A cold instance read every retained slate (~6 MB) and computed both again; warm or CDN-cached answers take ~0.1 s. (14 Dec's run also failed the slate raw-size check; today's passes. Next.)
- **Fix:** `store.saveSlate` bumps `slate:rev` on every write, and `pruneOld` when it drops a day; `getRev`, `getSummary` and `saveSummary` (1 h TTL) are new. The API stores the 31-day stats and the dates index as `{ rev, at, value }` and reuses one only at the current revision and under `SUMMARY_MAX_AGE_MS` (15 min, as the stats depend on the clock: the 48 h no-result-source mark). Otherwise it computes, as before, and stores the result. A shorter period (`?days=7`) is never stored; any store error falls back to computing.
- **Tests:** tests/server/stored-summaries.test.mjs, tests/scripts/store.test.mjs (failed on the old code).

## 2026-12-15 — Link previews and a home-screen icon

- **Found (production):** no Open Graph or Twitter tags, so a shared link showed no title, text or image; `/apple-touch-icon.png` answered 404, so "Add to Home Screen" had no icon; no `theme-color`.
- **Fix:** `index.html` carries og:title/description/url/image (absolute, the production URL already used in smoke tests), `twitter:card` summary_large_image, an apple-touch-icon link and light/dark `theme-color`. `public/og-image.png` (1200×630) and `public/apple-touch-icon.png` (180×180) are rendered from the existing favicon mark; the card says "18+ · Predictions are opinions, not guarantees."
- **Accessibility and speed, checked, no change:** axe (WCAG 2.2 AA) finds 0 violations on all 12 pages at 1280 and 375 px, in dark theme, and in the sign-in dialog and command palette. On a throttled phone (150 ms, 1.6 Mb/s, CPU ×4) LCP is 1.6 s (Overview) and 2.1 s (Predictions).
- **Tests:** tests/server/share-meta.test.mjs.

## 2026-12-15 — The Overview's accuracy panels say "Loading", or that the statistics failed

- **Found (production):** sampling every page in its first 2.5 s, only the Overview still made a false empty claim: "Accuracy by source" and "Accuracy by sport" read "No settled predictions in this window yet" until `/api/stats` answered (555 graded picks exist).
- **Fix:** both panels read "Loading the record…" while `statsLoading`, "Statistics could not be loaded." when the stats failed, and the empty text only once loaded with nothing graded.
- **Tests:** tests/ui/dashboard.test.jsx (failed on the old code); tests/ui/app.test.jsx's no-stats-API case now expects the unavailable message. e2e 68/68 (run before the app-test expectation was updated; no app code changed since).

## 2026-12-15 — Results' daily record shows a loading state, not "No settled matches"

- **Found (production):** for the first ~2–3 s of `/results?date=2026-12-14`, "Settled record per day" read "No settled matches in the retained window yet" (555 graded picks exist): neither `/api/stats` nor `/api/dates` had answered, so the chart got an empty series.
- **Fix:** Results takes `origins`; while the stats are not in (`origins.stats` unset) and the dates hold no record, the panel shows `LoadingSkeleton` "Loading the daily record". Once loaded, an empty record still says so.
- **Tests:** tests/ui/results-latest-settled.test.jsx (the loading case failed on the old code).

## 2026-12-15 — The assistant states the record's real span

- **Found:** after #257, the assistant's context still said "Provider track record (last 31 days)" over 5 days of graded picks, so its answers could repeat the overstatement.
- **Fix:** the line reads "Provider track record (last 31 days; graded picks on 5 of them so far)" while history is shorter than the window; `get_match_statistics` adds `record_days_with_graded_picks`.
- **Tests:** tests/server/assistant.test.mjs, tests/server/assistant-tools.test.mjs (failed on the old code). No live question was asked (the free allowance is shared with users).

## 2026-12-15 — The hit rate names the days it actually covers

- **Found (production):** the Overview read "Hit rate, 31 days" (53.7 %, n = 555), but the history holds 10–15 Dec and graded picks exist on 5 days. The window can hold 31 days; the record does not yet.
- **Fix:** `computeStats` reports `settledDays` (days in the window with a graded pick). `windowText()` gives "N days" from it while it is below the window, else the window. The Overview label reads "Hit rate, 5 days"; Performance and Results add "(graded picks on 5 days so far)" after the 31-day window. An older payload without the count keeps the window.
- **Tests:** tests/scripts/settlement-stats.test.mjs, tests/ui/dashboard.test.jsx (fail on the old code); tests/ui/app.test.jsx now waits for any "Hit rate, N days".

## 2026-12-15 — A saved bet's leg whose game no result source lists says so

- **Found:** after #254 fixed BetPredict's tickets, a user's own saved or tracked bet (`shared/slip.mjs`, a separate grader) still read "pending" for good on such a leg, e.g. one saved before the builder's 14 Dec warning.
- **Fix:** `gradeSlipLeg` returns `no_source` (given its slate's day) when the match `isNoResultSource`; `gradeSlip` passes the slate's day. `slipStatus` keeps the bet pending; a lost leg still loses it. `no_source` is never stored as a final result. The leg badge reads "No result source" (Builder, Tracker, Overview).
- **Tests:** tests/shared/slip-no-source.test.mjs (failed on the old code).

## 2026-12-15 — Slates and ticket history are sent as Brotli

- **Found (production):** `/api/slate` and `/api/accumulators/history` went out as gzip (the 12 Dec slate: 112.6 kB for 1.53 MB of JSON) while `/api/stats` went out as Brotli. `jsonBody` pre-encodes only gzip, and the compression middleware leaves an encoded body alone.
- **Fix:** `jsonBody` also builds a Brotli form (quality 6: 69.6 kB for that slate, 38 % less, in 28 ms against gzip's 22 ms; built once per cached body). `sendBody` sends it to any client that accepts `br`, even when it lists gzip first; gzip otherwise; plain JSON to the rest. Same ETag; `Vary: Accept-Encoding`.
- **Tests:** tests/server/body-cache.test.mjs: Brotli for `gzip, deflate, br`, gzip for `br;q=0, gzip` (failed on the old code).

## 2026-12-15 — A ticket leg whose game no result source lists says so

- **Found (production):** five tickets of 10–13 Dec read "pending" for good. Each held a Sportskeeda-only game that no result source lists (Anderlecht v Charleroi, Club Brugge v Westerlo, Al Nassr v Al Shabab, Millwall v Sheffield United; no kick-off, no competition). Tickets built since 14 Dec leave such games out; these were built before.
- **Fix:** `gradeLeg` returns `no_source` for a leg on its own slate whose match `isNoResultSource` (48 h past kick-off, or past the slate day when it has none), as the match itself already shows. Nothing is graded: the ticket stays pending, `pending` counts these legs, and `noSource` says how many. The ticket header reads "N pending (1 with no result source: it cannot be graded)"; the leg's badge reads "No result source"; the assistant says the leg cannot be graded.
- **Tests:** tests/shared/leg-no-source.test.mjs and tests/ui/accumulators.test.jsx (fail on the old code).

## 2026-12-15 — An abandoned match's badge says Abandoned; the account dialogs load on first use

- **Found (production, after #252):** Chaves v FC Porto B's details said "abandoned", but its badge above said "Postponed".
- **Fix:** `ResultBadge` takes an optional `label`; `MatchRow` passes "Abandoned" when `m.postponed.abandoned` and no result. The filter and stats still count it under Postponed.
- **Budget:** that put the main JS 36 B over its 117,000 B budget. Instead of raising it, the sign-in, create-account and account-settings dialogs (two-step sign-in included) moved to `src/components/AccountDialogs.jsx`, loaded on the first opening (preloaded on hover/focus of "Sign in"). Main: 117.27 → 114.07 kB gzip; the dialogs' chunk is 3.57 kB.
- **Failure path:** a dialog chunk that fails to load (offline, or a tab older than the last deploy) shows "This could not be opened … Reload the page" with a Close button; the next opening retries.
- **Tests:** tests/ui/local-kickoff.test.jsx (badge), tests/ui/account-lazy.test.jsx (no static import, the failure message, the real dialog); the account, two-step and dashboard tests now wait for the dialog. All fail on the old code where they test new behaviour.

## 2026-12-15 — Statarea's abandoned matches are marked, not left pending

- Live: Chaves v FC Porto B (14 Dec) stayed "awaiting result" after every settle. Statarea's 14 Dec page marks the row `abd` (abandoned, score `-:-`); the reader only knew `post`.
- `parseStatareaPostponed` now reads `abd` too, with `abandoned: true`; `markPostponed` keeps the flag on `m.postponed`. Nothing is graded, exactly as for postponed matches.
- The match details and the assistant say "abandoned" rather than "postponed"; the status filter and badge stay under Postponed.
- Tests: tests/scripts/statarea-postponed.test.mjs, tests/ui/local-kickoff.test.jsx (fail on the old code).

## 2026-12-15 — the fetch log names the games no slate keeps

Live 05:06 UTC run: "Sportskeeda basketball: 2 verdicts", yet no basketball match on the 15, 16 or 17 Dec slates carried a Sportskeeda tip, and the log only counted games "dated another day". Likely causes, not yet confirmed: an NBA article's slug date is the US date (a 01:00 Johannesburg game is the day before there), so an unmatched verdict became its own match dated yesterday and was dropped; or a team spelt apart ("OKC Thunder" does not match "Oklahoma City Thunder"). The run now logs each game dated another day that is on no slate, with its sport, teams and date (`gamesOnNoSlate`, scripts/lib/exclusions.mjs), so the next run says which. Test: tests/scripts/next-day.test.mjs.

## 2026-12-15 — the Bet tracker opens when the data is down

Live with every /api request answered 503, /tracker showed only "Data could not be loaded", though the bets it lists are kept in this browser. It is now `slateOptional` like System health: it renders without the day's slate, with each bet's stored leg results; legs not yet graded stay pending until the data is back. Test: tests/ui/app.test.jsx (fails on the old code).

## 2026-12-15 — System health marks an API that answers with an error as a warning

Checked live after #248 with every /api request answered 503: the API row said "Responding (HTTP 503)" in green beside "Redis store: Unknown — API not reachable". An answer of 500 or more is now a warning, "Responding with an error (HTTP 503, degraded)" with the status the API reports, and Redis reads "Not reported by the API" when the API answered without saying. Tests: tests/ui/health.test.jsx (fail on the old code).

## 2026-12-15 — with the data down, the message is for visitors and System health still renders

Live with every /api request answered 503: each page said "Neither the live API nor the static snapshot responded (2 attempts). Check that the API server is running, or that the daily job has written public/data" (operator instructions, and the job runs hourly), and /health showed the same instead of its checks. The message now says the data service did not respond, that it is usually brief, and that System health shows what is down; /health (`slateOptional`) renders without a slate, and says "Not reachable" without claiming static snapshots unless one loaded. Tests: tests/ui/app.test.jsx (fail on the old code).

## 2026-12-15 — Analytics and Health say they are loading, not that the API failed

The same race as #243 and #246, on two more pages. Live with /api/stats and /api/health slowed: /analytics said "No performance statistics available … Neither is available right now", and /health said "API server: Not reachable — the app is using static snapshots", "Statistics: Unavailable — settlement snapshots not found" and "No history index available" under "Not checked yet". While the statistics have no origin (health, statistics and the dates index arrive together), Analytics shows a loading skeleton and each Health row says "Checking…" or "Loading…"; the failure wording appears only once the check answered. Tests: tests/ui/health.test.jsx, tests/ui/analytics-like-for-like.test.jsx (fail on the old code).

## 2026-12-15 — the Sources page says its coverage is loading, not that the server did not report it

Live: opened while /api/stats was slow, /sources said "Settlement coverage was not reported by this server" until the statistics arrived. It now says "Loading settlement coverage…" while the statistics have no origin yet (App's `origins`; one is set when they load or fail), and only says "not reported" once they failed. Its glossary also said data was "fetched on each daily run" from four providers; it is hourly, from six (The Odds API when configured). The main chunk had reached its 117,000 B gzip budget (the change put it 3–6 B over), so the ticket-display helper from #244 moved to src/lib/legsShown.js, which only the Accumulators page loads (about 220 B off the main chunk); the budget is unchanged. Tests: tests/ui/coverage.test.jsx (fail on the old code).

## 2026-12-15 — a SoccerVital page is read for three days after kick-off, not for as long as the slate is kept

Live: Deportivo Saprissa v LD Alajuelense and CS Cartagines v Sporting San Jose (13 Dec, Costa Rica) still had no result on 15 Dec; their SoccerVital pages never said FT, and settlement read them on every hourly run. A match with a kick-off had no end to its reads (one with none stops after `SV_NO_KICKOFF_DAYS`), and pages are read oldest slate first within 40 a run, so over a month such pages would use up the budget and new games would wait. Now a match with a kick-off is read for `SV_NO_KICKOFF_DAYS` (3) days after it, or after the date SoccerVital moved it to. Test: tests/scripts/soccervital.test.mjs (fails on the old code).

## 2026-12-15 — a posted ticket's legs show their match's current names, and linked legs are said

Live mixed batch 2 of 15 Dec (posted 00:06 UTC, before #241 joined the two listings) showed leg 9 as "Inter Milan v Arsenal · Over 2.5", the men's names, beside leg 10 "Inter Milan Women v Arsenal Women · BTTS Yes", unmarked; six tickets hold the pair. Posted tickets are not changed. The card and its copied text now name each leg by the match it resolves to (by id or `formerIds`, new `legMatch`/`legsAsShown` in src/lib/matches.js), and a note says when one match carries more than one leg (they are linked). Tests: tests/ui/accumulators.test.jsx (fail on the old code).

## 2026-12-15 — an old link's message waits for the dates list before stating a range

Live: /results?date=1999-01-01 first said "It has Wed 16 Dec to Thu 17 Dec" (the next days only) and, once /api/dates answered, "Thu 10 Dec to Thu 17 Dec". The slate's 404 arrives before the list, so the range was built from the next days alone. App now passes `dates` as null while the list loads and `missingSlateText` states no range until then. Test: tests/ui/lib.test.js (fails on the old code).

## 2026-12-15 — three more spellings of one club join their fixture

A scan of the live 11–15 Dec football slates for same-time entries sharing a team found about a dozen fixtures listed twice. Today's matcher already joins most (those slates were stored before the 14 Dec fix), but not "Sandefjord v Valerenga" / "v Vaalerenga", "Viking v Ham-Kam" / "v Hamarkameratene" (13 Dec) or "Al Hazem v Al Qadsiah" / "v Al-Qadisiyah" (15 Dec). Added as aliases. Left apart on purpose: "Concordia v FCSB" / "Concordia Chiajna v Steaua Bucuresti" (FCSB and CSA Steaua are two clubs) and "Sporting FC" (more than one club). Tests: tests/shared/same-fixture-on-day.test.mjs (fail on the old code).

## 2026-12-15 — a women's game stored by an earlier run joins the one named today

Live 16 Dec slate after the 01:06 UTC run: SportsMole's older entries "Inter Milan v Arsenal", "Man City v Austria Wien W" and "Oh Leuven W v Chelsea" (stored before #239 named its women's games) were carried forward beside "Inter Milan Women v Arsenal Women" and the others, and 13 provisional tickets held both Inter entries. `carryForward` now also compares an earlier match under its women's name (its competition says women, or a team ends in W/Women/Ladies/Wfc), so the new entry absorbs it and keeps the old id in `formerIds`; a men's match with the same clubs is untouched. Tests: tests/scripts/pipeline.test.mjs (fail on the old code).

## 2026-12-15 — a match with no kick-off time closes once its day is over

- Live: the builder for 13 Dec still listed Anderlecht v Charleroi ("TBC") two days later. `hasStarted` was false for any match without `kickoffUtc`, so such a game stayed open in the builder, in match details and for the assistant's tools for ever.
- `shared/slip.mjs` `hasStarted(m, now, slateDate)`: with no kick-off time, started once the slate's day is over in the slates' zone (a selection's own `date` by default). The builder, match details, `findSelections` and the assistant's `get_match_options` pass the slate's date.
- Tests: `tests/shared/slip.test.mjs` and `tests/ui/builder.test.jsx` (both fail on the old code).

## 2026-12-15 — SportsMole's women's games are one match with the other sources', and numeric entities decode

- Tomorrow's provisional slate (16 Dec) held Inter Milan v Arsenal (SportsMole, "Women&#039;s Champions League") and Inter Milan Women v Arsenal Women (Sportskeeda) as two matches, and seven provisional tickets used both: the same game twice. SportsMole's URL names women's sides as the clubs ("man-city-vs-austria-wien-w"), and `decode` knew `&#39;` but not `&#039;`.
- `scripts/lib/providers.mjs`: `sportsMoleTeams` names both sides "… Women" when the competition or the club path says it is a women's game (a trailing "W" becomes "Women"), so the key matches the other sources'; `decode` reads any numeric entity (decimal or hex) and decodes `&amp;` last.
- Test: `tests/scripts/sportsmole.test.mjs` (fails on the old scraper). Stored past slates are not rewritten.

## 2026-12-15 — the printed tracker report says which filter each table shows

- The Tracker's "Print report" hides the filter buttons; the accumulator history opens on "Won", so the printed report listed 20 winners under "Every daily BetPredict accumulator in the 31-day window" with nothing saying it was filtered (live: 20 of 320 tickets).
- `src/pages/Tracker.jsx` `Filter`: a print-only line under each filter, "Filter: Won (20 of 320)", for the history and My bets.
- Test: `tests/ui/tracker.test.jsx` (fails on the old page).

## 2026-12-15 — the Overview's Pending note matches Results when nothing is tipped

- Same slate as the Results fix: the Overview's Pending tile read "0 · Tipped, no final score yet · 4 more have no tip" for Thu 17 Dec, and "1 more have no tip" for a single untipped match (a test had that grammar pinned).
- `src/pages/Overview.jsx`: "Nothing tipped · 4 matches have no tip" when no match is tipped, and "1 more has no tip".
- Test: `tests/ui/dashboard.test.jsx` (fails on the old page).

## 2026-12-15 — Results for a day with nothing tipped says so

- Live, Thu 17 Dec (four games, none tipped): the Pending note read "No final score yet; 4 more have no tip to grade" beside a 0, and the empty state "0 tipped matches are still pending; 4 have no tip to grade". One untipped match also read "1 more have".
- `src/pages/Results.jsx`: `pendingNote` says "Nothing tipped; 4 matches have no tip to grade" (and "1 more has"); the empty state "No match on this day has a tip to grade (4 have none)".
- Tests: `tests/ui/local-kickoff.test.jsx` and `tests/ui/app.test.jsx` (both fail on the old page).

## 2026-12-15 — Sports and Insights describe the day they show

- Live, Thu 17 Dec (four games, no predictions): Sports said "Today's slate per sport" with a "Settled today" column, and Insights (and the Overview's "Where experts weigh in") "Only the model has picks for this slate", though no model pick exists.
- `src/pages/Sports.jsx` names the slate's day when it is not today ("The Thu 17 Dec slate per sport"), with a "Settled on this slate" column. `Insights.jsx` and `Overview.jsx` say "No expert source has given a match-result verdict on this slate yet" unless the model does have picks.
- Test: `tests/ui/other-day-wording.test.jsx` (fails on the old pages).

## 2026-12-15 — a day without tickets is described in the right tense

- Live, Thu 17 Dec (4 games, no predictions yet): Accumulators said "Only 0 matches had a selection that qualifies … on this date", and the Overview "There were not enough qualifying selections, or this slate predates accumulators", as if the day were over.
- `src/lib/ticketText.js`: `shortfallText` ("No match has a selection that qualifies … yet"; "Only 1 match has …"; past days keep "had") and `noTicketText` (a day ahead: "No accumulator for this date yet · Its tickets are built from the predictions in by midnight before it; none qualify yet."), used by `Accumulators.jsx` and the Overview's accumulator panel.
- Tests: `tests/ui/ticket-text.test.js`, and `tests/ui/accumulators.test.jsx` (fails on the old page).

## 2026-12-15 — restoring a backup says what the 200 limit left out

- Signed out, a restore said "Restored 200 saved accumulators." while it had not read a big file's entries past the first 200, and the merge with what the browser held trimmed the list back to 200 by removing the oldest (drafts first, then settled bets, open bets last). Neither showed.
- `parseBackup` returns `beyond` (entries past the first 200); the Tracker's Restore message adds "the file's N entries after the first 200 were not read" and "this browser keeps 200, so the N oldest were removed (unplaced ones first, open bets last)". Signed in, the account's own limit applies and nothing is trimmed here.
- Test: `tests/ui/backup.test.jsx` (fails on the old code).

## 2026-12-15 — from a past day, the builder offers today's slate first

- Checking #230 live just after midnight: the 14th's builder said "Wed 16 Dec has 64 matches · Open Wed 16 Dec" and skipped the 15th, today, whose slate is in the dated list rather than among the days ahead.
- `src/pages/Builder.jsx`: the next slate is the earliest later one with matches among today's (from `retainedDates`) and the days ahead.
- Test: `tests/ui/builder.test.jsx` (fails on the previous code).
## 2026-12-15 — the browser tests read one clock, so a run across midnight no longer fails

- A local run that crossed 00:00 Johannesburg (2026-12-15) failed E2E-09, E2E-10, E2E-12 and the Tokyo builder test: the test server and the workers had taken "today" as the 14th when they started, while the browser's clock moved to the 15th. All four passed when re-run. CI runs at that hour could fail the same way.
- `playwright.config.mjs` sets `E2E_NOW` once; the server, the workers and every page read it (`e2e/now.mjs`). The specs' `test` comes from `e2e/test.mjs`, which pins each page's Date to that instant (timers still run); the tests that set "two days ahead", and the time-zone contexts, start from it too.
- Proof: the whole suite with `E2E_NOW=2026-12-14T21:59:00Z` (23:59 Johannesburg) run after midnight passes 68/68.

## 2026-12-15 — the builder says when the whole slate has kicked off, and offers the next day

- Live at 23:50 (Johannesburg): the builder's list read "132 matches have kicked off and are not listed. No selections match: try another sport, market or a lower minimum chance", though no filter could bring a match back.
- `src/pages/Builder.jsx`: when no match on the slate is still open, the list says "No open matches on this slate · Every match on the Mon 14 Dec slate has kicked off or finished", and, when the next day has a slate, names its match count with an "Open Tue 15 Dec" button (the page's `setDate` and `upcoming`).
- Test: `tests/ui/builder.test.jsx` (fails on the old code).
## 2026-12-14 — hit-rate rows write large counts with separators

- Live, Performance → Individual predictions: the summary said "n = 1,650 graded" and the Football row under it "n = 1650 · 717–933". The bar rows, the daily record and rolling tables, the reliability table and the accumulator size table printed raw numbers.
- `src/components/charts.jsx` and `src/pages/Accumulators.jsx` use `fmtInt` for those counts (and the bar rows' tooltips and the daily bars' labels).
- Test: `tests/ui/components.test.jsx` (fails on the old code).

## 2026-12-14 — a source's run with nothing new no longer says "No items" beside its kept picks

- Live at 23:06: Overview and Data sources showed SoccerVital as "No items · All 21 of the day's listed matches have kicked off" next to 73 items on the slate. The status was the last run's (it skips started games); the 73 are picks earlier runs delivered.
- `src/components/ProviderStatus.jsx`: when the run is `empty` but the slate holds the provider's items, the row's status is `kept`, shown as "Nothing new; earlier items kept" (green, like Retrieved). With nothing on the slate it stays "No items".
- Test: `tests/ui/dashboard.test.jsx` (fails on the old code).
## 2026-12-14 — "no predictions for this date" names the days ahead too

- Opening a date BetPredict no longer keeps (live: `/accumulators?date=2020-01-01`) said "It has Thu 10 Dec to Mon 14 Dec", while Tue 15 and Wed 16 Dec were open in the date bar. The range came from `/api/dates`, which lists only today and past days; the next days' slates are saved separately.
- `src/components/MissingSlate.jsx` `missingSlateText(…, upcoming)` counts the next days too, and `App.jsx` passes `data.upcoming`.
- Test: `tests/ui/lib.test.js` (fails on the old code).

## 2026-12-14 (late): CI browser install waits for a cut-off attempt's apt-get

- On PR #225 the first `npx playwright install --with-deps` attempt hit the 300 s cap from #220. `timeout` stopped npx, but its sudo apt-get kept running and held `/var/lib/dpkg/lock-frontend`, so attempts 2 and 3 failed at once with "Could not get lock".
- `scripts/ci/install-chromium.sh`: each attempt gets 480 s (`--kill-after=10`), and before a retry the script waits up to 300 s until no apt-get or dpkg is running. The e2e job limit goes from 25 to 35 minutes so three attempts fit.
- Test: `tests/scripts/install-chromium.test.mjs` "waits for a cut-off attempt's package install to finish before retrying" (fails on the old script).
## 2026-12-14 — match details no longer offer a game in play for the accumulator

The builder's picker and the assistant refuse a game that has kicked off (PR #205), but a match's details on the Predictions page still showed "Add to accumulator" on each prediction until the game was settled, so a game under way, or finished hours ago and not yet graded, could be put on a slip. The details now offer the slip only for games that have not kicked off when they are opened. Test: tests/ui/builder.test.jsx (fails on the old code).

## 2026-12-14 — the assistant's team filters know teams the way its match lookup does

After PR #223 taught `resolveMatch` "Home v Away" and full names, the `team` filters still matched one team's listed name only: get_match_options, and find_selections and build_accumulator (both through `findSelections`), found nothing for "Tottenham" on a slate listing "Spurs". The matcher moved to shared/slip.mjs (`matchFitsName`, `teamFits`) and every one of these uses it. Tests: tests/server/assistant-tools.test.mjs (fails on the old code), tests/shared/slip.test.mjs.

## 2026-12-14 — the assistant's tools find a match by "Home v Away" and by full names

Tried locally on the live 14 Dec slate (no model call, so no use of the shared AI allowance): the tools that take a `match` (predictions, statistics, options, adding a selection) matched one team's listed name only, so "Espanyol v Celta Vigo" (the fixture as the tools themselves show it), "Hull v Tottenham", and "Tottenham" for the slate's "Spurs" were all "No match". `resolveMatch` (server/slip-tools.mjs) now takes "Home v Away" in either order (v, vs, versus, x, @, at, -), and knows a team by a short form or its full name (`teamKey`), accents ignored; a pair that is not a fixture still finds nothing, and an ambiguous name still asks which match. Tests: tests/server/assistant-tools.test.mjs (fail on the old code).

## 2026-12-14 — the command palette finds a team by its full name

After the Predictions search learnt full names (PR #221), the command palette's team search (Ctrl/⌘ K) still matched only the name as listed, so "manchester" did not find Man City and "tottenham hotspur" did not find Tottenham. It now also matches from the start of a word in the full name (`teamKey`); "manchester united" still finds nothing for Man City. Test: tests/ui/palette.test.jsx (fails on the old code).

## 2026-12-14 — match search finds "Hull v Leeds", "besiktas" and "manchester city"

The Predictions search and the builder's picker matched the typed text as one exact piece of "Home Away", so "arsenal v chelsea", "chelsea arsenal", "besiktas" for "Beşiktaş" or "manchester city" for "Man City" found nothing. The new `matchesQuery` (src/lib/matches.js), used by both, needs every typed word in the teams' names, accents and case ignored, or in their full names (`teamKey`, which knows "Man City", "Spurs" and the other short forms); "v", "vs", "-", "x", "@" and "at" between teams are ignored. Tests: tests/ui/lib.test.js (fail on the old code). Also checked: every job in all three workflows has a time limit. CI then failed on an older e2e test that set a game to 19:45 UTC on the test day and ran after it: the picker (rightly) hid the started game. Its clock is now fixed at midday on the test day (e2e/features.spec.mjs; failed at 19:47 UTC before the fix).

## 2026-12-14 — a hung CI step no longer holds a PR for six hours

Found while shipping PR #219: its e2e job sat for over ten minutes in the Chromium download, and no CI job had a time limit, so GitHub's default of six hours applied and the auto-merge waited (the run was cancelled and re-run by hand). Each job in ci.yml now has `timeout-minutes` (verify 20, e2e 25, image 20, secrets 10; the jobs take about 3 minutes), and scripts/ci/install-chromium.sh cuts each install attempt off after 5 minutes and retries it. Tests: tests/scripts/install-chromium.test.mjs (a hanging attempt is retried; every job has a limit; both fail on the old files).

## 2026-12-14 — a total over several currencies no longer shows one currency's symbol

The bet tracker adds stakes and returns as entered; with bets in R and £ it said so in a note, but still labelled the sums with the first bet's symbol (R100 and £100 staked read "R200.00"). With more than one currency, the staked, profit / loss and returned totals now carry no symbol, and the note says why; each bet still shows its own currency. Test: tests/ui/tracker.test.jsx (fails on the old code). Also checked live: every page has its own title, robots.txt keeps crawlers off /api/, the security headers are set, and the sign-in form validates its fields.

## 2026-12-14 — "Expert and model agree: 0 of 6" no longer shown when there is no model

Found live: every ticket (Accumulators page and the Overview's featured ticket) said "Expert and model agree: 0 of 6", which reads as six disagreements; but no fitted model is published until one is validated, so no match on the slate has model output at all. With no match carrying `modelVersion` on the ticket's days (new `hasModelOn`, shared/accumulators.mjs), the figure reads "No model yet". Tests: tests/ui/accumulators.test.jsx, tests/ui/dashboard.test.jsx (fail on the old code).

## 2026-12-14 — the "settled since your last visit" notice works when signed in

The notice compares tracked bets with the statuses last seen in this browser, and rewrote that record from the current list only. Signed in, the list is empty until the account's bets load, so the first pass wiped every "pending" mark and no bet ever read as newly settled: signed-in users never got the notice (signing out did the same to the account's marks). `diffSettled` now keeps the marks of bets not in the list, holding the 500 most recently seen. Tests: tests/ui/settled-banner.test.jsx, including a signed-in account whose list loads after the page (all fail on the old code).

## 2026-12-14 — a full account no longer deletes a bet on the server to make room

Signed in, the browser trimmed the account's list to 200 like its own list; the sync step then saw an entry gone and deleted it on the server. So with 200 saved, each new save or track silently deleted one of the account's bets, and the server's own refusal ("You can keep at most 200 saved accumulators. Delete some first.") never fired. An account's list is no longer trimmed in the browser: the server refuses the new one, the browser drops it, and the sync notice shows the message. Test: tests/ui/sync.test.jsx (on the old code a server delete was called).

## 2026-12-14 — a full browser list no longer deletes the oldest tracked bet

Without an account, the saved list was capped at 50 and every save, track, copy or restore cut it with `.slice(0, 50)`, which silently removed the oldest entries whatever they were. Someone tracking the six daily tickets filled it in about eight days, and from then on each new bet deleted a tracked bet (stake, cash-out and graded legs included). The browser cap is now 200 (an account's cap; a 6-leg bet is about 1.5 KB), and the new `capSaved` (src/hooks/useSlip.js) removes the oldest drafts first, then the oldest settled bets, and a bet still running only when nothing else is left. Tests: tests/ui/saved-cap.test.jsx (fail on the old code). Also checked: the first load is 8 requests, all CDN hits; the API answers bad dates and periods with 400.

## 2026-12-14 — mixed tickets no longer read as a failed AI summary

Found live: every mixed ticket (legs over three days, I-21) said "No AI summary was generated for this accumulator.", though no mixed ticket is ever summarised (only each day's own tickets are; whether to change that is open owner decision 2). A ticket with dated legs now says "Mixed tickets are not summarised by the AI; each day's own tickets are." Test: IMP-21-5 in tests/ui/accumulators.test.jsx (fails on the old code).

## 2026-12-14 — provisional tickets no longer read as a failed AI summary

Found live: each of tomorrow's provisional tickets said "No AI summary was generated for this accumulator.", which reads as a failure, though summaries are written on purpose only for the final tickets at midnight. A provisional slate's card now says "Not written yet: AI summaries come with the final tickets, posted at midnight (Johannesburg time)." Test: tests/ui/accumulators.test.jsx (fails on the old code). Also checked: WCAG 1.4.12 text spacing on every page at 1280 and 375 px clips no visible text.

## 2026-12-14 — Shift+Tab never leaves focus behind the sticky top bar

Found live (desktop and 375 px): moving back up a long page with Shift+Tab (Predictions, Builder, Tracker, Accumulators) scrolled the focused control to the very top of the window, behind the sticky top bar (68 px; 61 px on phones), so it could not be seen (WCAG 2.2 SC 2.4.11). The page now has `scroll-padding-top` a little over the bar's height. New shared check e2e/focus-obscured.mjs (a control is hidden when its centre and all four corners are covered); tests in e2e/a11y.spec.mjs and e2e/mobile.spec.mjs fail on the old styles.

## 2026-12-14 — Tab never lands behind the assistant sheet on a phone

Found live at 375 px: with the assistant open (a sheet over the bottom 58 % of the screen), 63 of 80 Tab stops on the Predictions page were controls hidden behind the sheet, so a keyboard user could not see where focus was (WCAG 2.2 SC 2.4.11, Focus Not Obscured). Under 1000 px, while the sheet is open, the page now has `scroll-padding-bottom` the sheet's height (90 % when expanded), so a focused control scrolls into the part above it, and the workspace is padded so the footer can scroll clear of it too. Test: e2e/mobile.spec.mjs (13 hidden stops on the old styles; none now).

## 2026-12-14 — a stake typed as "10,50" is no longer 1050

Found live: in the accumulator builder, typing a stake of "10,50" saved 1050 and a price of "1,85" saved 185, because the browser drops a comma from a `type="number"` box (a comma is the decimal mark in South Africa). The builder's stake and price boxes are now text boxes with a decimal keyboard, read by the new `parseDecimal` (shared/slip.mjs): a point or a comma is the decimal mark, and "1,000" is refused rather than guessed (it was read as 1 by the tracker's stake and cash-out forms, which now use the same parser). A half-typed "10," stays in the box. Tests: tests/shared/slip.test.mjs, tests/ui/builder.test.jsx, tests/ui/tracker.test.jsx (the UI tests fail on the old code).

## 2026-12-14 — manual ticket rebuilds skip games already started

`npm run rebuild-accas` (used after an exclusion is added) rebuilt today's tickets without the kick-off cutoff the hourly fetch applies (I-19), so a mid-day rebuild could put a game already being played, or finished, into a ticket. `rebuild()` now passes `now` to `buildAccumulators` when the slate is today's or later (Johannesburg); a past slate is still rebuilt as it stood. Test: tests/scripts/rebuild-accas.test.mjs (fails on the old code).

## Opening the assistant re-checks the allowance (2026-12-14)
- **Found (code read, after PR #207):** the app read the assistant's status once, when the page loaded; a tab opened before the allowance ran out still invited a question the server then refused.
- **Fix:** `App` asks for the status again each time the panel opens and takes its `quotaUntil`; the timer that clears it is capped at the browser's longest delay (a later time fired at once).
- **Tests:** `tests/ui/a11y.test.jsx` (loaded with the allowance, used up before opening: the box is disabled on opening); fails on the old code.
- **Verify:** 1978 passed (12 skipped), coverage 97.70 % statements; e2e 65/65.

## The used-up AI allowance is said before a question (2026-12-14)
- **Found (production):** the free model's daily allowance ran out; `GET /api/assistant` still said `configured: true` with nothing more, so the panel invited a question and only the answer to it said the allowance was used up, and every later question was still sent to the model.
- **Fix:** `server/app.mjs`: an `assistant_quota` answer (JSON or streamed) is recorded until midnight UTC (`cacheSet`); the status then carries `quotaUntil`, and a question is answered `assistant_quota` at once without calling the model. `App` passes `quotaUntil` to the panel and clears it at that time; `AssistantPanel` shows the allowance message up front and disables the question box ("Available again after midnight UTC").
- **Also checked, no change:** 13 Dec's 36 unsettled tipped matches: Hibernian v Rangers was a Scottish League Cup knockout (skipped on purpose: the score may include extra time); 25 Serie D games have no score on Statarea's page at all (a gap at the source); after the 3-day window such matches show "No result source" (10 Dec: 7).
- **Tests:** `tests/server/assistant.test.mjs` (status, no second model call, streamed too), `tests/ui/assistant.test.jsx` (notice, input disabled); fail on the old code.
- **Verify:** 1977 passed (12 skipped), coverage 97.69 % statements; e2e 65/65.

## An empty model reply keeps the accumulator's changes (2026-12-14)
- **Found (production logs and a local run, before PR #204):** the assistant added two legs, then the model's last reply was empty; the user got `assistant_unavailable` (502) and the added legs were lost. `reply` meant to answer "I have updated your accumulator." in that case, but an empty reply is raised as an error first, so that line never ran.
- **Fix:** `server/assistant.mjs`: an empty reply after the tools changed the accumulator returns the changed slip and a reply listing what it now holds ("It now holds 1 selection: 1. … "), logged as `assistant_empty_after_changes`; with no change it is still `assistant_unavailable`.
- **Also:** the live assistant's free daily allowance ran out after this session's test questions (`assistant_quota` until midnight UTC); assistant changes are now checked by running the tools on live data locally.
- **Tests:** `tests/server/slip-tools.test.mjs` (a leg added, then an empty reply: the slip and a listing come back); fails on the old code.
- **Verify:** 1974 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## A match that has kicked off is not offered (2026-12-14)
- **Found (production data, 14:39 UTC):** 55 of today's matches had kicked off with no result yet; 20 of the 131 selections the assistant's `find_selections` returned were on them (Van v Alashkert, under way since 10:30), and the Builder's "Add selections" list showed them too. Only settled matches were left out.
- **Fix:** `hasStarted` (`shared/slip.mjs`); `findSelections` (and so `autoBuild`) leaves out matches whose stated kick-off has passed when given `now`. The assistant's tools pass the current time: `add_selection` / `replace_selection` refuse a started match and `get_match_options` marks it `started` with no picks. The Builder's list hides them, checked each minute, with a line saying how many are hidden. A match with no stated time is not treated as started.
- **Tests:** `tests/server/assistant-tools.test.mjs`, `tests/ui/builder.test.jsx` (one started, one later: only the later one offered; the note); fail on the old code. The Builder kick-off display test now pins its clock before its fixture's kick-off.
- **Verify:** 1973 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## The assistant can build an accumulator again (2026-12-14)
- **Found (production, after PR #203; reproduced locally with the same model):** "Build me a 3-leg accumulator from tomorrow's matches." still ended in a 502: `build_accumulator` failed with "Only 0 matches have a selection that fits (an estimated chance)", and the model added legs one by one until it ran out of rounds and replied empty. The same error came for today with any options: `autoBuild` takes only legs with an estimated chance and a price, and none has one while the model is off and no bookmaker prices are collected. Every automatic build has been failing.
- **Fix:** `autoBuild` (`shared/slip.mjs`): when too few legs have a chance and no risk band, odds window or per-leg floor was asked for, it takes the picks the most expert sources back (a team's spellings merged; one per match; markets mixed as before; correct score never) and marks the result `unestimated`. `build_accumulator` then tells the model the combined chance and odds are unknown and not to state any. A band or odds window still needs real numbers and is still refused.
- **Checked on live data (locally):** today: Juventus to win and Benfica to win (4 sources each), Atalanta v Genoa Over 2.5 (3); tomorrow: Bologna v Palermo BTTS, Man City to win, Zaragoza v Barcelona BTTS (2 each); "balanced" refused.
- **Tests:** `tests/shared/slip.test.mjs` (fallback order, merged spellings, mixing, refusals), `tests/server/assistant-tools.test.mjs` (the note); fail on the old code.
- **Verify:** 1971 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## The assistant builds from tomorrow's slate (2026-12-14)
- **Found (production, after PR #202):** "Build me a 3-leg accumulator from tomorrow's matches." failed twice with `assistant_unavailable` (502): the logs show 11 and 5 tool calls, then an empty model reply. `find_selections`, `get_match_options` and `build_accumulator` had no date and worked on today's slate only; `add_selection`, `replace_selection` and `calculate_accumulator` looked ids up on today's slate.
- **Fix:** `server/slip-tools.mjs`: those three tools take `date` (today, a retained day, or tomorrow and the day after); a day with no slate is an error, never today's matches; a selection id is found on the day it names. The system prompt says so.
- **Tests:** `tests/server/assistant-tools.test.mjs` (build, search and options for tomorrow; a tomorrow id added and priced; an unknown day refused, slip unchanged); fail on the old code.
- **Verify:** 1969 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## The assistant's tools reach the next days and sort by expert coverage (2026-12-14)
- **Found (production, two questions to `POST /api/assistant`):** "Which matches tomorrow have the most expert sources?" got "the data does not include tomorrow", though the app shows tomorrow's slate; "how many football matches have more than one expert source?" was counted over the 40 matches in its context only ("16 of the 40 shown"). The tools could not help: `get_fixtures` saw only the dated index (tomorrow's slate is saved ahead, outside it) and listed no expert counts, and an id it returned for another day was rejected by `get_match_predictions` / `get_match_statistics` ("not on the slate").
- **Fix:** the assistant route (`server/app.mjs`) also loads the next two days' slates; `server/slip-tools.mjs`: `get_fixtures` reaches them, gives each fixture `expert_sources` and `agreement`, and takes `sort: "experts"`; a match id names its day, and the match tools find it on that day's slate (today, a retained day or a day ahead). The system prompt says to use `get_fixtures` with `sort: "experts"` for whole-day questions, since DATA is a selection.
- **Changed on purpose:** an id for a retained past day used to be refused by the match tools; it now resolves (`tests/server/assistant-tools.test.mjs` updated).
- **Tests:** `tests/server/assistant-tools.test.mjs` (tomorrow via `ahead`, sort by experts, ids from tomorrow and yesterday; the API passes tomorrow's slate to the tools); both fail on the old code.
- **Verify:** 1966 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## The assistant sees the best-covered matches (2026-12-14)
- **Found (production, one question to `POST /api/assistant`):** asked "Which match today has the strongest expert agreement?", the assistant named Gaziantep v Besiktas and Atalanta v Genoa (3 of 3) and said every other match had less. Juventus v Monza and Benfica v Braga were unanimous 4 of 4. With no match named in the question, its context was the 40 earliest expert-covered matches by kick-off, and those evening games were not among them.
- **Fix:** `buildContext` (`server/assistant.mjs`) takes the 40 matches with the most expert sources first (ties by kick-off) and lists them by kick-off.
- **Also checked, no change:** the public data routes are cached by the Vercel CDN (`CDN-Cache-Control: max-age=60, stale-while-revalidate=300`, `HIT`), so the 15-minute reload of open tabs mostly hits the cache.
- **Tests:** `tests/server/assistant.test.mjs` (45 early one-source matches and a 4-source evening match: the evening match is shown, listed last); fails on the old code.
- **Verify:** 1964 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## An open tab keeps its data current (2026-12-14)
- **Found (code read and production, after PR #198):** apart from midnight, the app loaded its data once; a tab left open through the afternoon showed the morning's results and statuses while the server fetched and settled every hour, and "Updated … ago" stayed at its first value.
- **Fix:** `useAutoRefresh` (`src/hooks/useAutoRefresh.js`), used by `App`, reloads every 15 minutes while the tab is in view and at once on return to a tab hidden for longer; the page stays shown while it reloads.
- **Tests:** `tests/ui/auto-refresh.test.jsx` (interval, hidden tab, return, quick switch), `tests/ui/app.test.jsx` (the app reloads after 15 minutes and stays shown); the app test fails on the old code.
- **Verify:** 1963 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## The stale-slate notice looks again by itself (2026-12-14)
- **Found (production, after PR #198):** at midnight an open tab reloads once, but the new slate is published at about 00:06, so the "not published yet" notice then stayed until "Check again" was clicked.
- **Fix:** `StaleSlateNotice` (`src/components/StaleSlateNotice.jsx`) reloads every 3 minutes while it shows and the tab is in view, and stops once the slate is today's; its text says the page looks for the new slate every few minutes.
- **Tests:** `tests/ui/stale-notice.test.jsx` (reloads at each interval, stops when current); fails on the old code.
- **Verify:** 1960 passed (12 skipped), coverage 97.72 % statements; e2e 65/65.

## An open tab moves on at midnight (2026-12-14)
- **Found (production, browser with a set clock):** a tab opened at 23:55 Johannesburg time and left open past midnight showed nothing new: the old day stayed "Today" with no stale-slate notice, because the app read today's date only while rendering and never reloaded on its own. The notice's text also said "The data updates automatically", which the page does not.
- **Fix:** `useSlateToday` (`src/hooks/useSlateToday.js`) keeps the slate day as state, updated just after the next midnight in the slate zone and when the tab is shown again; `App` reloads its data when the day changes and uses that day everywhere it used `slateToday()`. Until the new slate is published (00:06), the existing notice says so; its text now says the slate is published shortly after midnight and to check again in a few minutes.
- **Also checked, no change:** axe (WCAG 2.1 AA) finds nothing on the mixed view while legs load, after tracking, or on the Bet tracker with leg rows open (desktop and 375 px); at 4x CPU slowdown on a phone the Predictions page's longest task is 0.44 s.
- **Tests:** `tests/ui/app.test.jsx` (23:59, two minutes pass: reload and notice), `tests/ui/slate-today.test.js` (time to midnight); the app test fails on the old code.
- **Verify:** 1959 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## A tracked bet shows its legs (2026-12-14)
- **Found (production, browser):** a tracked bet's row on the Bet tracker said only "0/6 won"; nothing on the page named its selections or which leg lost (the accumulator history below can be opened leg by leg). With mixed tickets now tracked whole, a bet's legs span three days.
- **Fix:** each tracked bet has a "Show legs of …" button (`src/pages/Tracker.jsx`) that opens a row listing every leg with its day, market, pick and grade (Won, Lost, Pending, Void, Half won…).
- **Tests:** `tests/ui/tracker.test.jsx` (open, read the three legs' grades and days, close); fails on the old code.
- **Verify:** 1957 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## The bets CSV names each leg's day and result (2026-12-14)
- **Found (code read, Bet tracker):** the "My bets" CSV listed selections as "Home v Away: market pick" with no day and no per-leg grade (only a "Legs won" count), while the accumulator-history CSV beside it gives each leg's result. A tracked mixed ticket's legs span three days, and the export could not say which leg lost.
- **Fix:** `betsCsv` (`src/pages/Tracker.jsx`) writes each selection as "2026-12-05 Home v Away: market pick (lost)".
- **Tests:** `tests/ui/csv.test.jsx`; fails on the old code.
- **Verify:** 1956 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## Copied selections name the day (2026-12-14)
- **Found (code read, Accumulators):** "Copy selections" gave the ticket's size, number and legs with no date at all; on a mixed ticket (legs over three days) the pasted text did not say which day each game is played, which is what a bookmaker search needs.
- **Fix:** `selectionsText(acca, slateDate)` (`src/pages/Accumulators.jsx`) puts the ticket's day in the first line, and on a mixed ticket starts each leg with its day ("Sat 5 Dec: Next0 v Other0: Match Result — Next0 to win"). Daily tickets' legs are unchanged.
- **Tests:** `tests/ui/accumulators.test.jsx` (daily header names the day; mixed legs name theirs); fails on the old code.
- **Verify:** 1956 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## A mixed ticket opens in the builder only whole (2026-12-14)
- **Found (production, browser, after PR #193):** "Open in builder" on a mixed ticket had the same gap as tracking: clicked before the next days' predictions arrived, it loaded only today's legs (4 of 6) under the label "BetPredict 6-selection · ticket 1".
- **Fix:** `AccumulatorCard` (`src/pages/Accumulators.jsx`) loads the same found legs, and "Open in builder" is disabled like "Track as placed" while any leg is not found; the note now says the ticket "cannot be opened or tracked whole".
- **Also checked, no change:** a tracked mixed ticket shows on the Bet tracker with all 6 legs, pending, no console errors; the slip is graded leg by leg on each leg's own day.
- **Tests:** `tests/ui/accumulators.test.jsx` (both buttons disabled before the next day loads; the builder gets every leg after); fails on the old code.
- **Verify:** 1956 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## A mixed ticket is tracked only once all its legs are found (2026-12-14)
- **Found (production, browser, after PR #192):** the next days' slates load after the Accumulators page; clicking "Track as placed" on a mixed ticket in the first seconds tracked 4 of its 6 legs (today's only), and the card then showed "Tracked" for that shorter bet.
- **Fix:** `AccumulatorCard` (`src/pages/Accumulators.jsx`) tracks the same legs it checks for "Tracked", and disables the button while any leg is not found on its day's predictions, with a note saying how many.
- **Tests:** `tests/ui/accumulators.test.jsx` (next day not loaded: button disabled with the note; loaded: tracked whole); fails on the old code.
- **Verify:** 1956 passed (12 skipped), coverage 97.74 % statements; e2e 65/65.

## Tracking a mixed ticket keeps all its legs (2026-12-14)
- **Found (code read, after a production check of the 13 Dec mixed tickets):** "Track as placed" on a mixed ticket built its legs from today's slate only, so every leg on the next days was dropped: a 3-leg ticket was saved to the Bet tracker as a 1- or 2-leg bet under the name "BetPredict 3-selection". The card's "already tracked" check used all the legs, so it never showed "Tracked" and the ticket could be tracked again. "Open in builder" already passed the other days' slates.
- **Fix:** `AccumulatorCard` (`src/pages/Accumulators.jsx`) passes the other days' slates to `accaToSlipLegs` when tracking too.
- **Tests:** `tests/ui/accumulators.test.jsx` (a mixed ticket with legs today and tomorrow is tracked whole, then shows "Tracked"); fails on the old code.
- **Verify:** 1956 passed (12 skipped), coverage 97.72 % statements; e2e 65/65.
- **Open, not changed:** 5 mixed tickets of 13 Dec batch 1 hold a "Vancouver Whitecaps v St. Louis City" leg (bettingexpert, 03:00) that is now on no slate (likely a stale preview the source dropped); mixed tickets are never rebuilt, so that leg stays pending. Voiding it is a grading decision for the owner.

## A filter in the address takes only a real choice (2026-12-14)
- **Found (production, browser):** `/predictions?sport=nonsense` and `?status=xyz` showed "No matches fit these filters" (every match hidden), while `?type=xyz` or `?agreement=yes` were silently ignored; the dropdowns showed a blank either way. The address was read as given.
- **Fix:** `filtersFromParams` (`src/lib/matches.js`) takes a sport from the app's sport catalog and status, type, top pick, agreement and odds only from their option lists; anything else stays at its default. Market, source and search are open values (the slate decides them) and are read as before.
- **Tests:** `tests/ui/lib.test.js` (unknown values fall back, real ones are kept); fails on the old code.
- **Verify:** 1955 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## A date the app does not hold says so, not that the service is down (2026-12-14)
- **Found (production, browser):** `/predictions?date=2026-11-01` (an old link: the app keeps 31 days), `?date=2025-01-01` and `?date=2026-13-45` all read "Data could not be loaded. Neither the live API nor the static snapshot responded (4 attempts). Check that the API server is running…". The API had answered at once (404 `not_found`, 400 `invalid_date`); the client then tried three static snapshots and reported an outage.
- **Also checked, no change:** the public API answers odd inputs with 400 / 404 and never 500; `/api/health` objectives all ok; the Performance page's per-source records add up to the overall 273–237 and its Pending 115 to the days'; no split copies left on today's or the next two slates after the 10:06 fetch; the merged Al Ahly row's tips all name its teams.
- **Fix:** `fetchJson` keeps the API's error code (`HttpError.code`); `loadWithFallback` stops at the API's JSON 404 / 400 (a non-JSON 404, a static host, still falls back) (`src/lib/api.js`). `MissingSlate` (`src/components/MissingSlate.jsx`, in `App.jsx`): "No predictions for Sunday, 1 November 2026 — BetPredict keeps each day's predictions for 31 days. It has Thu 10 Dec to Mon 14 Dec." (a future date: previews appear up to two days ahead; a bad date: "That address has no valid date"), with "Go to today".
- **Tests:** `tests/ui/lib.test.js` (one request, no snapshot, for 404 / 400; a static host's 404 still falls back; the messages), `e2e/features.spec.mjs` (an old date and a bad date; "Go to today"); fails on the old code.
- **Verify:** 1954 passed (12 skipped), coverage 97.73 % statements; e2e 65/65.

## A saved bet's leg on a merged match is graded with its own names (2026-12-14)
- **Found (following #188 into the Tracker's grading):** saved bets find a merged match by its earlier id (`matchById`, `formerIds`) but graded the leg with the merged row's team names: a pick worded for the old row ("Asyut Petrol to win" against "Asyut Petroleum") was graded void, and a merged row listing the teams the other way round would be read in its own order by Double Chance, Draw No Bet, handicap and correct-score legs. Today's merged "Al Ahly Cairo v Asyut Petroleum" (old id "alahly-vs-asyutpetrol") is such a row.
- **Fix:** `asLegSaw()` (`shared/slip.mjs`), used by `gradeSlip` (browser Tracker and the accounts API): a match found under another id is graded with the leg's own team names and the score turned to the leg's order (`sameFixture`, or the one-game-a-day rule for football); a match found by its own id, or not the leg's game, is unchanged.
- **Tests:** `tests/shared/leg-merged-match.test.mjs` (old-row pick lost / won; Double Chance and correct score on a row listed the other way; unchanged cases). All three fail on the old code.
- **Verify:** 1952 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## A ticket leg follows its match into the row it was merged into (2026-12-14)
- **Found (production, the 10:06 UTC fetch, the first on #184):** the fetch merged "Al Ahly v Asyut Petrol" into "Al Ahly Cairo v Asyut Petroleum" (4 tips, old id in `formerIds`), as intended. Four of today's mixed tickets have a leg on the old id: `legMatch` looked by id and then by exact team names, never at `formerIds`, and "Petrol" is not "Petroleum", so the leg would never be graded. Mixed settlement also jumped to searching every slate as soon as the id was missing from its own day, where the same game listed on two days is ambiguous.
- **Fix:** `legMatch` (`shared/accumulators.mjs`) finds the row that lists the leg's id in `formerIds`, then by teams with the one-game-a-day rule for football; `gradeLeg` grades a leg whose pick no tip carries from the score with the leg's own team names (turning the score round only for a merged row listed the other way; otherwise a reversed row stays another game); `stampMixedResults` (`shared/mixed.mjs`) tries the leg's own day first. Checked against the live slate: the four legs resolve to the merged row (the old code finds none).
- **Tests:** `tests/shared/leg-merged-match.test.mjs` (found by earlier id and by akin teams, not another game or sport; graded won / lost from the merged row's score and pending before it; stamped from its own day although the game is on another day too; reversed merged row vs reversed unrelated row).
- **Verify:** 1949 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## The Overview's figures count the day as the record does (2026-12-14)
- **Found (production Overview):** "Matches 121" and "Pending 50 · 70 more have no tip" while the day switch and `/api/dates` said 116 matches and 66 with no tip: like Results before #183, the Overview counted the copies of games the record counts on another day; its Settled tile would count them too. The note also read "1 sports" for a one-sport slate.
- **Fix:** `countedMatches()` moved to `src/lib/matches.js` (Results re-exports it); the Overview takes the dates index (`dates`) and leaves those copies out of every figure, saying "· N more counted on another day" under Matches; "1 sport".
- **Tests:** `tests/ui/dashboard.test.jsx` (Matches 6 of 8 with the note, Pending 5 and 1 untipped); fails on the old code.
- **Verify:** 1945 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## A tracked BetPredict ticket is filed "From BetPredict" (2026-12-14)
- **Found (production, browser: Accumulators 13 Dec → "Track as placed" → Bet tracker):** the tracked "BetPredict 6-selection · ticket 1" was counted under "Your own" in "Saved accumulator outcomes by category". The category reads the saved bet's `source`, which nothing in the app set: `track()` did not take one, browser storage dropped it, and the account import did not send it (the API already accepted `source: 'betpredict'` on create and keeps it unchangeable after). So "From BetPredict" could never appear.
- **Also checked, no change:** the tracker grades that ticket from the stored scores (5 of 6 legs won → lost), with no console error; the next hourly fetch is the first on #184's merge (re-checked next iteration).
- **Fix:** Accumulators' "Track as placed" calls `track(…, { source: 'betpredict' })` (`src/pages/Accumulators.jsx`, `src/hooks/useSlip.js`); browser storage keeps `source` only when it is `betpredict`; `remoteAccumulators.importItems` sends it (`src/lib/accumulators.js`). A slip opened in the builder and saved stays the user's own.
- **Tests:** `tests/ui/builder.test.jsx` (tracked ticket carries and stores the origin and is categorised "betpredict"; another tracked slip stays custom; storage read-back ignores other values), `tests/ui/sync.test.jsx` (import sends it). All three fail on the old code.
- **Verify:** 1944 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## A ticket never holds one game twice under two spellings (2026-12-14)
- **Found (production, every retained ticket checked with `sameFixtureOnDay`):** today's mixed batch has four tickets with both "Al Ahly Cairo v Asyut Petroleum" and "Al Ahly v Asyut Petrol" as legs; 10–13 Dec have 65 more such pairs ("Leicester v Sheffield Wed" / "Sheffield Wednesday" in eight tickets, "Red Bull Salzburg v Sparta Praha" / "Salzburg v Sparta Prague", "Gil Vicente v Sporting CP" / "Sporting Lisbon" before that alias existed). `sameGameOnTicket` compared names only. Tomorrow's and Wednesday's provisional tickets have none.
- **Fix:** `sameGameOnTicket` (`shared/accumulators.mjs`) also rules out a football leg that `sameFixtureOnDay` finds to be the same game on the same day (or a daily ticket's undated legs). Tickets already published are not rebuilt (mixed batches never are; daily ones only for the stated reasons).
- **Tests:** `tests/shared/accumulators.test.mjs` (the rule: Al Ahly / Leicester spellings, an undated leg, a return game on another day, another opponent; a build with two spellings of one game puts at most one on each ticket). Both fail on the old code.
- **Verify:** 1943 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## One football game a day per team: other spellings merged and counted once (2026-12-14)
- **Found (production, Sources page → a scan of every retained slate):** "League One" listed a game with no result source: Leicester v Sheffield Wednesday (10 Dec) was on the slate three times, "Sheff Weds" (Sports Mole, 4 tips, never graded), "Sheffield Wed" (Statarea, won) and "Sheffield Wednesday" (bettingexpert, won), so it was counted twice in the record and its Sports Mole tips stayed pending. The scan found about forty such groups on 10–14 Dec ("Slavia Praha" / "Slavia Prague" v Slovan Liberec, one copy lost and one pending; "LASK v Austria Wien" / "Lask Linz v Austria Vienna"; "Tochigi Uva" / "Tochigi City"; "Lyon v Union Sg" lost beside "Olympique Lyon v Union St Gilloise" won; …). Team names alone did not match ("wed" ≠ "wednesday"), and the copies' stated times often differed by bettingexpert's old hour.
- **Fix:** `akinTeam()` and `sameFixtureOnDay()` (`shared/identity.mjs`): on one day's football slate, one side the same team and the other akin (a distinctive word's first four letters shared, same squad, no different club words such as United / City, no different numbers) is one game — football has no double-headers (I-05). Used by the fetch's merge (`sameMatch`, both dates stated and equal) and by `fixtureIdentities` (each slate's football entries), so stored copies are counted once; no stored slate is rewritten. Effect on the record: 10 Dec 35–24–3 → 31–24–2, 12 Dec 99–114 → 97–113; others' won–lost unchanged, more copies left out of their no-tip counts.
- **Tests:** `tests/shared/same-fixture-on-day.test.mjs` (akin names, six live pairs either way round, other days / squads / clubs / numbers kept apart, the fetch merging a Sports Mole spelling into the bettingexpert fixture, the record counting one copy). All 11 fail on the old code.
- **Verify:** 1941 passed (12 skipped), coverage 97.75 % statements; e2e 64/64.

## A day's Results figures agree with its record (2026-12-14)
- **Found (production, `/api/dates` against the Results page's figures for each day):** a fixture listed on two slates is counted once in the record (the chart and `/api/dates`), but the day panel graded every copy: 11 Dec read 58–44 under a bar of 39–29, 10 Dec 48–32 against 35–24, 12 Dec 104–115 against 99–114; today's "no tip to grade" said 70 against the index's 66. The panel's note said the copies were counted on another day while its figures still included them.
- **Also checked, no change:** `/api/stats` overall (279–238, 5 void) equals the sum of the daily index; ticket and leg records are consistent; all 12 pages and three dated views load in America/Los_Angeles with no console error or failed request.
- **Fix:** `summariseSlates()` (`scripts/lib/stats.mjs`) names the copies left out of each day (`duplicateIds`, `sport|id`; README). The Results page (`countedMatches()`) leaves them out of the Won / Lost / Void / Pending / Hit rate figures, keeps them in the table marked "counted on another day", and says so in the panel note. Without `duplicateIds` (an older API) it counts every match as before.
- **Tests:** `tests/scripts/fixture-once.test.mjs` (IMP-01-3 names the copy), `tests/ui/results-source.test.jsx` (figures, note, marked row; older index), `tests/server/app.test.mjs` (the field in `/api/dates`).
- **Verify:** 1930 passed (12 skipped), coverage 97.73 % statements; e2e 64/64.

## The ticket schedule names whose midnight it means (2026-12-14)
- **Found (production, browser in Asia/Tokyo):** Accumulators read "60 tickets posted 14 Dec, 07:06. New tickets are posted every day at midnight." The build runs at midnight in the slates' zone (Johannesburg), 07:00 in Tokyo and 17:00 in New York, so outside South Africa the two sentences disagreed. Other "midnight" notes (assistant and AI-summary allowance) already gave the viewer's clock.
- **Also checked, no change:** kick-off times on Predictions and tickets in four zones; 375 px Builder and Accumulators in Tokyo (no overflow); 13 Dec's two unsettled Belgian Pro League games (Anderlecht v Charleroi, Club Brugge v Westerlo): Statarea, read with the app's own reader, lists no Belgian league that day, so they turn "no result source" after 48 h as designed; today's `duplicates: 4` are fixtures on both the 13th and 14th, counted once.
- **Fix:** `midnightText()` (`src/components/TicketsPosted.jsx`): "midnight" in Johannesburg; elsewhere "midnight Johannesburg time (07:00 your time)", for the posted, none-posted and provisional lines.
- **Tests:** `tests/ui/dashboard.test.jsx` (Tokyo, New York, Johannesburg, Harare, another slate zone, an invalid date; the three lines), updated wording in the IMP-11 tests.
- **Verify:** 1928 passed (12 skipped), coverage 97.72 % statements; e2e 64/64.

## Kick-offs in the viewer's clock on the Builder and tickets (2026-12-14)
- **Found (production, browsers in Johannesburg and Tokyo):** the Builder's "Add selections" list showed Juventus v Monza at "19:45" in every zone, the sources' UTC clock (`m.kickoff` of the raw slate), though it starts at 21:45 in Johannesburg and 04:45 on 15 Dec in Tokyo. Ticket legs (Accumulators, Builder slip) took their day from the date the slate was built for, so in Tokyo a leg read "04:45" (Accumulators) or "Mon 14 Dec · 04:45" (Builder) for a Tuesday start.
- **Fix:** `kickoffLabel()` and `legDate()` (`src/lib/matches.js`): the start in the viewer's zone, with its day where that differs from the slate's; used by the Builder picker, the Builder slip legs and the Accumulators leg table. The assistant's fixture cards also show the day (`kickoffDay`).
- **Tests:** `tests/ui/local-kickoff.test.jsx` (Johannesburg / Tokyo / Honolulu labels, leg dates, fixture cards), `tests/ui/builder.test.jsx` (picker and slip leg, ticket leg after the slate's midnight), `e2e/features.spec.mjs` (Tokyo: the picker reads "15 Dec 04:45"; with the old code "Arsenal v Chelsea 19:45").
- **Verify:** 1926 passed (12 skipped), coverage 97.71 % statements; e2e 64/64.

## "Today" is the slates' day in every time zone (2026-12-14)
- **Found (production, browser in Pacific/Honolulu at 21:30 on 13 Dec = 09:30 on the 14th in Johannesburg):** the day switch said "Today Sun 13 Dec" over 14 Dec's slate, offered the 14th again as "Tomorrow" and never the 16th. The app took "today" from the viewer's local date (`localISODate()`), the slates from Africa/Johannesburg. Every viewer west of Johannesburg saw this each evening, the Americas included.
- **Fix:** `slateToday()` (`src/lib/format.js`): today in the slates' zone (`slateZone()`), used for the day switch, `daysAhead`, which matches count as today's, the stale-slate notice, the date navigator's "Today" and the URL's default date. Kick-off times stay in the viewer's zone. The e2e server's TODAY / YESTERDAY are the slates' dates too.
- **Tests:** `tests/ui/lib.test.js` (`slateToday` either side of 22:00 UTC), `tests/ui/day-switch.test.jsx` (`daysAhead` by Johannesburg's date), `e2e/features.spec.mjs` (Honolulu and Pago Pago: "Today" and "Tomorrow" name the slates' days; with the old code it read "Today Sun 13 Dec").
- **Verify:** 1921 passed (12 skipped), coverage 97.71 % statements; e2e 63/63.

## Admin Refresh says the schedule runs the fetch (2026-12-14)
- **Found:** on the Vercel deployment the Admin page's Refresh panel showed a disabled "Refresh now" and "This server cannot run the fetch.", with no word that the hourly schedules run the fetch and settlement there, or where to see how recent they are.
- **Fix:** the panel says the fetch and settlement run on their hourly schedule, not from here, and that how recent they are is under Data quality (the pipeline objectives). Only the Vercel build has no refresher (`server/build.mjs`).
- **Also checked, no change:** every endpoint the README documents exists on production with the documented auth (27); login is limited to 10 per 15 minutes per address plus a per-account limit; the assistant panel has no axe violations open or after a reply (1280 px both themes, 375 px) and its log is a polite live region; today's tipped football matches all have a kick-off and all but one a competition.
- **Verify:** 1921 passed (12 skipped), coverage 97.71 % statements; e2e 61/61.

## CI retries a failed browser install (2026-12-14)
- **Found:** PR #177's e2e job failed before any test ran: `npx playwright install --with-deps chromium` stopped when the runner's apt mirror (packages.microsoft.com) answered 403. A re-run of the same job passed, so it blocked a merge for no code reason.
- **Fix:** `scripts/ci/install-chromium.sh` makes up to 3 attempts, 30 s apart, with a warning per retry; a persistent failure still fails the job. `ci.yml` (e2e) and `smoke-prod.yml` run it.
- **Tests:** `tests/scripts/install-chromium.test.mjs` runs the script with a fake `npx`: success first time, success after 2 failures, failure after 3 attempts, and both workflows use the script.
- **Verify:** 1921 passed (12 skipped), coverage 97.71 % statements; CI's e2e job runs the script on this PR.

## A match keeps the competition a source stated on an earlier run (2026-12-14)
- **Found (production):** of 13 Dec's 36 pending tips, 24 list Statarea as their result source. 23 are Serie D games, and Statarea's page shows no score for them yet, so pending is correct. Hibernian v Rangers had a score on the page (1:3) but was skipped: its competition is "SCOTLAND - LEAGUE CUP KNOCKOUT STAGE", which `EXTRA_TIME_POSSIBLE` excludes on purpose. Our slate had `league: null`, so the match was marked as Statarea-settled and would have been eligible as a ticket leg (#154) that never settles.
- **Cause:** `carryForward` kept an earlier run's kick-off, result source, forecasts and tips, but not the competition. Statarea lists only upcoming matches, so after kick-off the run that rebuilt the match from Sportskeeda alone dropped the league.
- **Fix:** `carryForward` keeps `league` when this run states none; one stated now wins.
- **Tests:** `tests/scripts/statarea-postponed.test.mjs`: the cup name survives a run without it, a new name wins, and `mayHaveResultSource` is then false (failed before the fix). No 13 Dec ticket held the match; stored past slates are not rewritten.
- **Verify:** 1917 passed (12 skipped), coverage 97.70 % statements; e2e 61/61.

## B-44: a missing asset's 404 is no longer cached for a year (2026-12-14)
- **Found (production):** `/assets/nope.js` answered 404 with `Cache-Control: public, max-age=31536000, immutable`, because `vercel.json` sets that header on `/assets/(.*)` by path. Vercel header rules match request properties only, not status or file existence.
- **Fix:** a last rewrite `/assets/:path*` → `/api?__path=missing-asset`. Rewrites apply only when no file exists, so real assets are untouched; the function answers 404 `text/plain` with `Cache-Control: no-store`, which takes priority over vercel.json (vercel.com/docs/caching/cache-control-headers). The container route's `/assets` 404 is `no-store` too.
- **Tests:** `tests/server/vercel-config.test.mjs` (the rewrite, last, and its path restored to `/api/missing-asset`), `tests/server/app.test.mjs` (GET and HEAD 404 no-store; Express `/assets` 404 no-store); both failed before the fix.
- **Verify:** 1916 passed (12 skipped), coverage 97.71 % statements; e2e 61/61.

## Unknown addresses are a real 404 (2026-12-14)
- **Found (production):** `/nope`, `/predictions/extra` and every other unknown path without a dot answered 200 with the app (a soft 404): the app said "Not found", but crawlers (robots.txt allows pages) and uptime monitors saw a working page.
- **Fix:** `shared/pages.mjs` `PAGE_PATHS` is the one page list. `vercel.json` rewrites only those paths to `/index.html`; anything else reaches `dist/404.html`, a copy of the built `index.html` made by a Vite build plugin, which Vercel serves with status 404 (vercel.com/docs/routing/custom-404-pages: never with a catch-all rewrite, never under `/api`). The Express fallback answers non-page paths with the same shell and 404. The app still shows its "Not found" page.
- **Tests:** `tests/server/vercel-config.test.mjs` (only page paths rewritten, no catch-all, the build makes 404.html), `tests/server/app.test.mjs` (Express: page 200, unknown 404 with the shell); both failed before the fix. `tests/ui/app.test.jsx`: `PAGE_PATHS` equals `ROUTES`. `e2e/features.spec.mjs`: `/no-such-page` is 404 and shows "Not found".
- **Verify:** 1914 passed (12 skipped), coverage 97.70 % statements; e2e 61/61.

## Overview hit-rate tile while the statistics load (2026-12-14)
- **Found (production, 375 px throttled):** CLS 0.05–0.10 on the Overview, one shift: the "Hit rate, 31 days" tile's note grew from one line to three when `/api/stats` arrived, moving everything below 18 px. While loading, the note said "No settled sample yet", which was untrue, and it said the same when the statistics failed.
- **Fix:** while the statistics load, the note is a hidden placeholder of a typical note's length plus a screen-reader "Loading the record"; when they fail, "Statistics could not be loaded"; "No settled sample yet" only when they loaded with nothing settled. `.is-placeholder` is now one shared rule (also the day switch's counts).
- **Tests:** `tests/ui/dashboard.test.jsx` (loading, failed; failed before the fix); `e2e/mobile.spec.mjs` holds `/api/stats` 1.5 s at 375 px: says loading, never "No settled sample yet", the figures keep their height, CLS < 0.1.
- **Verify:** 1912 passed (12 skipped), coverage 97.71 % statements; e2e 60/60.

## The day switch keeps its size while the next days' counts load (2026-12-14)
- **Found (production, after the slate preload, 375 px throttled):** CLS 0.155 on /predictions and 0.099 on /. With the slate in earlier, the page drew before the next days' counts (`/api/slate?date=…&tickets=count`); when they came, "Tomorrow Tue 15 Dec 37" wrapped to two lines, the day switch grew from 94 to 104 px and everything below moved down.
- **Fix:** `DaySwitch` always renders the count; while it loads it is a hidden placeholder ("000", `visibility: hidden`, `aria-hidden`), so the button wraps the same way before and after.
- **Tests:** `tests/ui/day-switch.test.jsx` (placeholder present and hidden, the name has no "000", then the real count); `e2e/mobile.spec.mjs` holds the counts 1.5 s and requires the switch's height unchanged and CLS < 0.1 (94 → 103.7 px without the fix).
- **Verify:** 1911 passed (12 skipped), coverage 97.70 % statements; e2e 59/59.

## Today's data starts loading with the page (2026-12-14)
- **Found (production, 375 px, 4× CPU, slow 4G):** `/api/slate`, which every page waits for, started at 1,475 ms, only after the 116 KB app script had downloaded and run; it ended at 2,444 ms.
- **Fix:** `public/preload-slate.js`, loaded `async` from `index.html`, adds `<link rel="preload" href="/api/slate" as="fetch" crossorigin="anonymous">` unless the URL has `?date=`, so the app's own fetch reuses it. A static `<link>` would also preload on dated links, where the app never uses it (an extra download and a console warning); an inline script would break the CSP.
- **Measured (local production build, same throttling):** `/api/slate` starts at 446 ms instead of after the script; one request, reused, no warning. A dated link makes no undated request.
- **Tests:** `e2e/features.spec.mjs`: undated, one `/api/slate` request and the preload link present; dated, none; no preload warning either way.
- **Verify:** 1909 passed (12 skipped), coverage 97.71 % statements; e2e 58/58.

## Pages no longer jump when their data arrives (CLS) (2026-12-14)
- **Found (production, 375 px, 4× CPU and slow 4G):** cumulative layout shift 0.17–0.20 on /, /predictions, /accumulators, /results and /analytics (good is ≤ 0.1). About 0.16 was one shift: the page-level loading skeleton (8 rows) was shorter than the screen, so the footer showed below it and was pushed off the screen when the page rendered.
- **Fix:** `.content > .skeleton { min-height: 100vh; align-content: start; }`: a page-level skeleton fills the screen and the footer starts below the fold. Skeletons inside panels are unchanged.
- **Tests:** `e2e/mobile.spec.mjs` holds `/api/slate` back 1.5 s and requires CLS < 0.1 on /results and /predictions (0.13 without the fix); the rule is pinned in `tests/ui/theme.test.jsx`.
- **Verify:** 1909 passed (12 skipped), coverage 97.70 % statements; e2e 57/57.

## Light theme: muted text on tinted backgrounds (2026-12-14)
- **Found (production, light theme, opened states):** on a selected builder option the odds text (`.muted`, `--ink-3` #66717f) was 4.34:1 on `--won-bg`. The same grey measures 4.30–4.35:1 on every light tint (won, lost, void).
- **Fix:** light `--ink-3` is #5f6a78: 5.5:1 on white and at least 4.77:1 on each tint.
- **Tests:** `tests/ui/theme.test.jsx` checks `--ink-2` and `--ink-3` on each status tint as well as the status colour (failed before: ink-3 on won-bg, lost-bg, void-bg). `e2e/a11y.spec.mjs` runs the opened-states scan in both themes (the e2e fixture's builder option has no odds text, so the unit check is the guard for this case).
- **Verify:** 1908 passed (12 skipped), coverage 97.70 % statements; e2e 56/56.

## Light theme contrast, and the e2e scan now really uses the light theme (2026-12-14)
- **Gap:** `e2e/a11y.spec.mjs` emulated `prefers-color-scheme: light`, but the theme is the app's own setting (`betpredict.theme` in localStorage), so both runs scanned the dark theme.
- **Found (production, light theme selected):** the Postponed badge on /insights was 4.34:1 (`--void` #66717f on `--void-bg`), and the Tracker filter counts, faded with opacity 0.75, were 3.99:1 on white.
- **Fix:** light `--void` #5f6a78 (4.8:1 on its badge, 5.5:1 on white); `.seg-count` uses `color: var(--ink-3)` instead of opacity, and `inherit` on the selected button.
- **Tests:** `tests/ui/theme.test.jsx` now checks each status colour on its own badge background (light failed before), and pins the count rule; the e2e spec sets the stored theme and asserts `data-theme`. With the old CSS the light-theme Tracker scan fails naming `color-contrast` on `.seg-count`.
- **Verify:** 1908 passed (12 skipped), coverage 97.71 % statements; e2e 55/55.

## Focus returns to the button that opened the sign-in dialog or the assistant (2026-12-14)
- **Found (production, keyboard):** Escape on the sign-in dialog and on the assistant left focus on `<body>` at 1280 and 375 px, so keyboard and screen-reader users were sent back to the top of the page (WCAG 2.4.3). The command palette and the phone menu were fine.
- **Cause:** the sign-in dialog's email field has `autoFocus`, which moves focus in before `useFocusTrap`'s effect records where focus was, so it "restored" the removed field. The assistant panel focused its input on open and never restored anything.
- **Fix:** `useFocusTrap` also keeps the element focused when the trap first rendered and uses it when focus is already inside. `AssistantPanel` remembers its opener and refocuses it on close, unless the user has already moved focus elsewhere.
- **Tests:** `tests/ui/focus-trap.test.jsx` (autoFocus field inside, Escape, opener focused), `tests/ui/a11y.test.jsx` (assistant in the real app: Escape returns to "Ask the assistant"); both failed before the fix. `e2e/a11y.spec.mjs`: Escape returns focus for sign-in, the assistant and the palette.
- **Verify:** 1906 passed (12 skipped), coverage 97.71 % statements; e2e 55/55.

## Accessibility checks in the e2e suite (2026-12-14)
- **Gap:** the six violations fixed in PRs #164 and #165 were found by one-off scans of production; nothing in `npm run e2e` or CI would catch them coming back.
- **Change:** `@axe-core/playwright` (dev only). `e2e/a11y.spec.mjs` runs axe (WCAG 2.0/2.1/2.2 A+AA, best practice) on all 12 pages in dark and light, the 18+ gate, and opened states (two matches open, command palette, sign-in dialog, builder with a pick); `e2e/mobile.spec.mjs` adds 375 px with the menu drawer open. Shared helper `e2e/axe.mjs` lists each violation as rule, impact and elements. TEST.md A11Y-AXE-1.
- **Proof it bites:** with the statistics label reverted to "Match statistics", the opened-states test fails naming `landmark-unique`.
- **Verify:** 1904 passed (12 skipped), coverage 97.70 % statements; e2e 54/54 (was 27).

## Accessibility scan of opened states: landmarks (2026-12-14)
- **Found:** axe-core over production with things opened (match details, command palette, sign-in dialog, phone menu, accumulator and result details, builder with picks), at 1280 px and 375 px touch:
  1. `landmark-unique`: every open match's statistics region was named "Match statistics", so a screen reader's landmark list showed identical entries.
  2. `landmark-no-duplicate-banner` / `landmark-banner-is-top-level`: the sign-in and account dialogs used `<header>`, which inside a `role="dialog"` div counts as a second page banner.
- **Fix:** the region is "Match statistics: Home v Away"; the dialog heads are `<div className="auth-head">` (same styling, class-based).
- **Tests:** `tests/ui/match-stats.test.jsx` (two open matches have distinct region names; existing queries use the new name), `tests/ui/account.test.jsx` (no banner inside the sign-in dialog); all failed before the fix.
- **Verify:** 1904 passed (12 skipped), coverage 97.70 % statements; e2e 27/27.

## Accessibility scan of every live page (2026-12-14)
- **Found:** axe-core 4.14 (WCAG 2.0/2.1/2.2 A+AA and best practice) over all 11 public pages, dark and light, on production. Two serious violations, nothing else:
  1. `aria-prohibited-attr` on 45 rows of /predictions: the match row's source list was a `<span aria-label="N sources">` with no role, so screen readers ignored the label; matches still waiting for predictions said "0 sources".
  2. `color-contrast` on /tracker: the count on the selected filter was faded to 0.75 opacity, 3.49:1 on the green button (needs 4.5:1).
- **Fix:** the source list is `role="group"` labelled "1 source" / "N sources" and is left out when there are none; `.is-on > .seg-count { opacity: 1; }`.
- **Tests:** `tests/ui/match-stats.test.jsx` (group name, singular, absent when empty) and a pinned CSS rule in `tests/ui/theme.test.jsx`; all four failed before the fix.
- **Verify:** 1903 passed (12 skipped), coverage 97.70 % statements; e2e 27/27.

## CSP: styles and fonts only from the app (2026-12-14)
- **Defect:** the live Content-Security-Policy still carried helmet's defaults `font-src 'self' https: data:` and `style-src 'self' https: 'unsafe-inline'`, so any HTTPS origin could serve fonts or stylesheets to the page. The app bundles all of its fonts and CSS, so that allowance was unused attack surface (e.g. CSS-based data exfiltration through an injected `<link>`).
- **Fix:** `server/security-headers.mjs` exports `HELMET_OPTIONS` (`font-src 'self' data:`, `style-src 'self' 'unsafe-inline'`), used by `server/app.mjs`; `vercel.json`'s CSP header carries the same two directives.
- **Tests:** `tests/server/sec06.test.mjs` asserts both directives and that neither allows `https:`; `tests/server/vercel-config.test.mjs` keeps the Express and Vercel policies identical.
- **Verify:** 1899 passed (12 skipped), coverage 97.70 % statements; e2e 27/27 (fonts and styles load with no CSP violations).

## Focus moves to the new page's heading (2026-12-14)
- **Found live:** after choosing a page in the sidebar, focus stayed on the sidebar link and nothing announced the new page: a screen-reader user heard nothing, a keyboard user tabbed through the sidebar again.
- **Fix:** src/App.jsx focuses the page's `<h1>` (tabIndex -1) one frame after the path changes (after a closing menu returns its focus). Not on the first load, not when only the date or a filter changes, and not while a dialog (command palette, sign-in) holds focus. The ring shows for keyboard users only (`:focus-visible`).
- **Tests:** tests/ui/app.test.jsx (every sidebar page focuses its heading; none on the first load; the command palette keeps its focus). e2e 27/27.

## Each page has its own title (2026-12-14)
- **Found live:** every page's document title was "BetPredict — Sports Prediction Intelligence" (/results, /builder, /health …), so browser tabs, history and screen readers could not tell pages apart (WCAG 2.4.2 Page Titled).
- **Fix:** src/App.jsx sets `document.title` to "<page label> · BetPredict" on each route ("Not found · BetPredict" for an unknown path); the age gate keeps the site title (`pageTitle`, `SITE_TITLE`).
- **Tests:** tests/ui/app.test.jsx (each sidebar page's title; the fallback equals index.html's title).

## No deprecated rate-limit import (2026-12-14)
- **Found live (02:39 UTC settle log):** after express-rate-limit 8.7 (PR #155) every run logged `WRN_ERL_DEPRECATED_DEFAULT_EXPORT`: server/app.mjs and server/admin.mjs imported its default export, which the next major version removes.
- **Fix:** both use `import { rateLimit } from 'express-rate-limit'` (auth.mjs already did). tests/server/no-deprecation.test.mjs fails on any deprecation warning while the app is built and answers a request (it failed before the fix).
- The same log: settle took 10.6 s, collected 390 scores from APIs and 564 from Statarea pages, nothing new to settle.

## Day chip label stays on one line (2026-12-14)
- **Seen live after PR #158 (375 px, touch):** the Today chip wrapped "116 matches" onto two lines, so it was taller than the other chips. `.daychip-rec` gets `white-space: nowrap`; pinned in tests/ui/theme.test.jsx. Also confirmed live with touch emulation: 0 of 185 main controls on /, /predictions, /builder and /results are under 44 px, and none overflows.

## B-35: 44 px touch targets on phones (2026-12-14)
- **Measured live at 375 px (mouse pointer):** icon buttons 32 px (64 on /predictions), builder options 34 px (43), selects and fields 33–36 px, ghost buttons 29–30 px, sport tabs 40 px. Only the top bar was 44 px on touch screens.
- **Fix:** src/styles.css, `@media (pointer: coarse) and (max-width: 480px)`: `.btn`, `.sporttab`, `.pick-opt`, `.palette-trigger`, `.daychip`, selects and text fields min-height 44 px; `.icon-btn` 44 × 44. Mouse pointers keep the compact sizes. Pinned in tests/ui/theme.test.jsx; the mobile e2e project (touch, 375 px) passes 10/10, overflow checks included. Closes B-35.

## B-39: API latency budget in the production smoke test (2026-12-14)
- **Problem (backlog B-39, second half):** API response times were measured in sweeps, but nothing failed if they regressed.
- **Fix:** config/budgets.json `api.p95Ms` (2,000 ms for /api/health, /api/dates, /api/slate?tickets=count, /api/stats; 10 samples). `percentile` and `latencyProblems` in scripts/check-budgets.mjs; `npm run smoke:prod` times 10 sequential GETs per route and fails over budget or with no successful response.
- **Measured on production today:** p50 104–320 ms, p95 372–812 ms (first request pays a cold start). The new smoke test passed against production in 7.2 s.
- **Tests:** tests/scripts/check-budgets.test.mjs.

## Builder warns about legs no result source lists (2026-12-14)
- **Why:** the midnight tickets now skip such games (PR #154), but a user could still put one in their own accumulator, which would then never settle. Settlement marks each unsettled tipped match hourly with its result source (`resultSource.provider`; 3 of today's 46 tipped games had none).
- **Fix:** `unsourcedLegs(slip, slatesByDate)` (shared/slip.mjs): unsettled legs whose match was checked and has no source (also found by a former id). The builder adds a warning naming those games ("may never be graded and the accumulator may stay pending"). A match not checked yet is not flagged.
- **Tests:** tests/shared/slip.test.mjs, tests/ui/builder.test.jsx.
- Verify: 1892 passed (12 skipped), coverage 97.70 % statements.

## Dependencies updated within their ranges (2026-12-14)
- `npm update` (lockfile only; package.json ranges unchanged): express 5.2.1 → 5.3.0, helmet 8.2.0 → 8.3.1, express-rate-limit 8.5.2 → 8.7.6, lucide-react 1.87 → 1.91, @playwright/test 1.62 → 1.66, and smaller patches. `npm audit --omit=dev`: 0 vulnerabilities before and after. Majors (React 19, Vite 8, ESLint 10, redis 6, TypeScript 7) not touched.
- Verify 1890 passed; e2e 27/27 (Playwright 1.66 needs its newer Chromium; CI installs it with `npx playwright install --with-deps chromium`). Main JS 345,776 B (+1,896 B), within its 358,000 B budget.

## Tickets use only games a result source covers (2026-12-14)
- **Found live:** about one published ticket a day stayed pending for ever. Its open leg was on a Sportskeeda-only game no result source lists (11–12 Dec Al Nassr v Al Shabab, 13 Dec Anderlecht v Charleroi and Club Brugge v Westerlo). Across 10–13 Dec, 41–90 legs a day were on such games (most tickets lost on another leg anyway).
- **Fix:** `mayHaveResultSource` (shared/coverage.mjs): football is settleable when football-data.org covers it (`m.stats`), it has a SoccerVital match page, or (Statarea results on) a Statarea tip outside cup competitions. `buildAccumulators` takes an optional `hasResultSource`; the midnight build passes `resultSourceRule(...)` (scripts/fetch-predictions.mjs), only when football-data.org answered in full (on a failed night legs are chosen as before). Mixed batches and next-day provisional tickets are unchanged (tomorrow's games carry no statistics yet). The "How this works" note says so.
- **Checked on live slates (results stripped):** every size still builds 6 tickets on 11–14 Dec; legs a source settled rise from about 91 % to 94–97 %.
- **Tests:** tests/shared/coverage.test.mjs, tests/shared/accumulators.test.mjs, tests/scripts/stats-provider.test.mjs.
- Verify: 1890 passed (12 skipped), coverage 97.69 % statements.

## B-35: external links meet the 24 px target size (2026-12-14)
- **Measured live (375 px):** the 8 provider links on /sources were 20 px high (WCAG 2.2 2.5.8 asks 24 px). The other controls under 24 px on /, /predictions, /accumulators, /results and /health were links inside a sentence (exempt). The delete-account checkbox is 18 px but its label (min-height 24 px) also toggles it.
- **Fix:** `.ext-link` gets `min-height: 24px` (src/styles.css); pinned in tests/ui/theme.test.jsx. Backlog B-35 keeps the 44 px goal for primary phone controls open.

## B-41: new recovery codes from settings (2026-12-14)
- **Problem (backlog B-41):** a user who had spent most of their 8 two-step recovery codes could only get new ones by turning two-step sign-in off and on again, and nothing said how many were left.
- **Server:** `POST /api/auth/mfa/recovery` (server/auth.mjs): password and a current code (TOTP or a recovery code, which is spent) → 8 new codes, `no-store`, hashes replace every old one, the used time step is kept (no replay). The account's own view (`/me`, `/session`) gains `mfaRecoveryLeft`; the admin user list does not. Audit action `mfa_recovery_renew`; log `mfa_recovery_renewed`.
- **Settings:** "Recovery codes left: N of 8" (red at 2 or fewer, "no recovery codes left" at 0) with "Get new recovery codes": password and code, then the new codes shown once, focus on the list; Cancel returns focus to the heading.
- **Tests:** tests/server/mfa.test.mjs (count down, wrong password/code, old codes dead, new work once, hashes only, recovery code confirms and is spent, replay, off/no session); tests/ui/two-step.test.jsx (count, error, codes shown and focused, cancel, none left). README API table row.
- Verify: 1886 passed (12 skipped), coverage 97.69 % statements.

## B-38: the server's in-process cache is bounded (2026-12-14)
- **Problem (backlog B-38):** `cached()` in server/app.mjs stored an entry for every valid date asked for (also dates with no slate) and never removed expired ones. On Vercel it matters more than the note said: only the instance that runs a refresh calls `clearCache()`, so other instances never emptied the map.
- **Fix:** past 100 entries (`CACHE_SWEEP_AT`) an insert drops expired entries; the map never holds more than 500 (`CACHE_MAX`), oldest dropped first. `app.locals.cacheSize()` for tests.
- **Tests:** tests/server/compute-cache.test.mjs (150 dates with a 1 ms TTL leave at most 101 entries; 540 fresh dates stay at the cap and the API still answers). Both fail without the fix.
- Verify: 1878 passed (12 skipped), coverage 97.68 % statements.

## Ticket legs grade when a merge renamed their pick (2026-12-14)
- **Found live:** after today's rows merged, the tips' picks took the kept row's team name ("Neftchi Baku to win" became "FK Neftchi to win", "Antigua GFC to win" became "Antigua Guatemala to win"). Published ticket legs keep the old text, and `gradeLeg` looked a leg's grade up by exact market and pick, so those legs would have stayed pending after full time.
- **Fix:** `gradeLeg` (shared/accumulators.mjs): when no tip has the leg's text, the leg is graded from the score by team (`settleTip`, as saved slips are), only if the match is the leg's own fixture (`sameFixture` 'same'; a reversed fixture reusing the id stays pending).
- **Tests:** tests/shared/accumulators.test.mjs (won, lost, totals, stored grade still preferred, no score stays pending). Every ticket on 10–13 Dec grades the same before and after.
- Verify: 1876 passed (12 skipped), coverage 97.68 % statements.

## Day chips say what an unsettled day's number is (2026-12-14)
- **Found live (Results, 390 px):** the chips read "Today 107" beside "Sun 13 Dec 103–69". The 107 is the day's match count (the button's accessible name says "107 matches"), but on screen it looked like a score.
- **Fix:** `DateNavigator` (src/components/filters.jsx) shows "107 matches" for a day with nothing settled; settled days keep "won–lost".
- **Test:** tests/ui/date-navigator-names.test.jsx.
- Verify: 1874 passed (12 skipped), coverage 97.68 % statements.

## Overview source names wrap on phones (2026-12-14)
- **Found live (390 px):** the Overview's "Recently updated sources" list cut provider names to "BetPredict M…", "The Odds …" and "FootballWhispers…", so three of nine rows could not be read.
- **Fix:** `.sync-name` wraps (`overflow-wrap: anywhere`) instead of an ellipsis (src/styles.css).
- **Test:** tests/ui/theme.test.jsx pins the rule (jsdom has no layout).
- Also confirmed live: the 11 AI summaries waiting on the allowance were written by the first run after midnight UTC (00:02–00:03 UTC, 11/11), and the 23:45 UTC run sent nothing (PR #145).
- Verify: 1873 passed (12 skipped), coverage 97.68 % statements.

## Guatemala team names: one fixture, not two (2026-12-14)
- **Found live:** today's slate listed the Guatemalan playoff twice: "Antigua Guatemala v Club Xelaju" (bettingexpert, no tip) and "Antigua GFC v Xelaju" (Statarea, tipped). `sameTeam('Antigua Guatemala', 'Antigua GFC')` was false.
- **Fix:** TEAM_ALIASES `'antigua guatemala': 'antigua gfc'` (shared/identity.mjs). "Antigua and Barbuda" stays a different team.
- **Tests:** tests/shared/identity.test.mjs: the names match and `sameFixture` calls the rows the same fixture.
- Also seen, not changed: SoccerVital match pages state the final score only after the site's overnight rebuild (12 Dec: every SoccerVital result landed at 00:39 UTC). Reading the score earlier would need SoccerVital's separate score file, which was not used.
- Verify: 1872 passed (12 skipped), coverage 97.68 % statements.

## AI summaries wait for the daily allowance to reset (2026-12-14)
- **Found live:** after the free OpenRouter allowance ran out at 22:17 UTC, the summaries schedule kept running every 15 minutes overnight. Each run sent another request, OpenRouter refused it, and the slate was saved again with the same note. Nothing can succeed before midnight UTC, so those were wasted calls and function runs.
- **Fix:** `fillSummaries` (scripts/fetch-predictions.mjs) returns `nothing` without a request when the last run's note says the allowance was used up and that run was on the same UTC day. The first run after midnight UTC tries again.
- **Tests:** tests/scripts/fill-summaries.test.mjs: no request and no save later the same UTC day; a request once the day has turned.
- Verify: 1870 passed (12 skipped), coverage 97.68 % statements.

## A filter value from an old link stays visible and still matches (2026-12-14)

- Live: `/predictions?market=Game feature fewer than 2.5 goals` (a link from before the Market
  filter listed groups) showed "Any market" yet "Showing 0 of 111 matches": the value was applied
  but no option held it. Any `?market=` or `?source=` value absent from the day did the same.
- Fix: `Select` shows a value its options lack as an option of its own; the market filter
  matches a tip's group or its own wording.
- Checked, no change: an accessibility scan of 11 pages (unnamed controls, unlabelled inputs,
  duplicate ids, heading skips, images without alt) found nothing; the stats breakdowns (source,
  sport, market, day) all sum to the overall 275–236.
- Tests in `tests/ui/components.test.jsx` and `tests/ui/lib.test.js`. verify ✅ 1868/1868 (12 skipped), coverage 97.68 %.

## robots.txt (2026-12-14)

- Live: `/robots.txt` was 404, so crawlers were free to fetch every `/api/*` URL (each a function
  run) and the static `/data/` snapshots.
- Fix: `public/robots.txt` allows the pages and disallows `/api/` and `/data/`; a test in
  `tests/server/vercel-config.test.mjs` checks it and that the SPA rewrite does not shadow it.
- Checked this iteration, no change: the 10 pending 2-leg mixed tickets all have a leg on 14 or
  15 Dec; the tracker's history (320 tickets, 20 won, 67 pending) matches the track record; the
  23:06 run left the published 14 Dec tickets untouched.
- verify ✅ 1866/1866 (12 skipped), coverage 97.68 %.

## The Health page grades the pipeline by the server's objectives (2026-12-14)

- Live: System health called the slate fresh until it was 26 h old ("the cron runs daily"),
  though fetch runs hourly and `/api/health` targets 90 min; settlement and the backup, which
  `/api/health` reports (`slo.objectives`), were not shown at all.
- Fix: with the API reachable, Data freshness, Settlement and Backup rows take their state and
  target from the server's objectives (`server/slo.mjs`: ok / warn / breach); the 26 h rule is
  kept only for the static snapshot.
- New `tests/ui/health.test.jsx` (the page had none). verify ✅ 1865/1865 (12 skipped), coverage 97.68 %.

## The day strip names days by date, today's as "Today" (2026-12-14)

- Live (Predictions, Results, Insights): the newest retained day was labelled "Latest" with no
  date. After midnight that was today, next to the "Today Mon 14 Dec" switch, and read
  "Latest 105".
- Fix: `DateNavigator` names each day by its date and today's (viewer's clock) "Today", in the
  visible text and the accessible name.
- Tests in `tests/ui/date-navigator-names.test.jsx`. verify ✅ 1862/1862 (12 skipped), coverage 97.68 %.

## The Market filter lists market groups; "Game feature … goals" is Total Goals (2026-12-14)

- Live: the Predictions page's Market filter offered "Game feature fewer than 2.5 goals" and
  "Tottenham to score in the first half" (Sportskeeda's Hull City v Spurs). The first is an
  Under 2.5 tip `questionTip` missed: its pattern wanted "game to feature".
- Fix: "to" is optional in that pattern (ingest and grading both read tips through it), and the
  filter lists and matches `marketGroup` (the groups the statistics count under: Corners, Cards,
  Other, …) instead of each tip's wording.
- Tests in `tests/shared/predictions.test.mjs` and `tests/ui/lib.test.js`. verify ✅ 1861/1861 (12 skipped), coverage 97.68 %.

## Large ticket sizes no longer stop early (2026-12-14)

- Live midnight build (22:06 UTC, 60 tickets): checked, no leg had kicked off and no ticket repeats a
  match; but 16 legs built 5 tickets, 20 built 4 and 25 built 3, while 30 built 6.
- Cause (`buildAccumulators`): the spread rule (no match in more than half of a size's tickets)
  narrows the pool whenever enough spare matches remain by count; under the market cap those
  could not fill a ticket (17 of 20 legs, 24 of 25), and the size stopped instead of falling back.
- Fix: when the spread pool cannot fill a ticket, the full pool is used, as when too few matches
  are spare. On the live 14 Dec slate every size now builds 6, and the first tickets of each size
  are unchanged. Published tickets are not rebuilt: it applies from the next midnight build.
- Known limit, left: when a ticket repeats an earlier one, the repeat-removal drops the weakest
  legs first, which can be a market the cap needs (synthetic test: 5 of 6).
- Test in `tests/shared/accumulators.test.mjs` (3 tickets before). verify ✅ 1859/1859 (12 skipped), coverage 97.68 %.

## A fixture listed twice on one slate is counted once (2026-12-13)

- Live: 10–14 Dec hold 22 same-slate pairs of one football fixture under two spellings ("Benfica v
  Ofi Crete" / "Benfica v OFI", "Rapid Wien" / "Rapid Vienna", …), ten of 10 Dec's graded twice;
  `fixtureIdentities` never joined two entries of one slate ("never lists a fixture twice on
  purpose"), so the statistics counted both.
- Fix: before clustering across slates, football entries of one slate with the same team keys and
  equal kick-off dates (or one not stated) are one fixture; the copy kept is settled, then
  tipped, then dated. Other sports are left alone (a doubleheader is two games).
- Effect on the 10–14 Dec window: 196–185 (51.4 %) → 187–182 (50.7 %); 12 graded double counts gone.
- Test fixtures that meant separate matches but reused "Arsenal v Chelsea" on one slate now give
  each its own away side. New tests in `tests/shared/identity.test.mjs`.
- verify ✅ 1858/1858 (12 skipped), coverage 97.68 %.

## European club names match OpenLigaDB (2026-12-13)

- Live (Data sources, settlement coverage): Europa League and Conference League each had a tipped
  match with no result source although OpenLigaDB lists both competitions: H Beer Sheva v Juventus
  ("Hapoel Beer Sheva") and Getafe v Inter Escaldes ("Inter Club d'Escaldes").
- A scan of OpenLigaDB's fixtures against the 10–14 Dec slates (one side matching, the other not)
  found 13 spellings in all; aliases added in `shared/identity.mjs`, with tests that keep other
  sides apart (Celtic (w), Sparta Rotterdam, Zalgiris Vilnius).
- Left alone (stored past data): Sportskeeda previews of 8–9 Dec games (Millwall v Sheffield United,
  Aston Villa v PSG, …) sit untimed on the 10–11 Dec slates and count as "no result source";
  13–14 Dec have none, so new slates no longer collect them.
- verify ✅ 1856/1856 (12 skipped), coverage 97.7 %.

## SoccerVital is not "page may have changed" once the day's games kick off (2026-12-13)

- Live 23:06 SAST: the Overview showed SoccerVital "No items: page may have changed". The page
  had parsed; `scrapeSoccerVital` keeps only games not yet kicked off, and by then all had, so
  `markDrift` (empty now, items before) called it parser drift.
- Fix: the SoccerVital report carries `listed` (the day's rows on the page, started or not) and a
  note when all have kicked off; `markDrift` never marks a report with `listed > 0` as drift.
- Same row at 375 px: the long status label squeezed the provider's name to 0 px and widened the
  Overview by 10 px. The name column keeps 72 px and the label wraps.
- Tests in `tests/scripts/soccervital.test.mjs` and `pipeline.test.mjs`. verify ✅ 1841/1841 (12 skipped), coverage 97.7 %.

## The agreement panel lists games not yet started (2026-12-13)

- Live 22:58 SAST: the Overview's "Strongest source agreement" led with Real Madrid v Osasuna and
  Ajax v Cambuur, both in play; pre-match agreement on a started game cannot be acted on.
- Fix: `strongestConsensus` leaves out matches with status 'awaiting'; when only started games
  agree, the panel says so ("No agreement left to act on") instead of "No multi-source agreement".
- Checked, no change: Groningen v Feyenoord 6-5 is football-data.org's FINISHED, REGULAR score
  (3-2 at half time); Serie A/Ligue 1 preview copies settled by other sources agree with it.
- Tests in `tests/ui/dashboard.test.jsx`. verify ✅ 1840/1840 (12 skipped), coverage 97.7 %.

## A missing AI summary says when it will not come (2026-12-13)

- Follow-up to PR #133: `fillSummaries` retries only today's slate in the slate zone
  (Africa/Johannesburg), which ends at 22:00 UTC, two hours before the allowance resets at
  midnight UTC. So "written on the next run after that" was untrue for 13 Dec's tickets.
- Fix: `aiPendingText(meta, tz, { slateDate, zone })` compares the reset (next midnight UTC after
  `retriedAt`) with the end of the slate day; past it, the card says no summary will come.
- verify ✅ 1839/1839 (12 skipped), coverage 97.69 %.

## A waiting AI summary says the allowance is used up (2026-12-13)

- Live 22:29 SAST: every ticket-1 card said "The AI summary is still being written. Check back
  shortly." five hours after posting; `accumulatorsMeta.ai.note` recorded "free daily allowance
  used up" (11 pending, no tries spent).
- Fix: `aiPendingText(meta, timeZone)` in `src/pages/Accumulators.jsx` names the used-up allowance
  and its reset (midnight UTC, in the viewer's clock); without that note the short text stays.
- Tests in `tests/ui/local-kickoff.test.jsx`. verify ✅ 1838/1838 (12 skipped), coverage 97.69 %.

## Ligue 1 clubs match football-data.org's names (2026-12-13)

- Live 22:29 SAST: Rennes v Monaco (kick-off 18:15) and Lyon v Marseille were Ligue 1 games with
  no football-data.org fixture found, so they waited on SoccerVital; Rennes v Monaco is a leg of
  today's 6-leg Ticket 1 and was still pending four hours after kick-off.
- Cause: `sameTeam('Rennes', 'Stade Rennais FC 1901')` and `('Lyon', 'Olympique Lyonnais')` were
  false; checked every Ligue 1 club: Troyes (Estac / ES Troyes AC) and "RC Lens" also missed.
- Fix: aliases in `shared/identity.mjs` `TEAM_ALIASES`; tests in `tests/shared/identity.test.mjs`.
- verify ✅ 1836/1836 (12 skipped), coverage 97.69 %.

## The Sports page counts today's settled games (2026-12-13)

- Live 20:18 UTC: Sports showed football "Settled today —" though 24 of today's 392 football games
  had a final score. The page got only the listed matches, and on today's slate finished games are
  left out of lists (I-19), so the column could never count anything on today's slate.
- Fix: `Sports` takes `allMatches` (as the Overview does); "Settled today" counts from the whole
  slate, the other columns stay the listed matches the View link opens, and a sport whose games
  have all finished stays in the table.
- Test: `tests/ui/local-kickoff.test.jsx` renders the page with listed vs whole slate (fails before
  the fix: '—' vs '1–1').
- verify ✅ 1828/1828 (12 skipped), coverage 97.68 %.

## The Overview's awaiting note counts tipped matches (2026-12-13)

Live: "Upcoming 53 · 722 awaiting a result" beside "Pending 189 · tipped, no final score yet".
The note counted every kicked-off match without a result, 586 of them with no tip at all
(never graded). `slateKpis` now counts `awaitingTipped`; the note reads "N tipped matches have
kicked off, awaiting a result", in step with the Pending tile.
Tests: `tests/ui/local-kickoff.test.jsx`.

## A mid-day ticket rebuild says why (2026-12-13)

Live: the Overview read "65 tickets posted 13 Dec, 17:29. New tickets are posted every day at
midnight." The day's tickets had been rebuilt at 15:29 UTC by one of the I-05 rules (a ticket
held an excluded match, a match no longer on the slate, or one match twice), and nothing said
so; the run's log is past the Hobby plan's retention, so its reason cannot be recovered.

- The fetch run records `accumulatorsMeta.rebuilt = { reason: 'excluded' | 'invalid',
  previousBuiltAt }` when it replaces published tickets.
- `TicketsPosted` adds "Rebuilt then: <reason> (first posted <time>)."
- Tests: `tests/scripts/pipeline.test.mjs` (EXCL-05 and a missing-match rebuild),
  `tests/ui/dashboard.test.jsx`.

## Statarea results by the slate's day too (2026-12-13)

The settle run read one Statarea results page per slate day, dated in the page's zone (New
York on production), and took every score on it for that slate: scores of the slate day's
games before 05:00 UTC (on New York's previous-day page) were never read, and the page's
evening games of the next Johannesburg day were dated to the wrong slate.

- `statareaPages` reads every page covering the slate's day (`statareaPageDates`) and keeps a
  score or postponement when the row's start (page date + its time, in the page's zone) falls
  on the slate's day; each fixture once. With no zone named it reads the one page, as before.
- `parseStatareaFinals` / `parseStatareaPostponed` take `{ withTime }` for the row's clock.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.

## Statarea tips by the slate's day, from every page that covers it (2026-12-13)

Production is served Statarea in New York time (log: "page zone America/New_York"). The
scraper read one page, dated in that zone, and kept rows whose page date equalled the slate
date: games of the Johannesburg day kicking off before 05:00 UTC (Asian and Australian
football, late American games) sit on New York's previous-day page and were never read.

- `statareaPageDates` gives the page dates that cover the slate's day (one when the zones
  agree, two otherwise); `scrapeStatarea` reads them (at most one extra request a run).
- A row is the slate's when its start falls on the slate's day in the slate's zone; a row with
  no stated instant still goes by the page's date. Each tip links the page it came from.
- The log line names the tips, starts, pages read and the page's zone.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.

## Starts of games already played are read from Statarea (2026-12-13)

Live: by evening 82 of the day's football games read "TBD" (Fenerbahce v Trabzonspor,
Hajduk Split v Rijeka, Anderlecht v Charleroi). `parseStatarea` skips a played row (no tip is
taken from it), so a game whose only stated start came from Statarea lost it once it began.
The page still shows every row's date and time (105 of 105 played rows checked).

- `parseStatareaStarts` reads every row's start in the zone the page names (none when no zone
  is named); `scrapeStatarea` returns them as `starts`, today's only.
- The fetch run fills each football match with no stated start from the same fixture (same
  teams, same order, exactly one hit) via `fillKickoffs`; a stated start is never changed.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.
- Follow-up (live after PR #125: 0 filled on production, 79 of 82 locally): the page's dates
  are in the visitor's zone, and production's is not the slate's, so filtering starts by the
  page's own date dropped them. Starts are now kept when they fall on the slate's day in the
  slate's zone, and the Statarea log line names the starts read and the page's zone.

## A kick-off stated on an earlier run is kept (2026-12-13)

Live: FC St. Pauli II v SV Atlas Delmenhorst had a 13:00 UTC kick-off at 16:23 and "TBD" an
hour later. Statarea, which stated the time, now shows the match postponed (no tip row), and
bettingexpert lists it with no time; `carryForward` folded the stored copy into the timeless
one and kept none of its start.

- `carryForward`: when this run's match has no `kickoffUtc` and the stored one has, the stored
  start is kept (`kickoff`, `kickoffUtc`; `matchDate` dropped). A time stated on this run
  still wins, so corrections are unaffected.
- Tests: `tests/scripts/statarea-postponed.test.mjs` (fails without the fix).

## Saved slips: a leg on a postponed match reads as postponed (2026-12-13)

The Builder and Tracker grade saved slips with their own code (`shared/slip.mjs`), which
still read a leg on a postponed match as plain "Pending".

- `gradeSlipLeg` gives 'postponed' for it; `slipStatus` keeps the slip pending (lost if
  another leg lost), so `settleSlip` gives no money figures until it is decided.
- `gradeWithStored` prefers a stored final grade and never stores 'postponed'.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.

Considered and left: Statarea's "(w)" / "(u19)" name markers read unlike "Women" / "U19"
elsewhere, but renaming them changes tip picks and match ids, which would log false pick
changes and rebuild published tickets.

## Ticket legs on a postponed match read as postponed (2026-12-13)

Live: 9 daily and 3 mixed tickets of 12 Dec held a leg on a match since marked postponed;
each read "Pending" with no reason.

- `gradeLeg` gives 'postponed' for an unsettled leg whose match is postponed. The ticket stays
  pending (`pending` includes those legs; `postponed` counts them); no outcome changes.
- The Accumulators page shows the leg's Postponed badge and "· N pending (M postponed)".
- `stampMixedResults` stores only won / lost / void on a mixed leg, never 'postponed'.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.

## Statistics count postponed matches apart; Results says what the daily bar leaves out (2026-12-13)

Live: the daily record still counted the 12 Dec postponed matches as pending (35, while the
day panel read 31 plus 5 postponed), and the 12 Dec bar read 101-115 while the panel below it
read 104-115 with no word why (the bar counts each fixture once, on its preferred day; 4 of the
day's matches are counted on another day).

- `summariseSlate` and `computeStats` (overall and per day) count `postponed` apart from
  `pending` and `noSource`. Analytics' Pending note names them.
- The Results day panel says how many of its matches are counted on another day
  (`dayMeta`, from the dates index's `duplicates`).
- Tests: `tests/scripts/statarea-postponed.test.mjs`; the summary and /api/dates tests gained
  the `postponed` field.

## Matches SoccerVital moved to a later date read as postponed (2026-12-13)

Live: Piast Gliwice v Zaglebie Lubin (Ekstraklasa) sat on the 12 Dec slate at 17:00 UTC with
three SoccerVital tips, unsettled. Its SoccerVital page, which settlement reads every run, now
titles it "Monday 14th December 2026": the match was moved, and nothing said so.

- `parseSoccerVitalDate` reads the date in a match page's title. `soccerVitalFinals` marks a
  match whose page has no final score and names a later date than it was due:
  `m.postponed = { source: 'SoccerVital', rescheduledTo, checkedAt }`. Near midnight UTC
  (22:00-02:00) only a move of two days or more counts (the title's zone is not stated).
- The page is still read on later runs, so the match settles once played. The settle run
  saves the slate; match details and the assistant name the new date.
- Tests: `tests/scripts/statarea-postponed.test.mjs`.

## Postponed on the day: marked hourly and kept off tickets (2026-12-13)

Statarea's page for today already marked two games postponed (FC St. Pauli II v SV Atlas
Delmenhorst, VSG Altglienicke v SV Babelsberg 03), but the mark was only read the day after,
by the settle run; until then they read "Awaiting result" and could be picked for a ticket.

- `scrapeStatarea` (the hourly fetch) returns the page's postponed matches from the page it
  already reads (`parseStatareaPostponed` now lives in providers.mjs).
- The fetch run marks them on the day's slate (`markPostponed`) before tickets are built.
- `buildAccumulators` never takes a postponed match. Tickets already published are kept.
- Tests: `tests/scripts/statarea-postponed.test.mjs`, `tests/scripts/pipeline.test.mjs`.

## Postponed matches read as postponed (2026-12-13)

Live: 36 tipped matches of 12 Dec were still unsettled on the 13th. Statarea's 12 Dec page
marks five of them postponed (result cell "post", score "-:-"): FC Gutersloh v FC Koln II,
SC Wiedenbruck v Westfalia Rhynern, Stranraer v Forfar Athletic among them. Nothing read the
mark, so they showed as "Awaiting result" for good.

- `parseStatareaPostponed` reads those rows (any competition); `statareaPages` reads each
  date page once for scores and postponements (`statareaFinals` is unchanged).
- The settle run sets `m.postponed = { source, competition, checkedAt }` on the unsettled
  football matches of that day (same fixture, same order). Nothing is graded: how a postponed
  match's tips settle is a grading rule, left to the owner.
- The UI shows the status "Postponed" (badge, filter, Overview count; not counted as pending),
  the match details say why, and the assistant states it.
- Tests: `tests/scripts/statarea-postponed.test.mjs`, `tests/ui/local-kickoff.test.jsx`.
- Live after PR #117: the settle run marked 5 matches of 12 Dec postponed. The Results page's
  Pending figure (36 → 31) now notes "5 postponed matches are not counted" (PR follow-up).

## Match details name the time zone; README times corrected (2026-12-13)

README asks to "show times in the user's time zone with the zone name on detail views". The
rows now show the viewer's local time, but an opened match named no zone. Its details now
start with "Kick-off: Sun 13 Dec, 16:00 Africa/Johannesburg time (14:00 UTC)"
(`kickoffDetail`); a time without a UTC instant says it is the source's, zone not stated.
README's source notes were stale after today's fixes and now say that bettingexpert's times
are Danish time and that Statarea's are read in the zone its page names.

Test: `tests/ui/local-kickoff.test.jsx`.

## Statarea's kick-off times are read in the zone the page names (2026-12-13)

158 of today's football games came only from Statarea and showed "TBD": the parser used only
the date, because an earlier check found no single zone fitting Statarea's clock times. The
page does name its zone: it shows times in the zone it detected for the visitor and states it
in its zone menu (`<div class='zoneastext'>Africa/Johannesburg</div>`). Read in that zone, all
43 of its 13–14 Dec games that SoccerVital (UTC) or football-data.org also time agree to the
minute. The earlier mismatch (13 of 43 an hour out) was measured against bettingexpert's
times, which were themselves an hour late until today's Danish-time fix. `statareaZone` reads
the zone (validated as an IANA name); rows and extras now carry `kickoffUtc`, and a page with
no zone, or an unknown one, keeps the date only as before.

Test: `tests/scripts/statarea.test.mjs`.

## An unlisted match keeps the kick-off a later source states (2026-12-13)

A game no fixture source lists is built from the first expert source that covers it; a second
source covering it only added its tips. So Western Sydney Wanderers v Wellington Phoenix took
Sportskeeda's missing time and showed "TBD", although SoccerVital stated 08:00 UTC; without a
start it also cannot be timed for settlement, ordered, or kept off tickets once started. The
merge now also takes the later source's UTC kick-off (and its competition) when the match has
none.

Also checked (no change): at 360 px wide no page scrolls sideways (the day chips and sport
tabs sit in their own scroll strips); every tip on 12–13 Dec grades, the voids being corners,
cards and first goal with both sides scoring, by design.

Test: `tests/scripts/pipeline.test.mjs` (fails without the fix).

## Local kick-off times use an explicit 00–23 clock (2026-12-13)

The local-time formatting added today (`fmtKickoff`, `kickoffText`, the assistant's reset
time) asked for `hour12: false`, which some JavaScript engines resolve to a 1–24 hour cycle
and print midnight as "24:00"; the formatted time also orders the match lists. They now ask
for `hourCycle: 'h23'`, as `zoneOffset` in shared/dates.mjs already did.

Also checked (no change): three finished games with a SoccerVital page are unsettled because
SoccerVital has not yet put their score in the page (it does so hours, sometimes a day, after
the game; settled pages carry "FT" and are read). The "2:1" in its day-page row is its
predicted score, not a result.

Test: `tests/ui/local-kickoff.test.jsx`.

## A ticket never holds one game twice under two spellings (2026-12-13)

This morning's tickets held "Psv v Telstar" and "PSV Eindhoven v Telstar", or "Guimaraes v
Alverca" and "Vitória SC v Alverca", as two legs: the ticket builder kept legs apart only by
match id, and the slate had listed the game twice until the merge fixes. The fixtures now
merge, but the builder no longer relies on it: `sameGameOnTicket` skips a candidate whose
teams are a leg's already on the ticket (either way round). On a mixed ticket over several
days a basketball or hockey rematch days apart is still allowed; football has no
double-headers, so a football pair is one game whatever the dates.

Test: `tests/shared/accumulators.test.mjs` (fails without the guard).

## Saved slip legs show their match's start too (2026-12-13)

Legs already in a saved slip carry only a UTC clock, so the Builder still showed Real Sociedad
v Getafe at "17:30" (19:30 in Johannesburg). The Builder now takes a leg's start from its match
on the slate like the ticket cards (`legStart`, moved to `src/lib/matches.js`), also by a
match's earlier id (`formerIds`), so a leg saved before two fixtures merged still finds it.

Also checked: today's tickets show "posted 13:56" because the 11:56 UTC fetch rebuilt them. That
was right: the midnight tickets held the same game twice under two spellings (ticket 30-2 had
"Psv v Telstar" and "PSV Eindhoven v Telstar"), which `ticketsNeedRebuild` catches.

Test: `tests/ui/local-kickoff.test.jsx`.

## Ticket legs show their match's start, in local time (2026-12-13)

Today's tickets were built at midnight, before legs stored the UTC instant, so the Accumulators
page still showed their legs' stored UTC clock: two hours early for the owner, and for
bettingexpert fixtures an hour wrong besides (built before the Danish-time fix). A leg's start
now comes from its match on the slate (or the other day's slate for a mixed ticket, `legStart`),
falling back to what the leg stored, and is shown in the viewer's time.

Test: `tests/ui/local-kickoff.test.jsx`. CI's E2E-07 failed once on this branch: it read the
recovery codes before the list rendered (`allTextContents` does not wait); it now waits for all
eight.

## Failed ticket summaries stop being retried after three tries (2026-12-13)

The free AI allowance (50 requests a day) is shared by the assistant and the ticket summaries.
The scheduled summaries step runs 36 times a day and retried every missing summary on each
run, two requests per failure, so a ticket the model kept failing on could use the whole
day's allowance and leave the assistant refusing everyone. Each failed try is now counted on
the ticket (`aiTries`); after `ACCA_AI_TRIES` (3) it is left without a summary, and the step
does nothing, without loading the model or saving, once every missing summary is spent. The
free-allowance stop from the previous iteration still ends a batch at once.

Tests: `tests/scripts/fill-summaries.test.mjs`.

## The assistant says when the free daily AI allowance is used up (2026-12-13)

From early afternoon the live assistant answered every question with "busy right now, try again
in a minute". OpenRouter's reply showed the real cause: the account's free-model allowance
(50 requests a day, `limit_source: openrouter_free_tier_daily`) was used up, and every model is
refused until midnight UTC, so a retry or a fallback model cannot help. The client now codes
that 429 as `quota` (a short-term 429 stays `rate_limited`), the API returns `assistant_quota`,
and the panel says the allowance is used up and when it is back, in the viewer's clock ("from
02:00 (midnight UTC)" in Johannesburg). The ticket summaries share the allowance: on `quota`
they stop calling and leave the remaining tickets `aiPending` for a later run, instead of
failing each one.

Owner decision (not taken): OpenRouter lifts the free allowance to 1000 a day once the account
holds 10 credits; buying credits is the owner's call.

Tests: `tests/server/assistant-quota.test.mjs`, `tests/shared/accumulators.test.mjs`.

## The assistant states kick-offs in the app's time zone, labelled (2026-12-13)

After the pages moved to local time, the assistant was still given "kick-off 14:00 (as listed
by the source; time zone not stated)" for Arsenal v Bournemouth, whose start is a known UTC
instant, so it could only answer a Johannesburg user with 14:00 (16:00 there). Its match lines
and every slip tool result (`get_fixtures`, selections, matches) now use `kickoffText`: "16:00
Africa/Johannesburg time (14:00 UTC)" from the configured slate zone; a time without a UTC
instant is still labelled as the source's, zone unstated.

Test: `tests/shared/kickoff-text.test.mjs`.

## Kick-offs are shown in the viewer's time zone (2026-12-13)

Kick-off times are stored in UTC and every page showed them as they are stored, with no zone,
so the owner in Johannesburg (UTC+2) read Arsenal v Bournemouth as 14:00 when it starts at
16:00 there; every start looked two hours early. Matches now carry `time`, the UTC instant in
the browser's own zone (`fmtKickoff`), used by the match rows, the Builder, the assistant's
fixture list and ticket legs; the day tag ("14 Dec") uses the viewer's date too, and lists sort
by the local time. A time stated without a UTC instant is shown as given. Ticket and slip legs
now carry `kickoffUtc`, so new tickets show local times (legs already stored keep their UTC
clock until rebuilt). UI tests run with TZ=UTC so local and CI runs agree.

Test: `tests/ui/local-kickoff.test.jsx`.

## Statarea names carry one women's marker (2026-12-13)

Statarea appends "(w)" even to names that already say so, so the live slate showed "Brighton &
Hove Albion Women (w)", "Granada Femenino (w)" and "Atletico Madrid Femenino (w)". A trailing
"(w)" is now dropped when the name already says Women, Ladies, Femenino, Feminino, Femminile or
Frauen; "Athletic Club (w)" keeps it, as it is the only marker. Team keys already read both as
one women's side, so matching is unchanged.

Test: `tests/scripts/women-fixtures.test.mjs`.

## bettingexpert's kick-off times are read as Danish time, not UTC (2026-12-13)

The previous iteration corrected three football times from football-data.org; the cause is
the parser. bettingexpert is a Danish site: its fixture list and its schema.org startDate (written
with a "Z") both give Danish wall-clock time. Read as UTC, all six of today's bettingexpert
football fixtures that football-data.org covers were exactly an hour late (Arsenal v
Bournemouth, Nottingham Forest v Sunderland, PSV v Telstar, Atlético v Valencia, ADO v
Willem II, Groningen v Feyenoord). Every bettingexpert sport is affected, and only football
has an official schedule to correct it. The parser now converts both from Europe/Copenhagen
(winter +1 h, summer +2 h, through `zonedToUtc`); a schema time with an explicit offset is
taken as written. The real page re-parsed with the fix matches the official times for all six.

I-22's note that the list times "are UTC" was wrong; the tests that encoded it (IMP-22-1,
ING-10, featured fixtures) now expect Danish time. Tests: `tests/scripts/integrity-i22.test.mjs`,
`tests/scripts/pipeline.test.mjs`.

## The official schedule corrects kick-off times a source stated wrongly (2026-12-13)

Checked against football-data.org's own schedule for today, 3 of 29 covered fixtures on the
live slate were an hour late: Arsenal v Bournemouth and Sunderland v Nottingham Forest at
15:00 UTC (official 14:00) and PSV v Telstar at 12:15 (official 11:15). All three times came
from bettingexpert's featured-game schema blocks; SoccerVital and Sports Mole had them right.
The football-data enrichment only filled missing times and required a stated time to agree
within 15 minutes, so it never saw these. It now pairs fixtures on the same date within two
hours and replaces a stated time that differs with the official one (`kickoffsCorrected` in
the fetch report). This reverses I-02's "never overwrite a stated time": the competitions'
schedule is the better source.

Tests: `tests/scripts/stats-window.test.mjs`, `tests/scripts/kickoff-times.test.mjs` (IMP-02-5).

## Women's games keep "Women" in their team names (2026-12-13)

bettingexpert names a women's game's teams without the qualifier and keeps it only in the link
("lazio-women-vs-sassuolo-women" was listed as "Sassuolo v Lazio"). Today's live slate had 26
such games across football, basketball, handball and volleyball, so they read as the men's
first teams, and could merge with, or be settled from, the men's fixture. The parser now puts
the qualifier from the link back on each name ("Sassuolo Women"), when both sides of the link
carry it and the name does not already say so. Team keys also read every spelling of a
women's side ("Women", "(w)", "Ladies", "Femenino", "Frauen") as one squad marker, so "Lazio
Women" and Statarea's "Lazio (w)" are one team while "Lazio" stays the men's side.

Tests: `tests/scripts/women-fixtures.test.mjs`.

## "Spor" written apart, reserve sides of aliased clubs and Borneo's old name merge (2026-12-13)

A scan of today's live slate for same-day football fixtures sharing exactly one team found
more fixtures listed twice: "Menemen v Soma Spor Dernegi" beside "Menemen Belediye v Somaspor",
"Erbaaspor v 68 Aksaray Belediyespor" beside "… Belediye Spor", "Athletic Club B v Ourense"
beside "Athletic Bilbao B v UD Ourense", and "Borneo Samarinda v Persebaya Surabaya" beside
"Pusamania Borneo v Persebaya Surabaya". Team keys now join a trailing "spor" onto the word
before it (not after a number, so "Isparta 32 Spor" and "Spor Toto" are unchanged), apply an
alias to a club's reserve or youth side ("Athletic Bilbao B" = "Athletic Club B", while the
first team stays apart), and know Pusamania Borneo as Borneo Samarinda. "Istanbul" (Sports
Mole's Başakşehir) still does not match Istanbulspor.

Test: `tests/shared/identity.test.mjs`.

## Sports Mole's short club names no longer split fixtures in two (2026-12-13)

Today's live slate listed three fixtures twice: "Psv v Telstar" (Sports Mole only) beside
"PSV Eindhoven v Telstar" (Sportskeeda, SoccerVital), "Az v Nijmegen" beside "AZ Alkmaar v NEC
Nijmegen", and "Guimaraes v Alverca" beside "Vitória SC v Alverca". Each copy carried only part
of the experts' tips, so consensus and tickets saw half the evidence. "Psv" and "Az" are under
four letters, so `sameTeam` rightly will not match them by containment, and "Guimaraes" shares
no word with "Vitória SC". They are now aliases (`psv`, `az`, `guimaraes`, `vitoria sc`,
`vitoria de guimaraes`), while Jong PSV, AZ women and Vitória Setúbal stay apart. Names rebuilt
from slugs also keep roman numerals in capitals ("Willem II").

Tests: `tests/shared/identity.test.mjs`, `tests/scripts/providers.test.mjs`.

## Club abbreviations keep their capitals in names rebuilt from slugs (2026-12-13)

Sportskeeda match names are rebuilt from the URL slug, and `titleCase` only knew a few acronyms,
so the live slates showed "Psv Eindhoven", "Kf Egnatia", "Fk Kauno Zalgiris", "Az Alkmaar",
"As Monaco", "Nec Nijmegen", "Agf" and "Vfb Stuttgart" (a count over the live slates found 25+
such names, all from Sportskeeda). `titleCase` now knows the common club prefixes and
abbreviations (FK, KF, NK, SK, SV, BK, IK, IF, AS, AD, CD, UD, SD, AZ, PSV, NEC, AGF, AIK, HJK,
AEK, PAOK, CSKA, LASK, QPR, FCSB and others) and the mixed-case VfB, VfL and VfR. Matching is
unaffected because team keys fold case; only newly built slates change.

Test: `tests/scripts/providers.test.mjs` (abbreviations, mixed case, and ordinary words such as
"Las Palmas" left alone).

## Match details use heading levels that follow their section (2026-12-13)

A by-hand accessibility pass over 13 live pages (unnamed buttons and links, unlabelled fields,
images without alt, duplicate ids, skipped heading levels) found one fault: a match's details
put "Expert consensus", "Bookmaker market" and "BetPredict Model" in h4 and "Match statistics"
in h3, directly under the page's h1. New `SectionHeading` (src/components/ui.jsx) takes its
level from the section, h2 under a page title and h3 inside a titled panel, as `EmptyState`
already did.

## Sideways-scrolling tables are reachable by keyboard (2026-12-13)

On production at 390 px, a scan of eleven pages found tables that scroll sideways inside boxes
with no link or button: Accumulators (536 px in 305), Results (786 in 341) and one on Sources
(780 in 341). A keyboard user could not scroll them (WCAG 2.1.1). New `TableScroll`
(src/components/ui.jsx) replaces all 23 `table-scroll` / `table-wrap` boxes: while its content
is wider than the box it is a focusable region named after its table ("… (scrolls sideways)"),
so the arrow keys scroll it; when the table fits it adds no Tab stop. Test:
tests/ui/table-scroll.test.jsx.
Live, three regions were named only "Table" (most tables have no label or caption); a region now
takes its panel's heading when its table has neither.

## Track records say "Loading…" while the statistics load (2026-12-13)

On a live match page every row of the prediction table read "No sample" for the 2 s the
statistics took to load, then changed to the real figures. While they load (`metaStatus`), the
cell now reads "Loading…" (`aria-busy`); "No sample" is kept for a source with no graded tips.

## A tip's track record is its source's record on that market (2026-12-13)

The "Track record" column of a match's prediction table showed each source's all-markets hit
rate on every row: 39 % for a SoccerVital correct-score tip and for its match-result pick alike,
though SoccerVital hits 59.4 % of its match-result picks and correct scores rarely hit. A row now
shows the source's record on that tip's market (`marketGroup`, from `predictions.bySourceMarket`,
named in the cell's title), and the all-markets rate, marked "all markets", only when the source
has no graded tip of that market yet.

## Providers compared like for like on match-result picks (2026-12-13)

Asked "Which source has been the most accurate over the last month?", the live assistant ranked
the providers' overall hit rates (Statarea 51.6 %, SoccerVital 39 %, SportsMole 38.8 %,
Sportskeeda 35.2 %). Those mix markets: Statarea tips only results, the others also tip correct
scores, which hit 22 times in 297. Statistics now carry `predictions.bySourceMarket` (provider →
market → record). The assistant's track record adds each provider's match-result hit rate and
says the overall rates do not rank them; at "Individual predictions" the Analytics page adds a
"By provider, match-result picks" panel.
After the deploy the assistant still ranked the overall rates (with a caveat), so the like-for-like
rates now come first in its context, best first, and the system prompt says to compare sources
on them only. Live, on match-result picks: SoccerVital 59.4 % (63–43), Statarea 51.6 % (130–122),
Sportskeeda 48.1 % (26–28), SportsMole 36.8 % (28–48).

## The assistant quotes the day's record, not a count of its sample (2026-12-13)

Asked on production "How did the 12 December headline picks do?", the assistant answered "9 won,
15 lost": it had been given 27 of the slate's matches and counted those. The day was 101 won and
115 lost. The context now carries a Results line from the statistics' daily row (each fixture
counted once, as the Results page shows; the slate itself when no row exists), the match list
says when it is a selection, and the system prompt tells the model to quote the Results line and
never count the list as if it were all of it.

## /api/stats: 18 s of computation down to 0.3 s (2026-12-13)

On production a cold `/api/stats` took about 9 s (each period computed separately); locally
`computeStats` on the four live slates took 17.9 s. Almost all of it was `teamKey`/`sameTeam`,
called from the renamed-match fallback (`legMatch`): every mixed-ticket leg for another day's
game was looked for by teams on the batch's slate, which never holds it, and every ticket rebuilt
the slate's id index. Now a leg for another day is not searched for (it carries the grade its own
day gave it; the settle step that stamps those grades asks for the search), a slate's index is
built once (`WeakMap`), and `teamKey` is memoised (bounded at 20,000 names). 0.33 s locally. The
output was compared with main's on the same slates: identical except 4 mixed legs (Gladbach v
Frankfurt, 12 Dec) that main showed pending because an unsettled preview copy on the batch's
slate hid the grade they had from their own day; they now show it.

## A twin-settled copy is never counted twice (2026-12-13)

Once twin settlement matched team names, "Liverpool v Leeds United" (10 Dec) took the 0-0 of
"Liverpool v Leeds" (12 Dec), whose team key differs, so statistics (which count each fixture
once by exact key) would count the game twice. `fixtureIdentities` now treats a copy settled from
another slate (`twinOf`) as a duplicate whenever that slate is in the set, and ranks copies that
are not twins first, so the copy settled from a result source is the one counted.

## Twin settlement matches team names, not exact keys (2026-12-13)

"Liverpool v Leeds United" (10 Dec slate, kick-off 12 Dec 15:00) stayed pending although
"Liverpool v Leeds" was settled 0-0 on the 12 Dec slate: `fixtureIdentities` groups by exact team
key, and "leeds united" is not "leeds". `settleFixtureTwins` now finds copies with `sameFixture`
(team matching, kick-off times agreeing when both known), on the same kick-off date when both
state one, else dated at most 3 days apart; every copy found must agree on the score.

## AS club prefix (2026-12-13)

After the twin settlement ran on production, "Brighton v As Monaco" (11 Dec slate) still did not
join "Brighton v Monaco", settled 2-2 on the 10 Dec slate: fixture identity compares team keys,
and AS (AS Monaco, AS Roma) is a club prefix like FC. It is now dropped from team keys.

## A game listed on another day's slate settles from its settled copy (2026-12-13)

Seven tickets of 10 and 11 Dec stayed pending: the 11 Dec slate, built before other days' games
were taken off slates, listed games already settled on the 10 Dec slate (Jagiellonia v Crystal
Palace 2-2, Hearts v Borac Banja Luka 1-0, Lech Poznan v Ferencvaros 2-1) and games kicking off
on the 13th (Lazio v Roma, Real Madrid v Osasuna, Ajax v Cambuur). The results lookup searches
a slate's date and the next day only. New `settleFixtureTwins` (scripts/lib/settlement.mjs), run
by settle after the per-slate pass: an unsettled football match takes the score of the same
fixture settled on another slate (`fixtureIdentities`: same teams in order, same kick-off date,
or slates at most 3 days apart when undated), graded with its own tips and marked `twinOf`. A
settled match is never rewritten, reversed fixtures and other kick-off dates are not joined, a
copy never feeds another copy, and other sports are left out (a pairing can recur within days).
Statistics already count each fixture once.

## Ticket legs find a match renamed by a rebuild (2026-12-13)

A 12 Dec ticket leg ("Como to win") pointed at match id "bologna-vs-como", but a later build of
that slate named the match "como-vs-bologna"; Como won 2-1 and the leg stayed pending, so the
ticket could never settle as won. `gradeLeg` now finds the leg's match by id, else (`legMatch`)
the one fixture of the leg's sport with the same teams in the same order (`sameFixture`); a
reversed listing is another fixture, and two candidates find none. Daily and mixed tickets both
grade through it. Tests in tests/shared/accumulators.test.mjs.

## Missing files are a 404 on Vercel; a stale tab is told to reload (2026-12-13)

On production a missing `/assets` file (an old bundle name after a deploy) was answered with
index.html, status 200 and the one-year immutable cache header of `/assets`, and `/robots.txt`,
`/favicon.ico` and `/sitemap.xml` were index.html too. The container route already returned 404
for a missing asset; vercel.json's catch-all did not. The front-end rewrite now covers page
paths only (`/((?!api/|api$|assets/|data/)[^.]*)`), so a missing file gets the platform's 404;
the security headers still apply to every front-end response. And a tab opened before a deploy
that cannot load a page's code now says "BetPredict has been updated … Reload to open it"
instead of "Something in its data was not as expected" (`isChunkLoadError`: Chrome, Firefox,
Safari and Vite wordings). Tests: tests/server/vercel-config.test.mjs,
tests/ui/error-boundary.test.jsx.

## Day buttons have one clean accessible name (2026-12-13)

On production the Results day buttons were read as "Sat 12 Dec , 101 won 115 lost" and
"Latest , Sun 13 Dec, …": the name was joined from the visible day and a screen-reader span, and
the browser put a space between them. The button now carries one `aria-label` that starts with
its visible text (WCAG 2.5.3): "Sat 12 Dec, 101 won 115 lost". Test:
tests/ui/date-navigator-names.test.jsx.

## KF/NK club prefixes; player tips for a side that did not score (2026-12-13)

Re-grading every void tip of 10-12 Dec with the current rules left one name and one player tip
the score decides. "Egnatia Rrogozhinë to win" for "Kf Egnatia": KF (Albania, Kosovo) and NK
(Slovenia, Croatia) are club-type prefixes like FC and FK and are now dropped from team keys
("NK Celje" = "Celje"). "Louis Mafouta to score for Le Mans: Yes" in a 2-0 home win: a player
"to score (or assist) for <team>" is settled when that team scored nothing (Yes lost, No won)
and stays void otherwise. What remains void is corners, cards, a first scorer when both sides
scored, and player tips for a side that scored.

## Statistics group tips by market, not by wording (2026-12-13)

The Analytics "Hit rate by market" table had 17 rows on production: "Over 2.5 goals", "Both
sides to score", "Game to feature more than 2.5 goals" and one row per "<team> to score" ("Gent",
"St. Truiden", "Pafos FC", "Millwall"…). New `marketGroup` (shared/predictions.mjs) names the
market a tip is counted under: the app's market for the tip as `questionTip` reads it (so the
goal and both-teams questions join Total Goals and Both Teams To Score), Team To Score and Clean
Sheet for any team, Corners, Cards, else Other. `computeStats` uses it for the match-level and
prediction-level by-market counts. Stored tips are unchanged.

## Clean sheet and first to score graded where the score decides (2026-12-13)

Two more kinds of void tip on the 12 Dec slate can be settled from the final score:
"<team> to keep a clean sheet: Yes/No" (the other side's goals decide it) and "First to score:
<team>" (decided when at most one side scored: the side that scored was first, and with no goal
a team pick lost and "No goal" won; with both sides on the sheet the order is unknown, so it
stays void). `questionTip` names the side with `pickedSide` (team key, then `sameTeam` only when
one side fits), and "first to score" / "first team to score" now map to the First Goal market.
Corners, cards and player tips stay void.

## Result picks with short team names graded (2026-12-13)

18 result tips on the settled 12 Dec slate were graded void although the score decided them:
the pick used a shorter name than the match ("West Ham to win" for West Ham United, "QPR to
win" for Queens Park Rangers, "Sheffield Utd", "Swansea", "Blackburn", "Alaves", "PSG"), and
`pickOutcome` only looked for the full team name inside the pick. It now falls back to the team
the pick names ("X to win", "X win", "X"), matched by team key first (so "PSG" is Paris Saint
Germain, not Paris FC), then by `sameTeam` only when exactly one side fits ("Manchester" for
United v City names neither). The full-name check is `namedOutcome`; `restatePicks` uses it, so
short picks are still rewritten with the fixture's names when slates are built. Grading,
consensus, headlines and the slip all use `pickOutcome`. Past void grades are not rewritten.

## Yes/no question tips graded from the score (2026-12-13)

Sportskeeda writes some tips as questions, and they were all graded void although the final
score decides them: "Over 2.5 goals: Yes" (the goals rule looks for a line in the pick),
"Game to feature more than 2.5 goals: Yes", "Both sides to score: Yes" (only "both teams" was
known) and "Hibernian to score: Yes". 13 such tips were on the 13 Dec slate. New
`questionTip` (shared/predictions.mjs) maps over/more than N goals to Total Goals Over N (No:
Under N), under/fewer than N to Under N, both teams/sides to score to Both Teams To Score, and
"<team> to score" to that side scoring when the team is one of the two. `settleTip` applies it
first, so tips already stored settle correctly; the tip-line parser applies it, so new tips show
in the app's markets. Cards, corners, first scorer and player tips stay void (no data for them).

## Sportskeeda basketball/cricket previews dated by their slug (2026-12-13)

An NBA preview from March ("OKC Thunder v Brooklyn Nets", slug
"…-mar-18-2025-26-nba-season") sat on every day's slate, 12 and 13 Dec included, with a
93 % market favourite pick that could never be graded. `scrapeSportskeedaSport` never read a
date from the slug, and `sportskeedaSlugDate` knew only full month names. It now reads short
months ("dec-13-2026", "14th-dec-2026", "sept") and the season form ("mar-18-2025-26-nba-season":
July on is the first year, earlier months the second; a non-consecutive season is null), and the
basketball/cricket verdicts carry `matchDate`, so `dropOtherDayMatches` takes a past preview
off the slate and moves tomorrow's to tomorrow's. Tests: slug forms, the scraper stamping the
date, and the slate dropping the dated preview. Closed slates are not rebuilt.

## Team keys: transliteration, initials, short forms (2026-12-13)

A scan of the live 11-13 Dec slates for fixtures listed twice (pairs whose team names share
a distinctive word but did not merge) found 37 candidates. `teamKey` now also: maps letters
NFD does not decompose (Ł Ø ß Đ Æ: "Widzew Łódź" = "Widzew Lodz"); reads a written-out umlaut
between consonants as the plain vowel ("Duesseldorf" = "Düsseldorf", "Nuernberg" = "Nürnberg";
both spellings get the same key, so "Queens" and the alias tables are unaffected); joins
dotted initials ("L. R. Vicenza" = "LR Vicenza"); and knows rapid wien = rapid vienna,
G-/C-Osaka = Gamba/Cerezo Osaka, Atletico Madrileno = Atletico Madrid B. Rescan: 30 left,
deliberately: U19 and women's sides one source does not mark (a wrong merge would attach one
match's tips to another), different games the rough scan paired, and loose spellings
(Taawon/Taawoun, Paks/Paksi SE). Tests include pairs that must stay apart (LKS v Widzew Lodz,
Atletico Madrid B v Atletico Madrid, Rapid v Austria Wien, Bayern (w) v Bayern).

## Settlement takes a score that two sources agree on (2026-12-13)

After the aliases shipped, a settle run on production (triggered through the protected
endpoint) graded Mk Dons v Cambridge (lost 4-1) and Erzurumspor FK v Kasimpasa (lost 0-1)
from Statarea, but Brest v Troyes, Borussia Mbach v Frankfurt and Gil Vicente v Sporting
Lisbon stayed pending. Their leagues are on football-data.org *and* Statarea, so the name
lookup found two entries for each game and `lookup` refused any count but one. It now takes
the score when every hit comes from a different source and all agree (the first source is
recorded); two hits from one source (two games matching a loose name) or disagreeing scores
stay ambiguous, as before. Tests in `tests/scripts/settlement-stats.test.mjs`.

## Team aliases that split 12 Dec fixtures (2026-12-13)

On the live 12 Dec slate, five fixtures were listed twice, one row graded and the other
pending for good, because sources spell a team differently: Gil Vicente v Sporting Lisbon
(SportsMole) / v Sporting CP; Borussia Mbach v Frankfurt / Borussia Monchengladbach v
Eintracht Frankfurt; Brest v Troyes / Stade Brestois 29 v Estac Troyes; Mk Dons v Cambridge /
Milton Keynes Dons v Cambridge United; Erzurumspor FK v Kasimpasa / Erzurum BB v Kasimpasa.
`TEAM_ALIASES` gained the unambiguous forms (sporting lisbon / sporting clube de portugal →
sporting cp; borussia mbach / (borussia) moenchengladbach → borussia monchengladbach; stade
brestois (29) → brest; mk dons → milton keynes dons; erzurum bb / bb erzurumspor →
erzurumspor). New slates merge these rows; the pending 12 Dec twins can now be matched by the
result sources that use the other spelling (Statarea results, football-data.org) on the next
settle runs. Gil Vicente's two rows also differ by an hour in kick-off (20:30 vs 21:30 UTC), so
they still will not merge on a slate; settlement by name is unaffected. Tests in
`tests/shared/identity.test.mjs`, with pairs that must stay apart.

## Builder: one option per result outcome (2026-12-13)

Found by opening today's ticket in the live builder: the Lincoln v Norwich leg offered both
"Match Result: Norwich to win" and "Match Result: Norwich City to win", one pick spelt two
ways by two sources. `dedupeByOutcome(options, keepKey)` (`shared/slip.mjs`) keeps one
result option per outcome (via `pickOutcome`), the leg's own if it is one of them, else the
first, and merges the others' backers into it. Used by the builder's leg selector and its
"Add selections" list, and by the assistant's selection tool. Option keys are unchanged, so
saved slips and ticket legs still find their option, and the match cards' per-tip lookup is
untouched. Tests: `tests/shared/slip-dedupe.test.mjs`, and a builder test that fails on the
old page.

## Window stats: pending counts tipped matches only (2026-12-13)

Found on the live Performance page: "Pending 1,496 of 1,856 matches" over 31 days against
344 graded. `computeStats` counted every unsettled match as pending, including those with no
gradable tip, which can never settle; `summariseSlate` (one day) already kept them apart as
`untipped`. The window now does the same: `stats.untipped` overall and per day, pending only
for matches with a gradable tip (no-result-source matches stay apart as before). The page
reads "Tipped, no final score yet · of N matches, M with no tip". Same fix as the Overview
tile earlier today. Tests: `tests/scripts/settlement-stats.test.mjs`, `tests/ui/app.test.jsx`.

## Statarea kick-off times: still not usable (2026-12-13, no behaviour change)

151 of today's 159 Statarea-only tipped matches show "TBD": the parser keeps only the date
because the page names no time zone. Re-checked with one fetch of today's page (robots.txt
allows it) against 43 kick-offs known from other sources: 30 read UTC+2 (Athens; e.g.
Arsenal v Bournemouth 16:00 vs 14:00 UTC), 13 read UTC+1 (all J-League, Turkish lower
leagues, Central America; e.g. Yokohama F. Marinos v V-Varen Nagasaki 06:00 vs 05:00 UTC).
No single zone fits, so guessing would put wrong times on the page; left as TBD, and the
evidence is in the parser's comment.

## The model's status reads "Not available", not "Not reported" (2026-12-13)

Found on the live Overview ("Recently updated sources") and Data sources page: the BetPredict
Model row said "Not reported". The fetch does report it, as `unavailable` with the note "No
fitted model yet: BetPredict publishes no model probabilities until one is validated", but
`ProviderStatus` had no label for that status and fell back to "Not reported", which reads
like a failed run. It now says "Not available" in the muted style of the other off states.

## AI ticket summaries ask only for what the legs support (2026-12-13)

Found on the live slate: today's 2-leg ticket 1 summary read "Zero legs are backed by both an
expert source and the BetPredict Model, and neither selection has a probability estimate, so
both legs are the weakest on the ticket." The fixed instructions always asked for the weakest
legs by estimated probability and the expert-model agreement, though no leg had an estimate or
a model pick. `accaPrompt` now ends with "Write about" lines from `accaAsks(acca)`: the
agreement only when a leg has a model pick (otherwise "do not mention the model"); the weakest
legs only among legs with an estimate; legs without one are never called weak or strongest.
Tried on today's real tickets with the free model:
- 2 legs: "…The first leg is backed by four sources and the second by three sources, but no
  leg has a probability estimate. The estimated chance that every leg wins is not available
  (some legs have no estimate)."
- 6 legs: "…three Match Result selections with three Total Goals Over 2.5 selections. No leg
  has a probability estimate, … The first three legs are each backed by four sources, while
  the final three are each backed by three sources."
Today's stored summaries stay as written; the midnight build writes the next ones.

## Option rows wrap on phones (2026-12-13)

Sweep of every live page at 360 and 375 px: no console errors, no "NaN"/"undefined" text, no
page wider than the screen. One clipped control: the Bet tracker's status filter (All · Won ·
Lost · Pending · Void with counts) scrolled sideways behind a hidden scrollbar, and "Void" was
cut in half at the edge (buttons reached 399 px on a 345 px wide page). Under 520 px the
`.segmented` option rows now wrap instead (the size, ticket and day grids keep their own
layout). Checked by applying the rule to the live page: the row ends at 245 px, two lines.

## Overview's Pending tile means what Results means (2026-12-13)

Found on the live Overview: the Pending tile read 462, "Upcoming + awaiting result", which
was every unfinished match (the Upcoming tile again), while Results said 220 pending and 242
with no tip to grade. The tile now counts tipped matches without a final score and names the
rest: "Tipped, no final score yet · 242 more have no tip". Test in `tests/ui/dashboard.test.jsx`.

## Match lists draw 60 rows at a time (2026-12-13)

Measured on the live Predictions page (desktop Chromium, warm): every API call finished
within 0.35 s and `/api/slate` (78 KB gzip, 1.09 MB JSON) by 0.56 s, but the list appeared at
1.42 s: about 0.86 s went on drawing all 467 matches, 22,631 elements, of which a phone shows
two or three. `MatchList` (Predictions, Insights) now draws `MATCH_PAGE` = 60 rows and a
"Show 60 more (N not shown)" button; a linked match (`?match=`, from the assistant's cards) is
always drawn however far down; a new list (another filter or day) starts from the first page;
the "Showing X of Y matches" count is unchanged. Trade-off: the browser's own find-in-page
sees only the drawn rows; the page's team search covers every match. Tests:
`tests/ui/match-list-paging.test.jsx`; verify green, e2e 27/27.
**After (live, PR #66, same browser, warm):** list visible at 0.57 s (was 1.42 s), slate
loaded at 0.26 s, 2,837 elements (was 22,631), 60 rows and "Show 60 more (407 not shown)".

## Predictions: hide matches with no pick (2026-12-13)

Found on the live Predictions page (375 px): 242 of today's 467 matches have no tip, and the
list opened on one ("No prediction · No external verdict"). The match count now ends with
"· Hide the N with no pick" (N counted in the selected sport), which sets a new type filter,
"Has a pick" (also in Filters, and in the URL as `type=picked`). The default view is
unchanged, so nothing disappears without the user asking. Tests: the filter, the count per
sport, and no button once a type filter is set or when every match has a pick.

## Accumulators: fair odds say "Not available"; size column stays on one line (2026-12-13)

Found on the live Accumulators page (360 px): a ticket without an estimate showed "Estimated
chance: Not available" beside "Fair odds: —". Both now say "Not available" (the two existing
tests check both figures). In the track-record table the Size column wrapped "2 legs" onto
two lines at phone width; it no longer wraps (`.nowrap`).

## Results points to the latest settled day (2026-12-13)

Found on the live Results page (375 px, 04:00 UTC): it opens on the newest slate, which has
nothing settled in the morning, so it said "No settled matches for this day" while 12 Dec
had 211 graded picks one chip along the date strip. The empty state now ends with a button,
"See Sat 12 Dec: 100 won, 111 lost", that opens the newest **earlier** day with graded picks.
No button when no earlier day has any, and never one pointing to a newer day (tests).

## Overview says why a ticket has no chance (2026-12-13)

Found on the live Overview (375 px): all 66 of today's tickets have no estimated chance,
because no leg has a probability (`THE_ODDS_API_KEY` is not set and the model is off; both
are the owner's decisions, under "Needs the user"). The BetPredict accumulator card showed
"Estimated chance —" and "Fair odds —" with no reason. It now says "Not available" and
"N of M legs are expert picks with no probability estimate, so the chance is not shown
rather than guessed", the wording the Accumulators page already uses. Tickets with estimates
are unchanged (test). Also checked on the live data and left alone, because they are
correct: yesterday's 44 pending tips are in competitions with no permitted result source
(16 FA Trophy ties, which Statarea results skip on purpose because a cup score may include
extra time), and spot-checked grades (2-2 with a "Draw" tip won) are right.

## Overview counts today's finished games (2026-12-12)

Today's pages leave finished games out (owner, 2026-12-08), and the Overview computed its
Settled tile and Recently settled panel from that filtered list, so on today's slate they
always read "0 · 0 won · 0 lost · 0 void" and "Nothing settled on this slate yet" (live on
12 Dec, while 4 games had settled). The tile now counts the whole slate; the panel still
lists none of today's finished games, and says how many finished with a button to Results &
history. Other days' Overviews are unchanged (their slates are shown whole).

## Lazy pages download alongside the slate (2026-12-12)

On a cold visit to a lazy page (/sources, /insights) the page's chunk started only once
`/api/slate` answered: measured on production, slate 0.46–5.45 s, then the Insights chunk
5.51–5.90 s. `src/lib/lazyPage.js` wraps `React.lazy` with `preload()` (one import per
page; a failed one may be retried), and the app calls it as soon as it knows the route, so
the two downloads overlap.

## CDN cache for public data (2026-12-12)

Found on the live site: Expert insights showed a skeleton for 5 s. `/api/slate` took 0.4 s
on a warm function and 5 s on a cold one, and every response said `x-vercel-cache: MISS`:
`public, max-age=30` lets browsers cache but not the Vercel CDN (it needs `s-maxage` or
`CDN-Cache-Control`). The five public data routes (`/api/slate`, `/api/dates`,
`/api/sports`, `/api/stats`, `/api/accumulators/history`) now also send
`CDN-Cache-Control: max-age=60, stale-while-revalidate=300`. Browsers keep 30 s; errors and
`/api/health` carry no CDN header; the routes set no cookie (which would force a bypass).
Trade-off: after a fetch or settle the site can show the previous copy for up to about six
minutes; "Updated N min ago" reads the slate's own time, so it stays truthful.

## Sportskeeda previews dated by their slug (2026-12-12)

Found on the live Results page: the 12 Dec slate graded Hajduk Split v Nordsjaelland (0–4,
played Thu 10 Dec, per ESPN) and Auxerre v Toulouse (1–1, played Fri 11 Dec, per Ouest-France).
The scores were right; the date was not. The Sportskeeda news sitemap keeps listing past
previews, and with no kick-off time the day filter (I-19) kept them on today's slate as "TBD".

- The article slug states the match date ("…-december-10th-2026" or "…-8th-december-2026").
  `sportskeedaSlugDate` reads it; the match carries it as `matchDate` (a date, never a
  guessed time) when no source states a kick-off.
- `dropOtherDayMatches` and `nextDaySlate` use the kick-off when there is one, otherwise
  `matchDate`. Past games leave the slate (a preview first seen after the game is not
  graded); tomorrow's and the day after's move to those slates.
- Measured on the live slates: 13 of 19 undated Sportskeeda matches on 12 Dec belonged to
  another day (6 past, 7 on 13 Dec); 26 of 32 on 11 Dec.
- No ticket held one of the past games (checked: 0 legs in 66 tickets).

## Overview fixes and daytime AI summaries (2026-12-12)

Found by walking the live site (Overview, Accumulators) on 2026-12-12:

- **Tickets rebuilt after 04:00 never got their AI summaries.** Today's 66 tickets were
  built at 13:06 local (a published ticket is rebuilt when one of its matches leaves the
  slate, I-05). The summaries schedule ran only 00:00–03:59, so every ticket said "The AI
  summary is still being written. Check back shortly." until the next night. Added
  `summaries-daytime` (`46 4-23 * * *`), an hourly retry that does nothing when no summary is
  pending. Runs: 2,635 a month of 5,000 on Hobby. The commented-out GitHub Actions fallback
  in `schedule.yml` is unchanged.
- **Overview, "tickets posted" line:** `.dash-line` is a flex row, so the closing "." wrapped
  onto a line of its own. Each sentence is now one `<span>`.
- **Overview, latest winner:** a winner whose legs had no probability read "at fair odds —".
  The phrase is now left out when the fair odds are unknown.

Not explained: why today's tickets were rebuilt at 13:06. Hobby keeps runtime logs for one
hour, so the run that rebuilt them could not be read.

## Loop 7: solid end to end (PROMPT_SOLID.md)
Branch `loop/solid-20261211-115932`. The owner's request (2026-12-11): use every .md file as
reference, suggest how to make the app more solid, fix it end to end with Playwright, and do
proper research.

### Baseline (2026-12-11, before S-01; commit d894644)
| Measure | Baseline | Now |
|---|---|---|
| Tests (vitest) | 1646 / 1646 (12 skipped) | **1663 / 1663** (12 skipped) |
| Coverage (statements) | 97.74 % | 97.73 % (gate 85 %) |
| `npm run e2e` | 21 / 21 | **27 / 27** (smoke-fault checks, target size, Permissions-Policy, lean next days) |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 |
| Production smoke test | none (sweeps by hand) | **`npm run smoke:prod`: 25 / 25** (pages × 2 widths, health and SLO, headers, slate budget); each check proven to fail on its fault (S-02) |
| Production sweep: 12 pages × 1280, 375 and 320 px | 0 console errors, 0 failed requests, 0 overflow (36 loads) | 0 (the smoke test now checks it on every run) |
| `/api/health` | 200; `slo` ok (slate 53 min, settle 21 min, model off) | 200; `slo` ok (slate 21 min, settle 49 min, **backup 1528 min**, model off) at 14:28 UTC |
| Unattended backup runs (`backup-daily`) | **0 ever** (resumed 04:17 UTC, after the 02:15 UTC slot) | 0; the first is due 2026-12-12 02:15 UTC, and a miss now shows (S-10) |
| Backup in `/api/health` | not shown | **shown and graded** (met within 26 h, look soon within 50 h), in the admin panel too |
| WCAG 2.5.8 target size at 375 px | not checked (S-01 counted 80 × 17 and 20 px controls, ignoring spacing) | **0 failures** on all 12 pages with the exceptions applied, checked in e2e (S-11) |
| `Permissions-Policy` header | missing | **sent** on pages and API (S-12) |
| Performance budgets enforced | none (B-39) | **main JS, CSS** in verify and CI; **`/api/slate`** in the smoke test (S-13) |
| Next-day slates per visit (tomorrow) | 465 kB raw, 16.3 kB gzip | **135 kB raw, 8.7 kB gzip** (`?tickets=count`, S-14) |
| Type check | `shared/`, `server/`, `scripts/` | **+ `src/lib`, `src/hooks`** (S-15) |

Open items in TECHNICAL_DEBT: B-12, B-10 and B-11 are blocked on the owner. P1: admin
two-step sign-in is optional, and there is a single Redis. P2: the type check skips `src/`,
logs only go to stdout. P3: B-39, B-38, B-35. ENTERPRISE_AUDIT's lowest scores: Operations 70,
Performance, UI/UX and Observability 72.

- [x] **S-01 ★ Research: where the app is weakest** (2026-12-11):
  `docs/research/SOLIDITY_AUDIT.md`.
  - **The app works today.** Two read-only sweeps (production and the local e2e build) found
    no errors. The weaknesses are in noticing failures.
  - **Findings, ranked:**
    1. A missed backup goes unseen, and none has run on its own yet. `/api/health` reads only
       the last 30 jobs, so a day-old backup never shows.
    2. Production faults are found by people.
    3. "View as table" is 17 px tall (WCAG 2.5.8).
    4. No Permissions-Policy header (OWASP).
    5. Performance budgets are not enforced.
    6. Tickets make up 68 % of every slate download.
    7. The type check skips `src/`.
  - Appended as S-10..S-15; S-02 covers finding 2.
  - **Sources:** WCAG 2.2 Understanding 2.5.8, the OWASP HTTP Headers Cheat Sheet, the Google
    SRE book ch. 4 and 6, and Playwright best practices. All checked 2026-12-11, except the
    SRE book (M-03).
- **Loop 7 complete (2026-12-11):** S-01, S-02 and S-10..S-15 are done; nothing is
  BLOCKED. verify, e2e (27/27) and `npm run smoke:prod` (25/25) are green. PRs #39–#47 are
  merged and each was deployed to production in its own iteration.
- **Needs the user (loop 7):**
  - ~~Correct Radnički 1923 v FK Partizan on production.~~ Done 2026-12-11 (see loop 5
    entry below).
  - ~~Decide whether to require two-step sign-in for admins.~~ Decided 2026-12-12: required,
    but **switched off for now**; the owner turns it on once the app is fully developed.
    - **Built:** `ADMIN_REQUIRE_MFA` (unset or 0: off; 1: on, needs `MFA_KEY`). On, an admin
      without two-step sign-in gets 403 `admin_mfa_required` from `/api/admin/*`, and the
      Admin page tells them to turn it on in Account settings. ADM-MFA-1 ✅.
    - **To switch it on later:** every admin turns on two-step sign-in first (Account menu →
      Two-step sign-in). Then set `ADMIN_REQUIRE_MFA=1` in `.env` and in the Vercel production
      environment, and redeploy.
  - ~~Approve a scheduled run of the production smoke test.~~ Done 2026-12-12 (S-02
    follow-up below).
- [x] **S-02 Production smoke test** (2026-12-11).
  - **Command:** `npm run smoke:prod`, defined in `playwright.smoke.config.mjs`, with the checks
    in `e2e/smoke.mjs`. Production unless `SMOKE_URL` says otherwise.
  - **What it checks,** read-only: 11 public pages at 1280 and 375 px, then `/api/health` and
    its SLO.
  - **Results:** 23/23 pass against production today, and the normal e2e run excludes it.
  - **Proof:** `e2e/smoke-faults.spec.mjs` injects each fault into a local server, and each is
    caught; a clean page passes.
  - S02-1, S02-2 ✅.
  - **Follow-up, 2026-12-12 (owner's request): a daily schedule.**
    - `.github/workflows/smoke-prod.yml` runs `npm run smoke:prod` every day at 04:00 UTC
      (06:00 SAST, after the midnight build, the settles and the 04:15 backup). It can also
      be started by hand. It is read-only: no secrets, a `contents: read` token. A failed
      run emails the repository's watchers and keeps its Playwright traces for 14 days.
    - **First run by hand found a real failure:** `/api/slate` for 12 Dec was 83,709 B
      gzipped (1,040,722 B raw), over the fixed 80,000 B cap. That was a busy day (496
      matches), not growth: 169 B gzip per match against 179 to 196 when the cap was set.
      The cap is now the larger of the floor and a per-match allowance (250 B gzip, 3,400 B
      raw per match; reason in `config/budgets.json`), so growth per match still fails
      (S13-3). After the fix the run passed 25/25.
    - S02-3, S13-3 ✅.
- [x] **S-10 Backup objective** (2026-12-11).
  - **What it measures:** `pipelineSlo` grades the last successful `cron:backup`: met within
    26 h, look soon within 50 h, missed after that.
  - **Where:** `/api/health` and the admin panel. It counts only where the Blob token is set,
    so it is on in production and off on the container route.
  - **Why a new store record:** `finishJob` now keeps `jobs:lastok:<type>`, read by
    `lastSuccessfulJob`, so a daily job outlives the 200-job list. Settlement uses it too.
  - **Production today:** the backup is "Met · 1424 min" (12:44 UTC). That is a successful
    `cron:backup` from about 13:00 UTC on 10 Dec, not run by the schedule (0 executions), most
    likely the first run by hand.
    - It turns "look soon" at about 15:00 UTC today, since it will then be more than 26 h old.
      It stays that way until the first scheduled run at 02:15 UTC on 12 Dec, which is about
      37 h, inside the 50 h limit.
    - That is the objective doing its job: the last backup really is more than a day old.
  - S10-1..3 ✅.
- [x] **S-11 Target size check** (2026-12-11).
  - **The check:** `e2e/target-size.mjs` measures WCAG 2.5.8 with its spacing and inline
    exceptions. The 375 px e2e project checks all 12 pages with it.
  - **Correction to S-01's finding 3:** measured properly, "View as table" (80 × 17) and the
    `/sources` links pass by spacing, on production and locally. Nothing needed fixing; the
    check guards against new crowded controls.
  - **Proof:** a control page shows the checker catches crowded targets. Switching off the
    spacing exception makes both tests fail.
  - S11-1, S11-2 ✅.
- [x] **S-12 Permissions-Policy** (2026-12-11).
  - **What it sends:** `camera=(), microphone=(), geolocation=(), payment=(), usb=()`, from
    `server/security-headers.mjs` and from `vercel.json` for the static pages. The parity test
    keeps the two equal.
  - **Tests:** e2e S-12 checks it in a browser. `npm run smoke:prod` checks the live headers:
    it failed on production before the deploy (header missing).
  - S12-1 ✅.
- [x] **S-13 Performance budgets (B-39)** (2026-12-11).
  - **Budgets:** `config/budgets.json`, each with its reason.

    | What | Budget | Measured today |
    |---|---|---|
    | Main JS | 358,000 B raw, 117,000 B gzip | 325,403 B and 106,034 B (+10 %) |
    | CSS | 70,600 B raw, 14,000 B gzip | 64,116 B and 12,725 B (+10 %) |
    | `/api/slate` | 80,000 B gzip, 1 MB raw | 58,149 B (297 matches) and 59,590 B (332) |

  - **The slate gets a cap, not +10 %:** its size follows the day's match count (170 to 345
    in December). The prompt asked for the e2e slate, but that is a fixture of about a dozen
    matches and cannot show growth, so the live one is measured instead.
  - **Where:** `npm run budget` runs in verify and CI after the build. The production smoke
    test checks the slate as sent over the network.
  - **Proof:** unit tests on files over budget. A cap of 50,000 B makes the smoke check fail
    (mutation).
  - S13-1, S13-2 ✅.
- [x] **S-14 Smaller next-day slates** (2026-12-11).
  - **What the measurement showed:** the slate is loaded once for all pages, and the Overview
    shows tickets, so a per-page ticket-free slate would not help.
  - **What was trimmed instead:** the next days' slates, loaded on every visit only for their
    matches and ticket counts. They now come from `/api/slate?date=…&tickets=count`, which is
    cached, gzipped and revalidated with its own ETag.
  - **Saving:** tomorrow's download went from 16.3 to 8.7 kB gzip, and the JSON to parse from
    465 to about 135 kB.
  - S14-1, S14-2 ✅.
- [x] **S-15 Type-check the UI's logic** (2026-12-11).
  - **Scope:** `tsconfig.json` now includes `src/lib` and `src/hooks`.
  - **What it found:** 19 errors on first run. All were option objects typed from their `{}`
    default (`signal`, `accept`, `todayISO`, the assistant hook's callbacks). JSDoc fixed them;
    none was a runtime bug.
  - **Proof:** a scratch file of wrong calls, including a misspelt `ticketcount`, failed with
    3 errors.
  - **Still unchecked:** the JSX components (TECHNICAL_DEBT P2).
  - S15-1 ✅.

## Loop 6: model on the site (PROMPT_MODEL.md)
Branch `loop/model-20261211-061039`. Items M-01, M-02, then M-10 onwards.

### Baseline (2026-12-11, before M-01; commit 00010db)
| Measure | Baseline | Now |
|---|---|---|
| Tests (vitest) | 1462 / 1462 (12 skipped) | **1646 / 1646** (12 skipped) |
| Coverage (statements) | 97.98 % | 97.74 % (gate 85 %) |
| `npm run e2e` | 20 / 20 | **21 / 21** (E2E-M13 added; E2E-06 extended) |
| Live matches with model probabilities (`probsSource: model`) | 0 of 276 (275 `unavailable`, 1 `market`) | 0 of 297 (296 `unavailable`, 1 `market`): the code is live, but there is no model file until the owner runs `history:load` and `model:fit` |
| Football fixtures in a football-data.co.uk league (5 local slates) | 58 of 505 (302 with no league; a rough count) | **38 of 505** (7.5 %), recounted with the real label table (M-10) |
| Pipeline objectives in `/api/health` | none | slate, settlement and model refit with targets (M-34); live: slate 30 min ✅, settle 57 min ✅, model off |
| `model:fit` test time (ridge fits) | — | 15 s and 13 s, down from 39 s and 51 s (M-33: 33 sweeps instead of ~910) |

- [x] **M-01 ★ Research: how to wire the model** (2026-12-11): `docs/research/MODEL_WIRING.md`.
  - **Recommendation:** fitted parameters in a committed `config/models/football-dc.json`
    (derived statistics only). Production reads it like `config/excluded-matches.json`, so
    there is no production data write and no approval line.
  - **Gate:** per division, verdict "model beats the market" and a fit ≤ 14 days old.
  - **Names:** a tested label → division table and team aliases; fail safe to no forecast.
  - **Reach:** only about 11 % of football fixtures are in covered leagues, mostly lower
    English divisions, so `history:load` should add EC, E2, E3 and I2.
  - Items M-10..M-14 added to PROMPT_MODEL.md.
  - Team spellings for football-data.co.uk are from memory, not checked: Claude may not
    fetch the site. M-14's report verifies them on the owner's files.
- [ ] **M-02 BLOCKED: O'Reilly Learning algorithms** (2026-12-11, `docs/research/OREILLY_ALGORITHMS.md`).
  - **robots.txt** allows Claude's agents on oreilly.com, and learning.oreilly.com has none.
  - **The learning platform's membership agreement forbids it:** automated retrieval ("Web
    spiders … strictly prohibited"), extracting content to develop software, and content "as
    input or a prompt to a machine learning or AI system" without written permission.
  - No browser was driven and no book content was read. See "Needs the user (loop 6)".
- [x] **M-03 Research: openly available books across fields** (2026-12-11, owner's request;
  `docs/research/BOOKS_RESEARCH.md`).
  - **Read** (each with its licence recorded):
    - Think Bayes 2, ch. 8; FPP3, ch. 5;
    - Koopman & Lit (2012), read directly: dynamic strengths beat static out of sample, DM
      −3.49; the bivariate γ gave no out-of-sample gain;
    - Wang et al., forecast combinations; Henzi & Ziegel, sequential e-values;
    - QuantEcon's Kalman filter lecture; Google SRE, ch. 4 and 6; Wilke, ch. 16.
  - **Unreadable:** BDA (403), CEPR DP17949 (403), and the tables of contents of ESL, MacKay
    and Murphy.
  - **Six changes ranked and appended** as M-30..M-35: a live e-value monitor, a model–market
    pool, a dynamic-strength challenger, a prior instead of abstaining, pipeline SLOs and
    frequency framing.
  - **Not recommended**, each with evidence: a bivariate-Poisson γ, estimated combination
    weights, and repeated fixed-sample tests.
- **Loop 6 complete (2026-12-11):** M-01, M-03, M-10..M-14 and M-30..M-35 are done; M-02 is
  BLOCKED by O'Reilly's terms. verify and e2e are green.
- **First real fit (2026-12-12).** The owner ran `npm run history:load`: 48 files, 16,388
  matches; 8 files failed (D1 2023–26, I1 2023/24 and SP2 2025–27 "fetch failed"; P1 2023/24
  HTTP 504).
  - **Found:** football-data.co.uk has no Pinnacle odds after 8 January 2026, and none in
    2026/27 files. The backtest judged only against Pinnacle closing odds, so every league
    scored 0 matches ("too few") and the model could never show.
    - **Fix:** where Pinnacle is missing, the de-margined market-average closing odds stand in,
      as ALGORITHMS_RESEARCH.md allows. Each verdict records how many of each it used
      (MOD-BM-1).
  - **Names:** three aliases added (MOD-NAMES-2); `model:names` went from 92 % to 100 % matched.
  - **Result:** the market beats the model in every league that can be judged: E1 (−4.4 %
    log-loss skill), E2 (−3.1 %), E3 (−3.0 %), EC (−3.4 %) and SP2 (−4.1 %). E0, F1, I1, I2,
    N1, P1, SC0 and SP1 have 100–152 test matches so far this season (200 needed). D1 was
    skipped: it had one season.
  - **Not shipped:** `config/models/football-dc.json`. It would show the model in no league.
    `/api/health` would also report a breach at once (SP2's fit ends 2025-06-01, its newer
    files having failed), and after 14 days without a refit in any case, so the daily smoke
    test would fail.
    - **To revisit:** once a league reaches 200 test matches (spring 2026/27), retry the failed
      files (`npm run history:load -- --div D1,I1,SP2,P1`), refit, and ship only if a league
      passes the gate and someone will refit weekly.
- **Needs the user (loop 6):** to put model probabilities on the site, run the weekly steps in
  docs/OPERATIONS.md ("Weekly model refit"):
  1. `npm run history:load` (Claude never fetches football-data.co.uk);
  2. `npm run model:names`;
  3. `npm run model:fit`;
  4. commit `config/models/football-dc.json` in a pull request.

  Only leagues whose backtest says the model, or its 50/50 blend, beats the closing market will
  show it.
- **Needs the user (loop 6), O'Reilly:** for O'Reilly material, either written permission from O'Reilly
  or the copyright holder to use it with an AI assistant, or a list of techniques you read
  about yourself (one line each, no quotes) for Claude to research from open sources.
- [x] **M-10 Names and divisions** (2026-12-11): `shared/models/fduk-names.mjs`.
  - **Functions:**
    - `divisionOf`: label → division, `cup` or null;
    - `matchTeam`: football-data.co.uk spellings via `FDUK_ALIASES` plus `sameTeam`; a name
      fitting none or two teams gives nothing;
    - `resolveFixture`: `{ ok, div, home, away }` or a reason.
  - **Checked against all 81 real league labels** in local Redis: no false mapping. Women's
    leagues ("Liga F"), other countries ("Algeria Ligue 1", "SOUTH AFRICA - PREMIERSHIP") and
    National League North/South map to nothing; cups, play-offs and European competitions to
    `cup`.
  - **Reach, recounted:** 38 of 505 distinct football fixtures (7.5 %) are in covered leagues:
    I2 10, EC 10, E1 5, SC0 5, E2 3, SP2 2, E0, P1 and T1 1 each. M-01's rough 58 was too
    high; MODEL_WIRING.md is corrected. 302 have no league and can be placed only by team.
  - `history:load` defaults now cover 14 leagues, adding EC, E2, E3, I2 and SP2.
  - M10-1..3 ✅. The football-data.co.uk spellings are still unverified until the owner's files
    exist (M-14).
- [x] **M-11 `npm run model:fit`** (2026-12-11): `scripts/model-fit.mjs`, `shared/models/dc-file.mjs`.
  - Per division with downloaded seasons: the A8 backtest (tune ξ, hold out the last season),
    then a final fit on the last `WINDOW_DAYS` (1100, shared with the backtest) with the tuned ξ.
  - Writes `config/models/football-dc.json`: fit date, ξ, teams, parameters (6 decimals) and
    the verdict with its `kind` (`verdictKind`: model / market / none / too_few) and numbers.
    Derived statistics only, credited to football-data.co.uk.
  - `validateModelFile` checks every field; an invalid file is never written (and M-12 will
    not use one). Divisions that can't be fitted are skipped with the reason.
  - No real file yet: it needs the owner's `npm run history:load` first.
  - M11-1, M11-2 ✅.
- [x] **M-12 Gate and dispatch** (2026-12-11): `scripts/lib/models/football-model.mjs`.
  - `loadFootballModel` reads `config/models/football-dc.json`. A missing, unreadable or
    invalid file gives null (with a warning when the file exists).
  - `footballModelForecast` opens the gate only when all of these hold:
    - the verdict kind is `model`;
    - the fit is 0–14 days old on the slate date;
    - both teams resolve (M-10).
    Otherwise it gives the reason.
  - `modelPredict(fix, sport, date, model)` dispatches football to it; other sports are
    unchanged. The fetch loads the file once per run.
  - **Slate:** a model forecast goes to `forecasts.model` and a new `modelInfo` (division, fit
    date, ξ, λ/μ, skill, source).
    - It becomes the headline `probs` only when no market price exists. It gives no tips.
    - The ingest report counts model forecasts.
  - No file, "market stays" or a stale fit leave every match unchanged. M12-1..3 ✅.
  - If production's bundle ever lacks the file, the model just stays off; M-14's runbook checks
    it.
- [x] **M-13 Labels and credit** (2026-12-11).
  - **Match panel:** the "BetPredict Model" panel shows the model's own probabilities, from
    `forecasts.model`, also when a market price leads the headline. A provenance line says:
    - the model is Dixon–Coles, fitted to {league} results up to {date};
    - it beat the closing market in the {season} backtest ({n} matches, log-loss skill);
    - Data: football-data.co.uk (linked).
  - **Consensus:** it takes the model's side from that forecast, but only when `modelInfo` is
    present, so old slates' stored numbers are never shown as the model.
  - **Sources page:** a new "Model data" panel credits football-data.co.uk and says only
    derived statistics are shown.
  - **e2e:** the server runs a fixture model file through the real loader and gate. E2E-M13
    covers the panel and the credit; 21/21 e2e pass.
  - M13-1, M13-2 and E2E-M13 ✅.
- [x] **M-14 Match-rate report and runbook** (2026-12-11): `npm run model:names`
  (`scripts/model-names.mjs`).
  - **What it reports**, from the last N days of stored slates:
    - fixtures by kind: covered, cups, other leagues, no league;
    - the share in covered leagues whose two teams both match, per division;
    - every unmatched name, most frequent first.
  - Teams come from the model file, or before the first fit from the newest downloaded season.
  - **Smoke run** on the local slates with the 3-team e2e fixture as the model: 505 fixtures,
    38 in covered leagues. "Coventry" and "Manchester United" were unmatched for E0, as
    expected, since the fixture has only 3 teams.
  - **Bundling:** `vercel.json` now bundles `config/**` into the API function
    (`includeFiles`), so production reads the model file without relying on file tracing.
  - **Runbook:** the owner's weekly refit steps are in docs/OPERATIONS.md, with the check that
    production read the file (the Data sources model row) and how to turn the model off.
  - M14-1 ✅.
- [x] **M-30 Live e-value monitor** (2026-12-11): `shared/models/evalue.mjs`,
  `scripts/lib/models/model-monitor.mjs`.
  - **The test:** Henzi & Ziegel e-values on model-minus-market Brier loss,
    `e_t = 1 + λ_t·d_t`.
    - λ comes from earlier matches only (the aGRAPA rule) and is capped at 0.45, so every
      e-value stays above 0.
    - H0 is that the model is at least as good. Reaching 20 rejects it at α = 5 %, at any
      stopping time.
  - **The fetch** builds the monitor from the stored slates' settled matches, only when a
    model file exists. Each division's count restarts with a new fit.
  - **The gate:** a tripped division turns off with the reason. If the monitor can't be read,
    the gate fails closed.
  - **Measured:** a 0.6 % false-alarm rate at the H0 boundary (bound 5 %). A flat model
    against a true market was caught in 93.5 % of runs, median 178 matches.
  - M30-1, M30-2 ✅.
- [x] **M-31 Model–market pool** (2026-12-11).
  - **Backtest:** `poolForecaster` (equal weights) is scored next to the model in
    `backtestDivision`, on the same matches, sharing one set of fits.
    - `npm run backtest` prints the blend's verdict.
    - `model:fit` stores it as `verdict.pool`.
  - **Gate:** where a division's own verdict isn't `model` but the blend's is, a match with a
    market price gets the blend as its model forecast.
    - It goes to `forecasts.model`, watched by M-30, and is labelled a 50/50 blend in the panel.
    - The market keeps the headline.
  - **Synthetic league, test-season log loss:**

    | Market noise | Model | Market | Blend |
    |---|---|---|---|
    | 0.4 | 1.0152 | 1.0179 | 1.0123 (beats both; not significant over one season) |
    | 0 | — | — | between the two |
    | 2.5 | — | — | between the two |

  - M31-1..4 ✅.
- [x] **M-32 Dynamic strengths challenger** (2026-12-11): `scripts/lib/models/dc-dynamic.mjs`.
  - **Why not updates between refits:** a team plays about once a week, so between weekly
    refits there is next to nothing to update with.
  - **What it is instead:** a score-driven filter over the whole window. The base rate, home
    advantage and ρ come from a ξ = 0 fit; after each match, attack and defence move by
    κ × the goal surprise.
  - **Tuning and adoption:** κ is tuned on earlier seasons like ξ. `model:fit` adopts the filter
    only if it beats the tuned static model with Diebold–Mariano p < 0.05. Then it publishes the
    filtered strengths, with the verdict from the filter's own test against the market. Each
    division records `dynamic: { adopted, κ, … }`.
  - **Synthetic league, test-season log loss:**

    | League | Dynamic (κ 0.02) | Static ξ 0 | Static ξ 0.002 | p | Adopted |
    |---|---|---|---|---|---|
    | One team's attack changes | 1.0141 | 1.0231 | 1.0167 | 0.30 | no |
    | Stable | 1.0240 | — | 1.0228 | — | no |

  - **Found on the way:** a filtered λ of 5.4 put the fitted ρ outside its admissible range.
    `clampRho` now applies at forecast time, in the filter and the gate. `scoreMatrix` still
    refuses an out-of-range ρ when fitting.
  - M32-1..3 ✅.
- [x] **M-33 Prior instead of abstaining** (2026-12-11): `dcForecaster({ sparse: 'prior' })`.
  - The fit uses a ridge of 2 toward the league average, so teams with few matches are shrunk
    instead of skipped.
  - A team with no match gets the newcomer prior: the mean strength of the sides new in the
    window's latest season (the promoted ones), else the league average.
  - It is now the default in `npm run backtest` and `model:fit`; `--sparse abstain` restores the
    old rule. The published fit uses the same ridge.
  - **Promotion league:** the 3 weakest sides return under new names each season. Test-season
    log loss:

    | Mode | Scored | Skipped | All scored | The 363 both scored |
    |---|---|---|---|---|
    | Abstain | 363 | 17 | 1.0510 | 1.0510 |
    | Prior | 380 | 0 | 1.0503 | 1.0480 (p 0.086) |

  - On the site, a team missing from the published fit still gets no forecast. Name matching
    can't tell a newcomer from a misspelling, so the prior applies only inside the backtest and
    the fit.
  - **Found and fixed:** `fitDC` with a ridge took about 910 coordinate sweeps against a
    1000-sweep cap, barely converging. The cause was a slow direction: the intercept against
    the mean strength. An exact re-centring step after each sweep brings it to 33 sweeps, about
    8× faster, with the same answers to 3e-10. Fits without a ridge are unchanged. The
    `model:fit` tests went from 39 s and 51 s to 15 s and 13 s; under full-suite load they had
    timed out.
  - M33-1, M33-2 ✅.
- [x] **M-34 Pipeline SLOs** (2026-12-11): `server/slo.mjs`.
  - **Targets:**

    | Objective | Met | Missed, look soon |
    |---|---|---|
    | Slate freshness (the slate's own build time) | ≤ 90 min | ≤ 4 h |
    | Settlement (last successful `cron:settle`) | ≤ 90 min | ≤ 4 h |
    | Model refit (newest fit date) | ≤ 10 days | ≤ 14 days |

    No model file is "off".
  - **Where:** `/api/health` (`slo`, cached 60 s; its status code stays about Redis) and the
    admin Data quality panel, with each status in words.
  - Thresholds and alerting are in docs/OPERATIONS.md.
  - M34-1..3 ✅.
- [x] **M-35 Frequency framing** (2026-12-11).
  - In the match panel's market and model sections, each probability bar now has ten marks
    coloured by outcome and the sentence "Out of 10 matches like this: Arsenal win 6, draw 2,
    Chelsea win 2." (Wilke §16.1).
  - The counts always add up to 10 (largest remainder). An outcome too small for a mark reads
    "under 1".
  - The marks are hidden from screen readers; the sentence carries the numbers.
  - M35-1, M35-2 ✅. 21/21 e2e pass, including 320 px.

## Loop 5: improvements (PROMPT_IMPROVE.md)
I-01 to I-24 are done. Open decisions are under "Needs the user (loop 5)".

### Baseline (2026-12-07, before I-01; commit 4fcab6b)
| Measure | Baseline | Now |
|---|---|---|
| Tests (vitest) | 1007 / 1007 | **1425 / 1425** (12 skipped: Redis integration) |
| Coverage (statements) | 98.44 % | 97.97 % (gate 85 %) |
| `npm run e2e` | 8 / 8 passed | **20 / 20** passed (I-07: +5 journeys; I-10: +2; later items +5) |
| Matches with an expert pick on today's slate | 25 of 255 (23 of 247 per PROMPT_IMPROVE) | **52 of 287** (I-04: +32 Statarea tips); 8 Dec: 65 → **92 of 345** (I-14: SoccerVital) |
| Football matches with statistics on today's slate | 5 rows, 4 fixtures (one listed twice): only those kicking off on the slate date | **18 of 18 covered** (I-05: previews kicking off up to 3 days ahead) |
| Settled matches counted, 31 days (`overall.n`) | 57 | **36** (I-01) |
| Matches counted, 31 days (`totalMatches`) | 787 | **610** (I-01) |
| Prediction-level graded tips (`predictions.overall.n`) | 228 | **144** (I-01) |
| Duplicate fixture listings across slates | 177 counted twice | 0 (counted once; `duplicates: 177`) |
| Tipped matches on today's slate with kick-off "TBD" | 24 of 25 | **1 of 25** (I-02) |
| Unsettled tipped matches, 4–7 Dec | 52 listings (25 + 12 + 15) | 38 fixtures: 19 listed by a result source (waiting), 17 with no result source, 2 not checked yet (kick-off after the window) (I-03) |
| Main JS chunk (`npm run build`) | 417.85 kB (gzip 131.89 kB) | **322.62 kB (gzip 105.34 kB)** (I-09 took it to 306.88 kB; later items added 15.7 kB) |
| Console errors, every page at 1280 and 375 px (26 loads) | a 401 on every load (signed-out session check) | **0**; no failed request, no sideways scrolling (I-10) |
| React duplicate-key warnings | Predictions (Hibernian v Rangers); Bet tracker 132 per load | **0** (I-05, I-10) |
| Same match twice in one published ticket (today) | 8 of 63 tickets | **0** (I-05) |
| `npm audit --omit=dev --audit-level=high` | 0 | 0 |
| Tipped football matches due, settled (local Redis, retained slates; I-24) | 111 of 301 (126 due with a kick-off: 72) | **260 of 306**; 58 of them via Statarea while it was on (now opt-in), so about 202 from the default sources |
| Daily tickets built at midnight | only when an hourly tick happened to land after midnight (drifting; none while the API was down) | **00:01 local every day** by the API; retry after 5 min; cron fallback 00:01 (I-11) |

### Items
- [x] **I-01 ★ Each fixture counts once** (IMP-01-1..8 ✅). `shared/identity.mjs`:
  `fixtureIdentities` (sport + home/away team keys + kick-off date; with no stated date, slates
  ≤ 3 days apart), preferred slate = kick-off date, else settled, else latest; `dedupeSlates`
  on read (stored history untouched). Used by `computeStats` (overall, bySource, bySport,
  byMarket, daily, predictions, scores, pending: so Results and source track records too),
  `summariseSlates` (`/api/dates`, `dates.json`, adds `duplicates`), `accumulatorStats` (tickets
  still graded on their own slate; a leg counts once per size). Real data: n 57 → 36,
  matches 787 → 610, tips 228 → 144. Two old tests reused "Arsenal v Chelsea" on adjacent days
  under different ids: given distinct teams.
- [x] **I-02 ★ Real kick-off times** (IMP-02-1..8 ✅). Sources that state the time, nothing
  guessed: (1) Sports Mole's article event header ("Dec 8, 2026 7.45pm"), UK time, converted
  Europe/London → UTC (`parseSportsMoleKickoff`, `zonedToUtc`); UK zone verified against
  football-data.org (Blackburn v Norwich 2026-12-08T19:45Z on both). robots.txt of
  sportsmole.co.uk re-read 2026-12-07: preview articles are not disallowed. (2) football-data.org
  `utcDate` from the `/matches?date=` call the statistics already make (no extra request) fills
  covered matches still without a time. Bug found: `mergeFootballExtras` dropped every kick-off
  field (IMP-02-8). UI: `matchStatus` uses the UTC instant when stated (a match tomorrow is not
  "awaiting" tonight); a later day shows as "8 Dec 19:45".
  - Live `npm run fetch` 2026-12-07: TBD on today's tipped matches 24 → 19 (football-data.org
    only) → **1** after the merge fix. The 1 left: OKC Thunder v Brooklyn Nets (Sportskeeda, no
    time stated; the article's slug says "mar-18-2025-26", an old preview: see bugs).
  - 16 of the 25 tipped "today" matches kick off 8–9 Dec, one (Estoril v Maritimo) on 4 Jan 2027
    per Sports Mole's own header.
  - Observed, not fixed (out of scope): Venezia v Sassuolo is listed twice on today's slate
    (bettingexpert "sassuolo-vs-venezia" card and the Sports Mole entry); published tickets keep
    the kick-off text they were built with.
- [x] **I-03 Settlement coverage is visible** (IMP-03-1..15 ✅). `shared/coverage.mjs`:
  settlement marks each unsettled tipped match with the source that lists it
  (`resultSource`); 48 h past kick-off an unlisted one is "No result source", not pending
  (board, `/api/dates`, `/api/stats`); per-competition table on Data sources, count and gaps in
  the admin data-quality panel. Bugs found and fixed on the way: football-data.org's `dateTo` is
  **exclusive** (verified: 9–9 Dec → 0 matches, 9–10 Dec → 14), so every settlement window had
  skipped its last day (IMP-03-14); "West Brom" / "Athletic Bilbao" never matched
  football-data.org's names (IMP-03-11). Live `npm run settle` after the fixes: 2 more matches
  settled.
  - **Real gaps, 4–7 Dec** (Data sources page, screenshots at 1280 and 375 px, 2026-12-07):
    Scottish Premiership 6, FA Cup 5, Turkish Süper Lig 2, basketball (Sportskeeda, competition
    not stated) 2, Club World Cup 1, Primeira Liga 1 (Sporting v Maritimo: not on
    football-data.org's list, probably a cup tie listed under the league); 2 not checked yet
    (Al Nassr v Al Wasl 27 Dec, Estoril v Maritimo 4 Jan). Listed and waiting: Championship 12,
    Serie A 3, Primera Division 2, Primeira Liga 1, Champions League 1.
  - **Free result sources checked (2026-12-07), none added:** LiveScore (robots.txt disallows
    `/api/`); ESPN's site API (undocumented, no robots.txt or terms granting use); BBC Sport
    (robots.txt allows `/sport/` for `*`, but its terms were not confirmed to permit reuse:
    not added); TheSportsDB (already used; free key returns a few events a day).
  - Console on the Data sources page: one 401 from the signed-out session check (not new; I-10).
- **Needs the user (I-03):** a result source for the gaps is a key decision, not taken here:
  `THE_ODDS_API_KEY` (scores for NBA/NCAA basketball), or a paid/registered football source
  (e.g. TheSportsDB's supporter key, API-Football's free registration) for the Scottish
  Premiership, FA Cup and Süper Lig. Until then those matches show "No result source".
- [x] **I-04 A bigger pool of real picks** (IMP-04-1..5 ✅). Added **Statarea** (`sa`):
  robots.txt `User-agent: * / Allow: /`, no AI crawler blocked; terms (`/help/terms`) restrict
  sharing *purchased* information only. One request a run (`/predictions/date/{date}`); only
  the published 1 / X / 2 tip is kept as a Match Result pick (no price, no confidence; its
  percentages are its own model and are not used; Double Chance and played matches skipped;
  no kick-off time, its zone is not stated). Live 2026-12-07: **32 tips; matches with an expert
  pick 25 → 52**, of which 27 had no other expert and 5 overlap with Sports Mole; all 32 picks
  resolve to an outcome. Bug found: a source's pick written with its own spelling ("Aris",
  "Man Utd") named no fixture team and was graded void; picks are now restated with the
  fixture's names (IMP-04-5).
  - **Checked and not added (2026-12-07):** Forebet, PredictZ (HTTP 403 to an automated
    client); WinDrawWin (403 on pages and terms); OLBG (robots.txt blocks ClaudeBot,
    anthropic-ai, GPTBot, CCBot); Vitibet (robots.txt blocks AI crawlers);
    footballpredictions.net and FreeSuperTips (robots.txt allows, but terms allow copying
    "only for personal, non-commercial use unless expressly agreed in writing").
  - **Needs the user (I-04):** whether BetPredict counts as personal, non-commercial use for
    footballpredictions.net / FreeSuperTips; `THE_ODDS_API_KEY` (bookmaker prices) remains the
    user's decision; nothing was signed up for.
- [x] **I-05 Statistics now that the key is set** (IMP-05-1..10 ✅). Live `npm run fetch`
  2026-12-07: **statistics on 4 → 18 football fixtures** (5 rows before: one listed twice), all 18 that football-data.org's free
  plan covers on the slate (12 Championship, 2 Serie A, 2 La Liga, 1 Primeira Liga, 1
  Champions League); every one has both league-table rows and both teams' last-5 form; the
  other 63 football matches show "Not available" with the reason. Manual check (fresh API +
  Vite, 2026-12-07): every one of the 18 panels opened from `?match=<id>` shows the table;
  screenshots at 1280 px (Blackburn v Norwich, Fiorentina v Cagliari, an uncovered match) and
  375 px (no sideways scroll; the table scrolls inside its box), kept out of the repo.
  Bugs fixed:
  - the day list was the slate date only, but previews are published days ahead: 14 of the
    18 covered matches kick off 8–9 Dec (4 on the 7th). Now one request for the date + 3 days.
  - form and head-to-head used `?status=FINISHED`, which returned 104 of the Championship's
    228 results (matchdays 1–11 almost missing, checked 2026-12-07); now the season list,
    keeping finished matches. Head-to-head still reads "No meeting yet this season" for all
    18: checked against the full list, none of these pairs has met this season.
  - **one fixture, two rows.** Hibernian v Rangers was on the slate twice with the same id
    (bettingexpert 21:00 UTC; Sports Mole and Statarea 20:00 UTC), a React duplicate-key error.
    Football listings of the same teams on the same date are now one match; added matches
    get a free id. Venezia v Sassuolo was on it twice under two ids: an earlier run had added
    it from Sports Mole, a later one joined those tips to bettingexpert's listing, and
    `carryForward` kept both. It now folds such a row into the match (old id kept in
    `formerIds`, so saved slips still grade it). 8 of today's 63 published tickets held
    Venezia v Sassuolo **twice**; the fetch now rebuilds tickets that hold a match twice or a
    match no longer on the slate (as for an excluded match). Live: football rows 85 → 81, no
    fixture twice, 63 tickets rebuilt with none needing it. The free AI model was rate-limited
    during the rebuild: 7 tickets got a written summary (11 before).
  - a fetch run dropped settlement's `resultSource` marks; now kept until the next settle.
  - Console: one page load shows only the known signed-out 401 on `/api/auth/me` (I-10).
    Loading 18 pages within a minute trips the API's 120 requests/min limit (429): expected.
- [x] **I-06 Open algorithm tests that need no download** (ALG-FIT-01..03, ALG-BT-01..02,
  IMP-06-1..3 ✅). New `scripts/lib/models/dixon-coles.mjs`: `fitDC` (time-weighted
  likelihood, Gauss–Seidel Newton steps, ρ by golden-section search on [−0.2, 0.2] with the
  rates held, ridge prior with per-team prior means, Σα = Σβ = 0), `dcRates`, `outcomeProbs`,
  and a seeded synthetic league. New `scripts/lib/backtest.mjs`: `walkForwardBacktest` (each
  match forecast from earlier results only; log loss, RPS, Brier, skill against the market,
  Diebold–Mariano; a forecast whose `asOf` is at or after kick-off, or missing, throws
  `LeakageError`). Results: fitted home advantage 0.242 / 0.240 / 0.227 on seeds 11–13 (true
  0.25; 40 seeds: mean 0.255, sd 0.032); ~25 ms per fit (37 sweeps); ξ 0 → 0.002 → 0.005
  moves a team whose attack jumped to 0.6 from 0.20 → 0.39 → 0.55. **Not done here, and
  why:** no real fit, ξ tuning, nightly job, Redis cache or `modelPredict` dispatch, and no
  `scripts/backtest.mjs` CLI: they need historical results and closing odds (A6), which wait
  on the user's football-data.co.uk decision. CLV is not reported (BetPredict never has a
  taken price). ρ is fitted after the rates (two-stage), not jointly.
- [x] **I-07 ★ End-to-end journeys** (E2E-08..12, IMP-07-1 ✅). `npm run e2e`: 8/8 before, no
  failures to fix; now **13/13** (fresh server). New `e2e/features.spec.mjs`: accumulator size
  picker (2–30, default 6) and ticket switcher, incl. a size without enough selections and a
  shared `?size=5&ticket=2` link (E2E-08); Results with yesterday's settled matches (E2E-09);
  the stale-slate notice with the browser clock two days ahead (E2E-10); the admin Refresh
  panel through a whole run (E2E-11). `e2e/mobile.spec.mjs` E2E-12 covers the same at 375 px
  without sideways scrolling. `e2e/server.mjs` now serves built tickets, yesterday's settled
  slate and a stand-in refresher (no child processes; its refresh limit lifted, since the
  server is reused between local runs). Noted for I-10: an empty state's title ("Not enough
  selections for 30 legs", "No settled matches for this day") is a paragraph, not a heading.
- [x] **I-08 SEC-06** (SEC-06, IMP-08-1..4 ✅). No change to the app was needed: nothing in
  `src/` sets raw HTML (no `dangerouslySetInnerHTML` or `innerHTML`), and the assistant's
  reply formatting (`toBlocks` / `toInline`) builds React elements from plain-text tokens, so
  React escapes every name and message. The tests pin it down on each place such text shows:
  the chat (question and reply, incl. bold, lists, citations), conversation titles, the
  builder's saved list, name field and compare tables, and the bet tracker; and on the server
  (stored and returned unchanged, as JSON with `nosniff` and a CSP without inline script).
- [x] **I-09 Speed** (IMP-09-1..2 ✅). Main chunk 421.89 kB (gzip 133.00) at the start of the
  iteration, 417.85 kB at the loop's baseline → **306.60 kB (gzip 100.87 kB)**, −27 %. Overview
  and Predictions (the pages most visits open) and the command palette stay in it; the other
  11 pages and the assistant panel load on demand (`React.lazy` + `Suspense`, the loading
  skeleton meanwhile): Builder 25.7 kB, Tracker 24.7, Assistant 16.7, Admin 14.4,
  Accumulators 12.4, Analytics 8.1, Sources 5.2, RG 4.2, Results 2.8, Insights 2.2, Sports
  2.1, Health 2.1. The charts are hand-written, so no chart library was in the chunk. To let
  them split, shared pieces moved out of the pages into their own modules (re-exported where
  they were): `useTrackedBets`, `accaToSlipLegs`, `ProviderStatus` / `providerRows`,
  `AssistantFocusContext`, `usePaletteShortcut`. Behaviour kept: the assistant mounts on first
  open and stays mounted (a conversation survives closing it), and its code is fetched when
  the browser is idle so opening it does not wait; the palette was tried lazy and put back,
  because keys typed right after Ctrl+K were lost while it loaded (`app.test.jsx` caught it).
  Tests: the UI setup waits up to 5 s in `findBy*` / `waitFor` (a lazy page's first import is
  compiled on the spot under vitest). `npm run e2e` 13/13; verify green.
- [x] **I-10 Definition-of-done sweep** (IMP-10-1..4 ✅), 2026-12-07, API + Vite restarted first.
  - **Manual smoke, every page at 1280 and 375 px** (13 pages × 2, signed out, Playwright on
    the dev servers, screenshots kept out of the repo): every page shows its heading; after
    the fixes below, **0 console errors, 0 failed requests, no sideways scrolling**.
    - Fixed: the signed-out session check logged a 401 on every load. New
      `GET /api/auth/session` (200, `{ user: null }` signed out) is the app's check; `/me`
      still answers 401 for API clients (IMP-10-1).
    - Fixed: the Bet tracker's BetPredict history keyed rows by date + size, so 6 tickets per
      size gave 132 duplicate-key warnings a load and six identical-looking rows; rows now
      key and show the ticket ("6 legs · ticket 2"), the expand button names it, the CSV has a
      Ticket column (IMP-10-2).
    - Fixed: on Performance the hit-rate tables ran 17 px past their panels at every width
      (`width: 100%` plus the panel's 18 px margins; column widths taken from the hidden head
      row, so the "n · won–lost · interval" cell overflowed). Now sized to the panel, widths
      from a `<colgroup>`, and the cell wraps between its parts (E2E-13, E2E-14).
    - Not an app fault: with Vite's dev build (React StrictMode doubles each request), loading
      13 pages a minute from scratch reaches the API's 120 requests/min; a production load
      makes 7 requests.
  - **Performance page:** Wilson 95% intervals sit next to every rate (headline, provider,
    sport, market) and "small n" marks fewer than 20. Log loss, RPS, Brier and skill against
    the market are in place but show "No scored forecasts yet", and that is true: none of the
    60 settled matches in the window has a forecast frozen before kick-off (32 had no
    probabilities at all, since there is no `THE_ODDS_API_KEY`; 28 had the retired placeholder
    model's, which is never scored). Real figures wait on the odds key (Needs the user).
  - **Secrets:** `.env` is ignored (`.gitignore:4`), never tracked and in no commit
    (`git log --all -- .env`: 0); each real key value from `.env` occurs in 0 tracked files,
    0 files in `dist/` and 0 commits (checked by value, never printed); key-shaped strings in
    the repo: only the test sentinel in `tests/server/secrets.test.mjs`; `grep -r OPENROUTER
    dist/`: nothing; `.env.example` has no values (IMP-10-3).
  - **No fake data:** no seeded randomness for displayed probabilities (`hashSeed` / `rnd()`
    absent from `scripts/lib/providers.mjs`); `Math.random` only makes local saved-slip ids;
    no lorem / sample / placeholder content in `src/`; matches without a stated time say TBD,
    without statistics "Not available" (IMP-10-4). `npm audit --omit=dev`: 0 vulnerabilities.
  - Left as is (noted): an empty state's title is a styled paragraph, not a heading (fixed in I-13).

- [x] **I-11 ★ Daily tickets, built at midnight and posted in the app** (IMP-11-1..8 ✅),
  user request 2026-12-08 ("in the app", "built midnight"). `server/auto-update.mjs`:
  `nextDailyBuild` (00:01 in `SLATE_TZ`); the updater's next wake is the interval cut short by
  tonight's 00:01 and, after a failed run, by `RETRY_MS` (5 min); that tick sees yesterday's
  slate, fetches, and the fetch builds and freezes the new date's tickets. `status()` (admin
  `GET /api/admin/refresh`) adds `dailyBuildTime` and `dailyBuildAt`; the admin Refresh line
  says "Next daily tickets built …". `TicketsPosted` on the Overview's accumulator panel and on
  Accumulators: "54 tickets posted 8 Dec, 00:00. New tickets are posted every day at midnight."
  `setup-cron.sh` defaults to 00:01 (not installed; the running API does it). Live: API
  restarted, next build 2026-12-08T22:01Z = 00:01 on 9 Dec SAST; today's 54 tickets were posted
  00:00:57 SAST. No external posting, no betting-site action.

### Loop 6 (user: "improve the app, with your own suggestions"), 2026-12-08
- [x] **I-12 AI summaries for tickets posted while the AI was rate-limited** (IMP-12-1..2 ✅).
  Found: today's 54 tickets were posted at 00:00:57 with no summaries (free model
  `rate_limited` for every size), and later runs kept the posted tickets without asking again,
  so the day's tickets never got one. Now a later run whose ticket report is `error` or
  `partial` asks again for the missing summaries only (`summariseAccumulators(..., {
  onlyMissing: true })`); tickets, legs and `builtAt` stay as posted, and the report gains
  `retriedAt`. With the hourly refresh this retries every hour until it succeeds. Live: one run
  filled 11 of 11 (ticket 1 of each size, `ACCA_AI_MAX`); status error → ok.
- [x] **I-13 Empty-state titles are headings** (IMP-13-1 ✅; noted in I-07 and I-10). The 22
  empty states ("No accumulator for this date", …) had a styled `<p>` title, so screen-reader
  users could not reach them by heading. `EmptyState` now renders an h2 under a page's h1 and
  an h3 inside a titled panel (a `HeadingLevel` context set by `Panel`); same look
  (`.state-title` margin reset). e2e 15/15.

### Loop 7 (user: "improve the app and also add predictions from soccervital.com"), 2026-12-08
- [x] **I-14 SoccerVital as a prediction source** (IMP-14-1..6 ✅). Checked first: robots.txt
  `User-Agent: * / Disallow: /thisgo/` (day pages allowed); terms (`/terms/`, 20/05/2021):
  "You agree not to reproduce, duplicate, copy, sell, resell or exploit any portion of the
  Service". Asked the user: **"Build it and turn it on"** (personal use; recorded in the
  registry's `terms`). `parseSoccerVital` / `scrapeSoccerVital` (`sv`): the day page
  `/soccer-games/?date=DD-MM-YYYY` is a UTC day with UTC kick-offs (UEFA's 21:00 CET slot shows
  20:00, the Championship's 19:45 GMT 19:45); both UTC days overlapping the local slate date
  are read, a page that answers with another date is ignored, matches already kicked off are
  skipped (a tip first seen after kick-off is not a prediction). Kept: 1 / X / 2 → Match
  Result, O/U → Total Goals Over/Under 2.5, predicted score → Correct Score; not kept: its
  odds (whose prices is not stated) and Double Chance (1X, X2: not graded). Live: 62 matches
  with SoccerVital tips; matches with an expert pick on today's slate 65 → **92** (35 of the 62
  also had another expert); 47 of 47 kick-offs that meet another source's agree.
- [x] **I-15 Each tip links to its own source; SoccerVital settles what the APIs miss**
  (IMP-15-1..4 ✅). Found while checking I-14 live: on a match several sources cover, every
  tip carried the *first* source's page (a SoccerVital tip linked to Statarea's), so the
  "source" link was wrong. `mergeFootballExtras` now stamps each tip with its own entry's
  link; live after one fetch: 176 of 176 SoccerVital tips link to their own match page.
  Then `scripts/lib/soccervital-results.mjs`: SoccerVital match pages state the final score
  with "FT" ("6 - 1"/"FT", Sevilla v Malaga, 7 Dec); settlement reads the page of an
  unsettled football match with a SoccerVital tip from 2 h 15 min after kick-off, at most 40
  pages a run, one at a time; no "FT" (not started, HT, AET) settles nothing. This covers
  competitions football-data.org's free plan lacks (I-03's "no result source"). Not yet seen
  live: today's first SoccerVital match kicks off 11:30 UTC; the API's hourly settle picks it up.
- [x] **I-16 SoccerVital counts in settlement coverage** (IMP-16-1 ✅). After I-15 a football
  match football-data.org does not list but that has a SoccerVital match page can be settled,
  yet coverage still marked it "no result source". `markResultSources` now marks it
  `provider: 'SoccerVital'` (also when football-data.org was unreachable); the Data sources
  wording names SoccerVital. Live after one settle: 8 Dec tipped matches marked SoccerVital
  47, football-data.org 20, none 23 (before: 70 had no source). e2e 15/15.

### Loop 8 (user: "add predictions from sportskeeda.com/football/barcelona-vs-manchester-city-prediction-betting-tips-december-8th-2026"), 2026-12-08
- [x] **I-17 Sportskeeda football articles are found again, in their current format**
  (IMP-17-1..4 ✅). Sportskeeda was already a source, but the named article never reached
  the slate: (1) the `/football` landing page no longer links prediction articles (0 on
  8 Dec), so only 2 were found; now the news sitemap (named in robots.txt; 38 football
  prediction articles, 17 for 8 Dec) and the predictions tag page (`/football/prediction`)
  are read too, any one answering is enough, one failed article is skipped; (2) tip lines
  changed to "Tip 1 - Result: Barcelona to win" / "Tip 2 - Goals - Over/Under 2.5 - Over 2.5
  goals" (both formats now read; the JSON-LD copy in a script is ignored), and the scoreline
  is "<strong>Prediction</strong>: Barcelona 2-1 Manchester City" (read with tags removed).
  Live: Sportskeeda football verdicts 1 → **38**; matches with an expert pick 92 → **109**;
  Barcelona v Manchester City has Match Result Barcelona, Over 2.5, BTTS Yes, 2-1, each linking
  to the article. The open Sportskeeda question (it blocks named AI crawlers; BetPredict
  fetches as a generic client) still stands under Needs the user.

### Loop 9 (user: "add predictions from sportsmole.co.uk/football/barcelona/champions-league/preview/barcelona-vs-man-city-…_610623.html"), 2026-12-08
- [x] **I-18 Sports Mole previews under a competition path** (IMP-18-1..2 ✅). Sports Mole
  was already a source, but its link pattern took only `/football/<club>/preview/…`; on 8 Dec
  24 of the 42 previews on the index (every Champions League one, the named article included)
  sit under `/football/<club>/<competition>/preview/…` and were skipped. `sportsMoleLinks`
  takes both forms (robots.txt allows them), up to 60; one failed preview is skipped.
  Live: Sports Mole verdicts 18 → **41**; matches with an expert pick 109 → **119**;
  Barcelona v Man City: "We say: Barcelona 3-2 Manchester City" → Match Result Barcelona,
  3-2, Over 2.5, BTTS Yes, kick-off 20:00 UTC, Champions League, linking to the article; the
  match now carries tips from all four expert sources (Statarea, Sportskeeda, Sports Mole,
  SoccerVital).

### User request 2026-12-08 14:39: "remove all of yesterday's games … predictions from today across all sources, all settled games should not be there"
- [x] **I-24 ★ More settled results** (owner, 2026-12-11; PROMPT_IMPROVE.md P4). Done
  2026-12-11, slices 1–9 below.
  - **Before and after** (local Redis; tipped football matches whose day or kick-off is
    over, each fixture once; `npm run settle` between measures):

    | | due | settled | listed, waiting | no source |
    |---|---|---|---|---|
    | before (slice 2 measure, 2026-12-10 22:30 UTC) | 301 | **111** | 113 | 77 |
    | after slice 2 (SoccerVital, no kick-off) | 301 | 153 | 74 | 74 |
    | after slice 3 (Statarea; opt-in since slice 6) | 301 | 211 | 48 | 42 |
    | after slice 7 (OpenLigaDB) | 306 | 228 | 43 | 35 |
    | **now** (slice 8 run: 36 more SoccerVital pages came due) | 306 | **260** | 11 | 35 |

    - Statarea added 58; with it off by default, the default sources give about 202.
    - New results record their source (slice 8). Results settled by run: SoccerVital
      45 + 36, Statarea 71 + 1, OpenLigaDB 23.
    - Wrong scores found and fixed: TheSportsDB in-play scores (slice 4), and 2 results
      un-settled locally (slice 5). The production one waits for the owner.
  - [x] **Slice 9: the remaining groups, sources checked and rejected** (iteration 9,
    2026-12-11). The 35 "no source" are the A-League (Sportskeeda and Sports Mole tips),
    the Scottish Premiership, the FA Cup and other cup ties, and League One.
    - **openfootball/football.json** (CC0, GitHub): the 2026-27 folder has only 8 top
      divisions (de.1, en.1, en.2, es.1, fr.1, it.1, nl.1, pt.1). None is uncovered, and the
      newest score (en.1, pt.1) is from 2026-09-20. Rejected: no coverage, stale.
    - **ESPN** (site.api.espn.com): robots.txt on espn.com has `Disallow: /` for
      `anthropic-ai`, `GPTBot`, `ChatGPT-User`, `CCBot` …, and the API host answers 403.
      Rejected.
    - **SPFL** (spfl.co.uk, Scottish Premiership): robots.txt allows all, but the terms
      allow only "private and personal use". "Any other reproduction, modification or
      republication … without the prior written consent … is strictly forbidden", and they
      claim database rights. Rejected: the app shows scores publicly.
    - **A-Leagues** (aleagues.com.au): the terms forbid using the content "in any way for
      any public or commercial purpose". Rejected.
    - **EFL** (efl.com, League One): no robots.txt; the site is a script-rendered app with
      no documented data feed. Not used.
    - **What would cover them**, a key or sign-up, so owner only: a TheSportsDB supporter key
      or API-Football (already under "Needs the user").
  - [x] **Slice 1, measure** (2026-12-11, loop `loop/improve-20261210-222618`, iteration 1).
    - **Method:** `npm run settle` against local Redis first. It collected 123 final scores
      (football-data.org 108, TheSportsDB 15, odds-api 0: no key) and settled 0 new
      matches. Then `settlementCoverage` over the retained slates (4, 5, 8, 9 and 10 Dec),
      counting matches whose kick-off was more than 2.5 h ago.
    - **Baseline:** 126 tipped matches past kick-off, all football (no other sport had a
      tip):

      | settled | listed, no score yet | no result source | unchecked |
      |---|---|---|---|
      | **72** | 45 | 9 | 0 |

      - **Listed:** all 45 are listed by **SoccerVital** (37 on the 10 Dec slate, 5 on
        9 Dec, 3 on 8 Dec).
      - **No source:** Europa League 4, Conference League 2, "Champions League" 2 (a name
        variant; "UEFA Champions League" settled 16 of 16), League One 1.
      - **Production** showed only 1 settled on 10 Dec. Its Redis only started that day,
        and its schedules are paused.
    - **Cause of the biggest gap:** `soccerVitalFinals` skips every match with no
      `kickoffUtc` (`if (m.result || !m.kickoffUtc) continue`), and many SoccerVital tips
      carry none. So their match pages were never read, days after full time.
      - Checked by hand: the 8 Dec page for AEK Athens v Galatasaray states "3 - 3 / FT",
        and `parseSoccerVitalFinal` reads it (`{hg:3, ag:3}`). The parser is fine.
      - Not counted in the baseline above, because these matches have no kick-off to
        compare; the slice 2 measurement will include them.
  - [x] **Slice 2: SoccerVital pages for matches with no kick-off** (IMP-24-1..3 ✅;
    iteration 2).
    - **Rule:** a match with no `kickoffUtc` is read once its slate's local day is over, for
      `SV_NO_KICKOFF_DAYS` = 3 days. The parser still needs "FT", so a page that is not
      final settles nothing. IMP-15-3 now expects that page to be read.
    - **Second cause, found on the first real run:** settle visits slates newest first, and
      the 10 Dec pages (evening matches just over, not yet final) used up the whole 40-page
      budget. The older pages, which were final, were never reached. Settle now reads
      SoccerVital pages oldest slate first (IMP-24-3) and collects every score before
      grading any slate.
    - **Real data, local Redis.** The measure is the same as slice 1, but now also counts
      tipped matches with no kick-off whose slate day is over:

      | | due | settled | listed | no source |
      |---|---|---|---|---|
      | before | 301 | **111** | 113 | 77 |
      | after 3 `npm run settle` runs | 301 | **153** (+42) | 74 | 74 |

      - Runs 1 and 2 read pages that gave 37 and 5 finals, settling 40 and 5 listings
        (one score can settle a fixture on two slates).
      - Run 3 settled nothing new.
      - **Spot check:** 6 pages fetched by hand from 8 Dec (AEK Athens 3–3 Galatasaray,
        Al Gharafa 1–3 Al Nassr, Accrington 0–3 Tranmere, …) gave exactly the stored scores.
      - The 74 still listed are mostly 10 Dec pages that are not final yet; hourly settle
        picks them up.
  - [x] **Slice 3: Statarea date pages as a result source** (IMP-24-4..8 ✅; iteration 3).
    - **The gap:** after slice 2, 92 distinct due fixtures had no result source. Their tips
      came from Statarea 36, Sportskeeda 36 and Sports Mole 24. Competitions included the
      A-League, Europa League, Conference League, Scottish Premiership, FA Cup, National
      League South, Egypt and Georgia.
    - **Source checked 2026-12-11:** Statarea, already a tip source (I-04).
      - robots.txt is `User-agent: * Allow: /`. The terms only forbid sharing or reproducing
        *purchased* information; nothing on automated access.
      - Its past date page shows the score ("3:3") of every match it tipped: 75 of 75 on
        8 Dec.
      - The page has **no status**. It does not say whether extra time was played, and the
        match-info page has none either.
    - **Rules, from those facts:**
      - a page is read only once the slate's local day is over, for 3 days, one request per
        date;
      - only an `N:N` score is taken, so a postponed match settles nothing;
      - competitions where a tie can go to extra time (cup, knockout, play-off, trophy …;
        `EXTRA_TIME_POSSIBLE`) are skipped, in settlement and in coverage.
    - **Real data, local Redis:**

      | | due | settled | listed | no source |
      |---|---|---|---|---|
      | before | 301 | **153** | 74 | 74 |
      | after 1 `npm run settle` | 301 | **211** (+58) | 48 | 42 |

      - Statarea gave 139 scores and settled 71 listings.
      - **Cross-check:** of 100 matches that already held a score from another source,
        Statarea agrees on **99**.
      - **The 1 difference** is Radnički 1923 v FK Partizan (10 Dec). It was stored as 1–2,
        Statarea says 1–3, and production had graded it 0–0 at 12:35 UTC. TheSportsDB still
        lists it as status `2H` (second half) at 1–2, with kick-off at 12:00 UTC. So the
        stored scores were **in-play scores from TheSportsDB taken as final** (bug: slice 4).
    - **Remaining no source (42 rows; 57 distinct fixtures):** Sportskeeda- and Sports
      Mole-only tips (A-League, Europa and Conference League under their own names) and cup
      ties where extra time is possible.
    - **Bug found and fixed, e2e (iteration 3):** E2E-10 failed every night from 22:00
      UTC. `e2e/server.mjs` dated its fixture slates by UTC, but the app's "today" is the
      browser's local date, so in Johannesburg the app found no slate for today before the
      test moved the clock. It failed the same way with this iteration's change set aside.
      Fixtures are now dated with the same local-date helper the upcoming slates already
      used, and `mobile.spec` takes `YESTERDAY` from the server. `npm run e2e` 20/20 at
      00:30 local.
  - [x] **Slice 4, bug: TheSportsDB in-play scores taken as final** (IMP-24-9 ✅;
    iteration 4).
    - **Cause:** `collectResults` took every `eventsday` event's score whatever its
      `strStatus`. The free feed keeps in-play events and can leave a match at `2H` for good.
      On 9 and 10 Dec it held `FT` 2 and `2H` 1 each day.
    - **Fix:** a TheSportsDB score is taken only with `strStatus` `FT`. `1H`, `2H`, `HT`,
      `NS`, `AET`, `PEN` and a missing status are rejected (AET and PEN are not the
      90-minute score).
    - **Pipeline fixtures:** the three in `tests/scripts/pipeline.test.mjs` now carry
      `strStatus: 'FT'`, as the real feed always does.
    - **Wrong results already stored:** TheSportsDB was asked again for every retained date
      (4, 5, 8, 9, 10 Dec). Only two non-final events exist, and both match a stored result:
      - **Radnički 1923 v FK Partizan, 10 Dec:** stored 1–2 here and 0–0 on production
        (graded at 12:35 UTC, with kick-off at 12:00 UTC). TheSportsDB: `2H` 1–2. Statarea,
        read after the day was over: **1–3**.
      - **Renofa Yamaguchi v Roasso Kumamoto, 9 Dec (J3 League):** stored 1–0, settled
        09:21 UTC. TheSportsDB still has `2H` 3–1. Statarea's row has **no score**, so the
        match is probably not completed. The only source that could have given 1–0 is
        TheSportsDB (J3 is not on football-data.org's free plan and there is no SoccerVital
        page).
    - Settle never overwrites a result, so both stay wrong until corrected (slice 5).
  - [x] **Slice 8: each result records its score source** (IMP-24-22..24 ✅; iteration 8).
    - **Why:** "Done when" asks that Results show the new sources. Nothing recorded which
      source gave a score, and that is why the in-play TheSportsDB scores (slice 4) took
      cross-checking to find.
    - **Change:** `addResult` and `put` take a `source`, and `lookup` returns it (also
      reversed, and by name variant). `settleMatch` stores it as `result.source`.
      - The sources are The Odds API, Manual override, football-data.org, TheSportsDB,
        OpenLigaDB, SoccerVital and Statarea.
      - A score with no source records none.
    - **Results page:** a new "Score from" column. Results settled before this show "Not
      recorded"; their source was never kept and is not guessed.
    - **Real data, local Redis:** one `npm run settle` newly settled 36 matches, all from
      SoccerVital pages that had come due, each with `source: 'SoccerVital'`. The 272
      older results show "Not recorded".
  - [x] **Slice 7: OpenLigaDB as a result source** (IMP-24-15..21 ✅; iteration 7).
    - **Checked 2026-12-11:**
      - **Licence** (`/lizenz`): ODbL 1.0, free including commercial use, with the
        attribution "Daten von OpenLigaDB (www.openligadb.de), lizenziert unter ODbL 1.0".
        It is shown on the Data sources page.
      - **API terms** (`/nutzungsbedingungen`): fair use. That means a few requests a day
        outside live matches, backing off on 429 and 5xx, and an identifying User-Agent.
        Ours is `BetPredict/1.0 (+https://betpredict-xi.vercel.app)`; the app URL is the
        contact, never the owner's email. The data is user-entered without editorial review.
      - **robots.txt:** `www.openligadb.de` disallows admin and page paths only; the API host
        has none. No key and no sign-up.
    - **Coverage:** of 854 leagues, the uncovered groups match its community-maintained
      2026/27 `ucl`, `uel2026` and `uecl2026`. On 10 Dec every match there was
      `matchIsFinished` with an `Endergebnis`, and the 17 Dec matches were not.
    - **Rules:**
      - a match must be marked finished, from a matchday ("N. Spieltag") group, with an
        `Endergebnis` result;
      - none of its result names may mention extra time or penalties;
      - it must be at least 105 minutes past kick-off;
      - it is dated by its local kick-off date;
      - one request per league per settle run.
    - **Names:** German place names become English (Prag→Prague, Roter Stern→Red Star …).
      Two slate spellings were added to `TEAM_ALIASES`: `Union Sg` and `B Leverkusen`.
    - **Real data, local Redis**, one `npm run settle`:
      - OpenLigaDB gave 304 scores.
      - Settled tipped matches went **211 → 228** of 306 (+17 fixtures; 23 listings), and no
        source went 43 → 35.
      - **Cross-check:** 34 matches already settled from other sources are also in
        OpenLigaDB; **34 agree, 0 differ**.
      - Remaining no source (42 fixtures): Sportskeeda- and Sports Mole-only A-League
        matches, the Scottish Premiership, the FA Cup and other cup ties, and League One.
  - [x] **Slice 6: Statarea results made opt-in** (IMP-24-14 ✅; iteration 6).
    - **Why:** the I-24 rule says a score is used only with "a finished status". I checked
      every result cell on Statarea's pages for 4, 5, 8, 9 and 10 Dec. There are only two
      shapes: a score `N:N` (153 rows) or no result at all (92 rows). No status is stated,
      so an abandoned match would show its score at abandonment.
      - Slice 3 used "the day is over" as a stand-in for a finished status; it should have
        been flagged then.
      - The 99/100 agreement does not override a rule the owner wrote.
    - **Change:** Statarea results run only with `STATAREA_RESULTS=1`, and are off by
      default. When off, settle fetches no Statarea page and coverage does not count
      Statarea as a source. The setting is documented in `.env.example` and the README.
    - **Effect:** without the setting, the slice-3 gain (+58 settled locally) does not
      happen on new runs. The 71 listings already settled from Statarea stay in local Redis
      only (production never ran it: its schedules are paused). The owner decides; see
      "Needs the user".
  - [x] **Slice 5: un-settle a wrongly graded match** (IMP-24-10..13 ✅; iteration 5).
    - **What it does:** `npm run unsettle -- --date D --home H --away A --reason R
      [--apply]` (`scripts/unsettle.mjs`). On every retained slate it moves the fixture's
      `result` into an audit list `resultRemoved` (score, status, settledAt, removedAt,
      reason). It also clears the grade on mixed-ticket legs that copied it. Accumulators
      are graded from the match, so they follow.
    - **Matching:** each team name given must be whole words of the stored name, with
      accents ignored. The kick-off date (or the slate date) must equal `--date`. So
      "Radnicki Nis" never hits "Radnički 1923".
    - **Safety:** a dry run without `--apply`.
    - **Real data, local Redis:**
      - The dry run found exactly 1 match each: Radnički v Partizan (+1 leg) and Renofa v
        Roasso (+7 legs).
      - After `--apply` and `npm run settle`:
        - Radnički 1923 v FK Partizan is settled again at **1–3 (won)** from Statarea's
          final.
        - Renofa v Roasso is **pending**, since no source has a final for it.
      - The removed scores are kept in `resultRemoved`.
    - **Production:** still graded 0–0, because no write was made there. It needs the
      owner's approval line and a backup first (see "Needs the user").
- [x] **I-23 Mixed tickets get their own track record; the day switch fits a phone** (IMP-23-1 ✅).
  - `accumulatorStats(…, { tickets })`; `/api/stats` and `stats.json` add `mixedAccumulators`
    (mixed batches, legs identified by their own day). The daily record is unchanged; the
    Mixed view shows "Mixed track record".
  - Found at 375 px on the live app: the 4-button day switch was 515 px inside 326 px, so
    the day after and **Mixed** were hidden behind a sideways scroll with no scrollbar. Now a
    2 × 2 grid on phones (the size/ticket pickers' rule); measured: 4 buttons visible, 44 px
    tall, page 360/360 px wide.
  - `npm run e2e` 15/15 (its fixture has no upcoming days, so the switch was checked by hand).
- [x] **I-22 Live data integrity after the first midnight build with I-20/I-21** (IMP-22-1..4 ✅).
  Found on the 9 Dec data (07:38 SAST), all fixed:
  - **8 Dec's mixed batch on 9 Dec's slate**: `nextDaySlate` copied today's `mixed` into
    tomorrow's slate. Now stripped; `carryForward` keeps only batches whose id starts with the
    slate's date (removed the stray batch from the live 9 Dec slate on the next fetch).
  - **Batch churn** (5 batches in 7 h; 6-11 games came and went each hour): a later batch now
    needs a day not in the last batch, or new games ≥ max(3, 15 % of its pool).
  - **Undated bettingexpert fixtures** (323 of 380 on 9 Dec; 222 of 8 Dec's games were 9 Dec's):
    the list's `<h4>` date headings now date each game (times are UTC: equal to the schema
    startDate, checked on 3 games). Real pages 2026-12-09: basketball 30/30, football 30/30,
    ice hockey 30/30 dated (4 on 10 Dec). Live fetch: 130 games left 9 Dec for their own days;
    undated 323 → 109 (sources that state no time). Today's 66 tickets kept: every leg still
    resolves (834 legs, 0 missing).
  - Mixed legs whose game moves to another day's slate are graded from wherever it is.
  - Not repaired: 8 Dec's history still lists 9 Dec games undated (counted once by I-01's
    dedupe; its tickets are history).
- [x] **I-21 Mixed tickets over today, tomorrow and the day after** (IMP-21-1..5 ✅). User,
  2026-12-08: "mix the accumulators with today, tomorrow and the day after tomorrow into multiple
  accumulators; if the predictions are there add them already, and add new ones when the day
  gets there".
  - The fetch now also saves the **day after tomorrow** (unindexed, provisional tickets, like
    I-20); static fallbacks move to `public/data/upcoming/<date>.json` (old ones pruned).
  - `shared/mixed.mjs`: `addMixedBatch` builds a batch (3 tickets per size) from the open,
    not-started games of the three days; `buildAccumulators(…, { mixBy: 'date' })` caps today
    at two-thirds of the legs the way sports are capped. Batches are stored on today's slate
    (`mixed.batches`), carried forward and **never changed**; a new batch is added when at least
    3 games are new since the last one (at most 6 a day). A batch needs games on two days.
  - Settlement: `stampMixedResults` writes the leg's grade from its own day's slate
    (`leg.result`); `gradeLeg` uses it for legs not on the ticket's slate.
  - UI: the day switch shows Today · Tomorrow · the day after · **Mixed**; Mixed has a batch
    picker, the days and posting time, and dated kick-offs for later days' legs; Open in builder
    / Track as placed find each leg in its own day's slate.
  - Live 2026-12-08 15:29: 9 Dec 16 games, 10 Dec 10 games; mixed batch 1, 33 tickets from 117
    games. Today supplies most legs (strongest first); 10 Dec appears in the 16+ leg tickets
    and the 2-leg ticket. Mixed tickets are not yet in the Track record table.
- [x] **I-20 Today and Tomorrow sections** (IMP-20-1..6 ✅). User, 2026-12-08: "there should be
  a section for predictions generated, e.g. today and tomorrow, once it generated new bets".
  - Games a preview dates **tomorrow** (dropped from today's slate by I-19) now make tomorrow's
    slate (`nextDaySlate`), merged with what earlier runs stored for it. It is saved with
    `saveSlate(date, slate, { index: false })`: readable by date, but not in the dated index, so
    stats, settlement, the auto-update and the midnight build still treat today as newest. Also
    written to `public/data/upcoming.json` (static fallback).
  - Its tickets are **provisional** (`accumulatorsMeta.provisional`, built with `now`, no AI
    summaries) and rebuilt on every run; `carryForward` never keeps provisional tickets, so the
    00:01 build posts the final ones for the day (memory: daily tickets at midnight).
  - UI: `DaySwitch` ("Today · Tomorrow n") on Predictions and Accumulators; Tomorrow is off until
    its slate exists; the ticket note says the tickets are provisional and when the final ones come.
  - Live `npm run fetch` 2026-12-08 15:17: today 360 games (28 dated other days left it);
    tomorrow 16 games (football 15, ice hockey 1), 42 provisional tickets. Checked in the
    browser (static snapshot; the API was not running).
- [x] **I-19 Today's games only; yesterday's slate deleted; tickets never hold a started game**
  (IMP-19-1..4 ✅). Asked first; the user chose **delete the 7 Dec slate** and **only today,
  not finished**. Done:
  - 7 Dec slate (346 games) deleted from Redis (key and index); backup kept at
    `logs/backup-slate-2026-12-07.json` (git-ignored). Its results and tickets no longer count
    in Results or the hit rates. Retained: 8, 5, 4 Dec.
  - `dropOtherDayMatches` (fetch): a game whose stated kick-off is on another *local* day leaves
    the slate (previews published ahead put 25–28 there: 9 Dec to 4 Jan); undated games stay.
    50 of the 54 tickets posted at midnight had such a leg (17 legs on 4 Jan); they were
    rebuilt from today's games.
  - `buildAccumulators(…, { now })`: found on the first rebuild, 22 legs were games that had
    kicked off at 10:00 UTC; a game that has started is now never a leg (the midnight build is
    unaffected). Live after the rebuild (14:56 SAST): 66 tickets, 834 legs, 0 started, 0 on
    another day; 11 AI summaries. Undated legs (no stated time) cannot be checked.
  - `visibleMatches`: on today's slate finished games are left out of every page except
    Results; other days' slates are shown whole.
  - Live refresh across all sources: SoccerVital 58, Statarea 53, Sportskeeda 35 football +
    2 basketball, Sports Mole 43; today's slate 359 games (67 dated today, 292 undated
    bettingexpert fixtures), 96 with an expert pick, 0 settled.

### Needs the user (loop 5)
- `THE_ODDS_API_KEY` (The Odds API): bookmaker prices, so market probabilities can be frozen
  and scored on Performance (log loss, RPS, Brier, skill), and basketball/cricket results.
- A result source for the competitions football-data.org's free plan lacks (Scottish
  Premiership, FA Cup, Süper Lig, …; I-03): e.g. TheSportsDB supporter key or API-Football.
  I-24 checked the free ones (openfootball, ESPN, SPFL, A-Leagues, EFL) and none qualifies.
- football-data.co.uk (A6): **decided 2026-12-11.** The owner chose "app downloads, honest
  name": BetPredict's own job may download the CSVs as `BetPredict/1.0`, obeying robots.txt,
  once a day per file, keeping the raw files private. Claude does not fetch the site itself.
- footballpredictions.net / FreeSuperTips: terms allow personal, non-commercial use only (I-04).
- The Sportskeeda AI-crawler question (earlier loops).
- **Statarea as a result source (I-24 slice 6): decided 2026-12-12, enabled.** The owner
  chose `STATAREA_RESULTS=1`. It is set in the local `.env` and in the Vercel production
  environment (production redeployed). The first local settle run with it on: Statarea gave
  72 final scores, and 4 more matches were settled. The trade-off below still applies.
  - **For:** +58 settled tipped matches locally (153 → 211 of 301), and 99 of 100 scores
    agree with other sources.
  - **Against:** the page states no match status, which the I-24 rule asks for. An
    abandoned match could be graded on its score at abandonment. Postponed matches show no
    score and are never settled.
  - **To enable:** add `STATAREA_RESULTS=1` to `.env` and, for production, to the Vercel
    project's environment.
- **Wrong result on production (I-24 slice 4): fixed 2026-12-11.** Radnički 1923 v FK
  Partizan (10 Dec) had been graded 0–0, lost, from an in-play TheSportsDB score.
  - The owner approved the fix in `docs/vercel/PRODUCTION_APPROVAL.md`. A backup was taken
    first (`redis-2026-12-11T03-33-13Z.ndjson`).
  - The match was unsettled, then settled from a manual override.
  - Checked 2026-12-12 on production (`/api/slate?date=2026-12-10`): **1–3, won**,
    source "Manual override", settled 2026-12-11T03:33:59Z.

## Excluded matches: USC v Penn State removed (2026-12-07)
- User report: USC v Penn State (basketball) has already been played, yet it was on every slate
  since 2026-12-04 (48, 48 and 28 tickets). Cause: the Sportskeeda basketball scraper follows any
  "prediction" link on the section pages and never checks the article's date, so a stale preview
  (kick-off "TBD") was read as a new game each day. The article sits behind a bot check here, so a
  date-based filter could not be built and tested against the real page.
- [x] `config/excluded-matches.json` + `scripts/lib/exclusions.mjs`, applied by the fetch (after
  carry-forward; published tickets holding the match are rebuilt) and by `rebuild-accas`.
  EXCL-01..05 ✅.
- [x] Live: `npm run rebuild-accas -- 2026-12-07 --ai` → 255 matches, 97 tips, 54 tickets
  (2–20 × 6; 25 and 30 insufficient), none with the match; AI 11/11; `/api/slate` agrees.
- Open: the 2026-12-04 and 2026-12-05 history still hold the match in 48 tickets each; it can
  never settle, so those tickets stay pending. Rewriting published history is the user's call.
- Follow-up worth doing: a date check on Sportskeeda articles once their markup can be read.

## Loop 3 follow-up: shorter tickets and less repetition (2026-12-07)
- [x] Sizes **2, 4 and 5** added (`ACCA_SIZES` is now 11 sizes; `ACCA_DEFAULT_SIZE` = 6 keeps
  the page and old links on 6). `ACCA_AI_MAX` defaults to `ACCA_SIZES.length` (11). ACCA-T-11 ✅.
- [x] **Repetition fixes** (ACCA-T-12..14 ✅):
  - Equal-strength legs were ordered by sport and id, so the alphabetically first game opened
    every ticket. Ties now break by an FNV-1a hash of date + pick (stable per slate, varies by day).
  - A sport with one open match was forced into every ticket by the sport cap. The cap now
    applies only when two sports each have ≥ 2 open matches.
  - No match in more than half of a size's tickets while the pool can spare it; among equal
    legs, the matches used least by earlier sizes that day come first.
- [x] **AI summaries cut mid-sentence** (ACCA-T-15 ✅): one retry at 4,000 tokens, then trim to
  the last full sentence (`lastFullSentence`). The assistant's ticket lines drop "1 in N" and
  explain fair odds once in the header.
- [x] `npm run rebuild-accas -- --sizes 2,4,5 [--ai]` adds sizes to a published slate and keeps
  the other tickets and their summaries.
- **Published slate 2026-12-07:** 6 tickets for each of 2–20 legs; 25 and 30 are
  `insufficient` (not enough qualifying matches); AI status ok, 11 summaries.
  - Honest limit: `usc-vs-pennstate` (the one basketball match with a strong leg) still opens
    ticket 1 of sizes 2, 4, 5 and 6, because it is the strongest leg, not a tie. ACCA-T-12 stops
    it being *forced* in, not chosen on strength.

## Loop 4: fresh data and settled results (PROMPT_FRESH_DATA.md, max 2 iterations)
User report (2026-12-07): the app shows the 2026-12-05 slate, not today's, and no settled results.
- [x] Iteration 1 (2026-12-07): diagnosis and pipeline fixes. FRESH-01, 02, 05 ✅.
  - **Root causes found** (by running `npm run fetch` and `npm run settle` and reading the code):
    1. **Nothing runs the update.** No crontab entry (`crontab -l`: none) and no scheduler in the
       API, so the slate stayed at 2026-12-05. `npm run fetch` itself works: 247 matches, 90 tips
       for 2026-12-07.
    2. **No result source covers the tipped matches.** Without `FOOTBALL_DATA_API_KEY` or
       `THE_ODDS_API_KEY`, settlement has only TheSportsDB's free key, which returns 3 events per
       sport per day (6 scores for 3 days): **0 of the 42 tipped matches of 4–5 Dec settled.**
       football-data.org was used for statistics only, never for results.
    3. **Names never matched.** Settlement compared punctuation-free names exactly, so SportsMole's
       "Nottm Forest", "Man City", "Qpr" could never match a result source's "Nottingham Forest
       FC". Now it falls back to `shared/identity.mjs` (`sameFixture`) among results of the
       slate's date and the next day, and leaves a fixture pending when two results fit.
       Aliases added: Qpr, Hearts, Nijmegen/NEC, "<club> Utd".
    4. **The admin "Refresh now" never settled**: it ran `fetch-predictions.mjs` only. A refresh
       is now fetch then settle (stops at a failed step), and it clears the API's slate cache
       when it finishes.
    5. **The slate date was the UTC date**, while the browser uses its local date: from 00:00 to
       02:00 SAST a fetch built yesterday's slate. Now `shared/dates.mjs` (`SLATE_TZ`, default
       Africa/Johannesburg).
  - Not a cause: the API serves the newest Redis slate (15 s in-memory cache, `max-age=30`).
  - football-data.org is now a result source (`GET /v4/matches?dateFrom&dateTo&status=FINISHED`,
    one request per 10 retained days, the existing paced client). `settle` warns when no result
    key is set.
  - **Real run 2026-12-07:** `npm run update` built today's slate (247 matches, 90 tips) and
    settled 0 matches: no result key is set, as the warning says. **Blocker, needs the user:** a
    free football-data.org key in `.env` (`FOOTBALL_DATA_API_KEY`); then `npm run settle`.
- [x] Iteration 2 (2026-12-07): automatic refresh, freshness notice, honest pending counts.
  FRESH-03, 04, 06 ✅.
  - `server/auto-update.mjs`: every `AUTO_UPDATE_MINUTES` (default 60, `0` off), a chain of
    timeouts (no overlap): fetch + settle when the newest slate is from an earlier local day or
    older than the interval, else settle only. In-process guard plus a Redis lock
    (`acquireLock`/`releaseLock` in `scripts/lib/store.mjs`, `SET NX PX`, 30 min, released only
    by its owner). Errors are caught, logged (`auto_update_failed`) and shown in
    `GET /api/admin/refresh` → `auto` and in the admin Refresh panel. No crontab is installed.
  - `StaleSlateNotice`: on the latest slate only, "Today's slate is not published yet. You are
    looking at … (N days ago)" with **Check again**; built from the existing `--pending` tokens.
  - Matches with no gradable tip are `untipped`, not pending: `summariseSlate` (dates index),
    `slateKpis` and the Results page ("24 tipped matches are still pending; 223 have no tip to
    grade"). The Overview's "Pending" (upcoming + awaiting fixtures) is unchanged.
  - **Manual check 2026-12-07** (servers restarted, Playwright 1280 and 375 px): the API's first
    automatic tick ran `settle` only (today's slate was 13 min old), exit 0. `/` and `/results`
    show Monday 7 December 2026, "Updated 13 min ago"; `/results?date=2026-12-05` shows 42 tipped
    pending, 224 without a tip; no console errors. With the browser clock at 2026-12-09 the notice
    shows "(2 days ago)", no horizontal overflow at 375 px.
  - **Still blocked on the user:** settled results need a result source. With no
    `FOOTBALL_DATA_API_KEY` (or `THE_ODDS_API_KEY`) the free TheSportsDB key settles none of the
    tipped matches, so the Results tables stay empty. Add the free key to `.env` and the next
    automatic tick (or `npm run settle`) grades 4–7 Dec.

## Loop 3: accumulator tickets (PROMPT_ACCA_TICKETS.md, max 2 iterations)
- [x] Iteration 1 (2026-12-05): domain, pipeline, stats and AI cap. ACCA-T-01..07 ✅.
  - `buildAccumulators` now returns up to 6 tickets per size as one flat list (`ticket`, `label`,
    `sports`, `band`, `oneInN`, `overlapMax`, `sportCapRelaxed`, `ticketsBuilt` / `reason`).
    Ticket k prefers the matches least used by earlier tickets. The sport cap ladder is 2/3, then
    all but one leg, then none.
  - **Decision:** once the retired model is hidden, the 2026-12-04 slate has only 2 legs with an
    estimate. A leg now also qualifies with **no** estimate if an expert backs it (`prob: null`;
    the ticket's chance shows "Not available"). Estimates below 50 % still exclude.
  - Old slates are read as ticket 1 of 1 (`normalizeAccumulators` in `shared/predictions.mjs`).
    `accumulatorStats` adds `tickets` and `days`. The history lists `ticket`.
  - `ACCA_AI_MAX` (default 8) caps the AI summaries; it is documented in `.env.example` and the
    README.
  - Honest limit: real legs today are 40 football matches and 1 basketball, so most tickets
    are football with the cap relaxed. True mixed-sport tickets need `THE_ODDS_API_KEY` (and
    wider Odds API sport groups).
- [x] Iteration 2 (2026-12-05): UI, assistant context, rebuild script. ACCA-T-08..10 ✅.
  - Accumulators page: a **Ticket 1–6** switcher (`?ticket=K`, unknown values fall back to
    ticket 1). Each ticket shows its label, sport and market chips, and the shortfall note. Legs
    without an estimate show "—" and "Not available". Copy, Open in builder and Track as placed
    are named per ticket. The track-record column is now "Tickets".
  - `describeAccumulators`: one compact line per ticket, then legs while the 8,000-character
    budget lasts.
  - `npm run rebuild-accas [-- date] [--ai]`: Redis first, snapshot fallback, no provider
    fetch.
  - **Bugs found and fixed:**
    - Once every match had been used equally often, ticket k rebuilt ticket 1 and the size
      stopped at 2 tickets. Repeats now leave the duplicate's matches out one at a time,
      majority sport first.
    - The market cap could crowd out the lone minority-sport leg, giving single-sport tickets.
      The "all but one" rung now seeds the best other-sport leg first.
  - `builder.test.jsx` "shows more matches on request" takes ~15 s alone (before and after this
    change), so it timed out under full-suite load. Its timeout is now 45 s, with a comment.
  - **Manual check 2026-12-05:** `npm run rebuild-accas` (Redis) gave 6 tickets for every size
    (6, 8, 10, 13, 16, 20, 25, 30). Every ticket has 2 sports (football + basketball, the only
    sports with real picks), and every size has 6 distinct match sets. `GET /api/slate` serves
    all 48.
- Rugby stretch: not started. `SPORTS` has no rugby. Real mixed-sport tickets beyond
  football + basketball need predictions for those sports, mainly `THE_ODDS_API_KEY`. Rugby
  also needs a permitted fixtures source and a parser.

## Current task / next priority
- **A6 slice 1 done (2026-12-11):** `scripts/lib/data/football-data-uk.mjs`
  (`parseFootballDataCsv`, `robotsAllows`, `loadSeason`, `toFitMatches`), the `fduk` record in
  `DATA_SOURCES` (`shared/sources.mjs`, apart from the slate sources), `data/football-data-uk/`
  git-ignored. ALG-DATA-01/02 ✅ with synthetic CSVs: the site was not fetched. Tests 1425 → 1440,
  coverage 97.98 %, the new module 98.55 % (lines 100 %). - **A6 slice 2 done (2026-12-11):** `npm run history:load` (`scripts/load-history.mjs`):
  divisions and seasons to load (default the 9 main leagues, 14 since M-10; this season and the 3 before), one
  robots.txt read per run, 3 s pause after each download, `--dry-run` fetches nothing (checked:
  4 URLs listed, no folder created). ALG-DATA-03..05 ✅; tests 1440 → 1449, coverage 97.98 %.
  **Owner:** run `npm run history:load` once to get the files; Claude does not run it.
- **A7 tuning and A8 backtest done (2026-12-11):** `scripts/lib/models/dc-walkforward.mjs`
  (`dcForecaster`: weekly refits from the days before the match day, 1100-day window, abstains
  under 150 results or for a team with under 6; `marketForecaster`: Pinnacle closing 1X2,
  power-de-margined; `tuneXi` over ξ ∈ {0, 0.001, 0.002, 0.003, 0.005}; `backtestDivision`: ξ
  tuned on all seasons but the last, the last held out; `verdict`). `walkForwardBacktest` gained
  `from` (score only the held-out season). `npm run backtest` (`scripts/backtest.mjs`) reads only
  the downloaded files, prints per-division scores and the verdict, and writes
  `data/football-data-uk/backtest-<date>.json` (mode 600). On synthetic leagues: a market built
  from the true probabilities beats the model and the verdict keeps the market; a noisy market
  loses and the verdict lets the model through only when Diebold–Mariano p < 0.05.
  ALG-FIT-04, ALG-BT-03..05 ✅; tests 1449 → 1462, coverage 97.98 %.
  - **Not done, and why:** the nightly fit, the Redis cache and `modelPredict` dispatching
    football to the score matrix. The research says the backtest decides whether the model may
    move away from the market, so the wiring waits until `npm run backtest` on real files
    gives "model beats the market" for a league. It also needs slate team names matched to
    football-data.co.uk's (`shared/identity.mjs`), and production cannot read local files.
  - **Owner:** `npm run history:load`, then `npm run backtest`.
- Next: the remaining DoD items (Performance page check, manual smoke, no-fake-data/secrets
  sweep); the remaining unticked critical tests are A6/A7/A8's (A6 waits on the user's decision about
  football-data.co.uk's AI-bot robots block).
- Needs the user: a football-data.org key (free registration) to see real statistics; until then
  every match shows "Not available".
- Needs the user (optional): `THE_ODDS_API_KEY`. Without it the slate has almost no probability
  estimates (1 of 161 selections on 2026-12-04), so automatic builds, the consensus probability
  and the calibration diagrams have nothing to work on; each says so instead of guessing.
- **Open question for the user:** Sportskeeda's robots.txt blocks named AI crawlers; the fetcher
  sends a browser user agent. Keep, switch to an honest identifier (may be blocked), or disable
  Sportskeeda? Nothing changed until decided.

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
- [x] A2 Proper scores and intervals ✅ (iterations 2–5)
  - [x] Slice 1 `shared/metrics.mjs`: ALG-SC-01..05, ALG-CI-01..06 ✅ (iteration 2). RPS, Brier
    (sum form), log loss, ignorance, `meanScore`, `skillScore`; Wilson, Jeffreys, Clopper–Pearson,
    exact one-sided binomial test, `betaShrink`, Benjamini–Hochberg, Diebold–Mariano with the HLN
    correction, `sampleSizeOneProportion`; dependency-free special functions (Lanczos ln Γ,
    incomplete beta and gamma, normal CDF / quantile, Student t CDF).
  - [x] Slice 2: ALG-CI-07 ✅ (iteration 3). `withAcc` gives every rate `n`, unrounded `rate`,
    95 % Wilson `ci` and `small` (n < 20, `SMALL_SAMPLE` now in `shared/metrics.mjs`, shared with
    the UI). Performance: an interval whisker on every accuracy bar, the range beside each rate,
    the interval in the hit-rate tiles (Performance, Overview, Results), the rolling table, and a
    footnote saying a range that includes 50 % cannot tell skill from a coin flip. Older snapshots
    without `ci` get Wilson computed in the browser (`ciPct`). Live API checked after restart.
  - [x] Slice 3a: frozen forecasts ✅ (iteration 4). `shared/forecasts.mjs` (`forecastVector`,
    `outcomeIndex`, `makeForecasts`, `mergeForecasts`, `isPreKickoff`). Each match gets
    `forecasts: { market?: {probs, createdAt, method, booksum, bookmakers, snapshotAt, commenceAt},
    model?: {probs, createdAt} }` at build time; odds records now carry `commenceAt`.
    `carryForward` (fetch run) keeps the earliest forecast, settled results, matches that dropped
    off fixture pages and published accumulators when the same date is fetched again.
  - [x] Slice 3b ✅ (iteration 5): `forecastScores` in `stats.mjs` → `/api/stats` `scores`:
    per forecaster `{n, logLoss, rps, brier}`; `paired` (matches both forecast) with model and
    market means, skill per rule and Diebold–Mariano on per-match log loss; `excluded`
    (`inPlay`, `unscorable`, `unverifiedTiming`). Leakage guard: a forecast made at or after the
    start is excluded. Log-loss probabilities floored at 1e-15 (JSON cannot carry Infinity).
    Performance → "Probability scores" panel with a plain-language verdict that calls a
    difference only when DM p < 0.05. Live API checked: empty until frozen forecasts settle.
- [x] A3 Retire the seeded model ✅ (iterations 6–7)
  - [x] Slice 1 ✅ (iteration 6): ALG-INT-01..03. `modelPredict` returns
    `{probs: null, tips: [], status: 'unavailable', reason}`; `hashSeed` and the 7 %-margin
    `fairOdds` are deleted (DoD grep clean). Matches without a market get `probs: null`,
    `probsSource: 'unavailable'`, no model tips, no model forecast; the integration report lists
    the model as `unavailable` with the reason. UI: "Model unavailable · no bookmaker prices",
    Insights "Model unavailable: no fitted model yet", Sources catalog entry. Also: Sportskeeda
    quoted moneylines now use power de-margining on the exact (unrounded) decimal prices.
    Consequence, by design: without bookmaker odds there are no probabilities, so accumulators
    and the auto-builder have fewer qualifying legs until A4/A7 provide a real model.
  - [x] Slice 2 ✅ (iteration 7): `normalizeMatch` marks a model tip without `modelVersion` as
    `retired` (kept for index-aligned grades, numbers stripped) and hides seeded match
    probabilities (`probsSource: 'unavailable'`); retired tips are never a headline, consensus
    vote, selection or new grade (`gradeTips` → null). `normalizeSlate` sets `legacyModel` and
    flags built accumulators `legacy`. The server normalises every slate it reads (API, stats,
    assistant, tools). Accumulators page / Overview / history withhold a legacy accumulator's
    chance, fair odds, per-leg chances, AI summary and model backing, and keep the selections and
    results. Live check: today's stored slate → 264 matches unavailable, 2 market; 662 model tips
    retired with no numbers; 8 accumulators legacy; page checked in the browser.
    Tests: the shared fixture's model now stands in for a fitted model (`modelVersion: 'test'`).
- [x] A4 Score-matrix module ✅ (iterations 8–11)
  - [x] Slice 1 ✅ (iteration 8): ALG-DC-01..12. `shared/models/score-matrix.mjs`: `poissonPmf`,
    `dcTau`, `rhoBounds`, `scoreMatrix(λ, μ, ρ, N)` (throws outside the admissible ρ range;
    reports `truncatedMass`, renormalises cells), `marketOutcome` (stake-weighted win / push /
    lose and fair odds for 1X2, double chance, DNB, Asian handicap, totals, team totals on whole,
    half and quarter lines, BTTS, correct score), `marketProb` (win ÷ settled), `topScores`.
  - [x] Slice 2 ✅ (iteration 9): ALG-IG-01..03. `shared/models/implied-goals.mjs` `impliedGoals`:
    Levenberg–Marquardt (log λ, log μ, ρ projected into its admissible range; central-difference
    Jacobian). Research targets → λ 1.7202, μ 0.9803, ρ −0.0894, SSE 3e-11 in 4 iterations
    (research grid: 1.72 / 0.98 / −0.09); Poisson λ 1.699, μ 0.977, SSE 5.53e-4. Without totals
    ρ = 0 and `totalsAssumed: true`. Recovers known (λ, μ, ρ) to 4 dp.
  - [x] Slice 3a ✅ (iteration 10): football odds. `addOddsApi` now also prices the football leagues
    in `ODDS_API_FOOTBALL_LEAGUES` (default top five; 1X2 + totals, UK books, 2 credits each),
    which were never requested before. `eventToEntry` averages Over/Under 2.5 over books that
    priced both sides, de-margins it (power) into `totals`, and stores the implied Dixon–Coles
    `goals`; `buildSportMatches` orients them (reversed listing swaps λ/μ). Not run live: it
    spends quota, and no key is configured in `.env`.
  - [x] Slice 3b ✅ (iteration 11): `estimateProb` reads totals (half lines) and BTTS from the
    market goal model's score matrix (`probFrom: 'market-goals'`, shown as "market goal model"),
    ahead of a model tip; never when the goal level was assumed from 1X2 alone, never for whole
    lines (they can push). The builder prices a totals pick at the bookmaker Over/Under
    consensus when the line matches. Saved slips accept the new source. Double chance keeps
    summing the match probabilities (identical to the matrix up to the fit error).
- [x] A5 ✅ (iteration 12) Same-match joint probability and honest acca risk.
  `shared/acca-math.mjs`: `compoundedMargin` (1 − (1 − m)^N, or the overround convention),
  `impliedChance`, `kOfN` (Poisson-binomial), `RISK_BANDS` / `riskBand`, `oneInN`.
  `jointProb` on the score matrix. Legs carry the match's market goal rates (`goals`, only when
  totals were priced; validated in `sanitizeSlip`). `slipSummary` multiplies across matches but
  computes same-match groups jointly on the matrix (Home + Over 2.5 = 0.2960, not 0.2419); with
  no goal model for such a group it shows no chance rather than a wrong product. Adds
  `chanceMethod`, `impliedChance`, `riskBand`, `oneInN`, `compoundedMargin` (stated 5 % per leg).
  `accaRisk` (labels by leg count) removed: the Accumulators page shows the combined-probability
  band; builder, assistant card and assistant tool show band, implied chance and margin.
### P0 Foundation
- [x] B1 Persistence layer ✅ (iteration 13): `scripts/lib/db.mjs` (`createDb` over a kv
  interface; `redisKv`, `memoryKv`): users (case-insensitive unique email via SET NX), sessions
  (32-byte tokens, SHA-256 stored, TTL, revoke one / all), owner-scoped saved accumulators
  (sanitised like browser slips), conversations (capped at 100 messages, slip state), jobs
  (recent 200, failures 500), validated settings with defaults; corrupt JSON logged and skipped;
  deleting a user cascades. `scripts/migrate.mjs` (numbered, idempotent; `npm run migrate`).
  Contract suite runs on both adapters (the Redis one over a node-redis lookalike).
- [x] B2 Auth ✅ (iteration 14): `server/auth.mjs` (scrypt hashing, session cookie, CSRF guard on
  every state-changing `/api` request, login limit per IP + email, `attachUser` / `requireUser` /
  `requireAdmin`), `/api/auth/{register,login,logout,me}`, `/api/admin/users` (admin),
  `scripts/create-admin.mjs` (`npm run create-admin`), client `src/lib/auth.js`, `useAuth`,
  `AccountMenu` (sign-in / create-account dialog with field errors, account menu, sign out;
  hidden when the API is unreachable). The assistant client sends the CSRF header. Live check:
  account created, menu shown, signed out in the browser; test account deleted. SEC-06 done in
  loop 5 I-08.
- [x] B3 Age gate and RG ✅ (iteration 15): `AgeGated` / `AgeGate` (first-visit 18+, remembered,
  under-18 path, support page always reachable, gate re-shown when navigating on unconfirmed),
  `/responsible-gambling` page (standalone: renders without a slate), `RgNotice` / `RgLink` on the
  dashboard, Predictions, Accumulators (also when empty), builder, assistant; footer and sidebar
  link on every page. Bug found in the browser and fixed: from the support page the sidebar let an
  unconfirmed visitor into the app.
### P1
- [x] B4 Saved accumulators API ✅: 2 slices
  - [x] Slice 1 ✅ (iteration 16): `server/accumulators.mjs`: owner-scoped CRUD, duplicate, import
    (each browser id once), list filter by category; server-computed summary, grades, status,
    returns; newly final leg results stored so they outlive the 31-day slates; 200 per user.
    `db` stores results, cashOut, source, clientId. Prompts reworded so no text uses the banned
    promise words (ACC-07 scan of sources, prompts and rendered pages).
  - [x] Slice 2 ✅ (iteration 17): `useSlipState({ user })` loads the account list and diffs
    local changes into create / update / delete (results never sent; server ids replace local
    ones); a failed create is taken back and reported; the account cap is 200, not the browser's
    50 (trimming would have deleted on the server; regression test). `SyncNotice`: where saved
    accumulators are kept, sync errors, the one-time import offer. Browser check: offer → import
    → graded on the server → tracker → sign-out restores the browser list; test account deleted.
- [x] B5 Compare accumulators ✅ (iteration 18): `shared/compare.mjs` (per-pair P(A∧B) from
  the union of legs, P(A∨B), φ, lift; shared matches; pair contradictions, not blaming a pair for
  one accumulator's own clash); `compatible()` in the score-matrix module (model-free: settle every
  score to 20–20); single slips with contradictory legs now get chance 0 and a `contradiction`
  warning (previously null). Builder: compare checkboxes (max 3, the slip being built can join)
  and `CompareAccumulators`. Browser check of figures against hand calculation; phone width OK.
- [x] B6 Missing assistant tools ✅ (iteration 19): `get_fixtures`, `get_match_predictions`,
  `get_match_statistics`, `calculate_accumulator`, `save_accumulator`, `list_saved_accumulators`,
  `load_saved_accumulator`; `runTool` async with schema validation of every call; tool failures
  reported to the model; per-tool usage counters (`recordToolUse` / `toolUsage`, `zIncrBy` and
  `zEntries` on both adapters, real Redis smoke-tested); `computeStats` adds
  `predictions.bySourceSport`. Live model: a fixtures count took two failed calls (limit 100),
  fixed by open/settled counts and a description; it offered to "save an empty accumulator",
  fixed in the prompt. Panel step labels for every tool (test), saved list reloads after a chat save.
- [x] B7 Conversation persistence ✅ (iteration 20): `server/conversations.mjs` (list, read,
  rename, delete; owner-scoped), `POST /api/assistant` takes `conversationId`: context from the
  stored history via `contextMessages` (last 9 + question, 4,000 chars each), stored only after a
  successful answer, storage failure logged without failing the answer, in JSON and SSE; titles
  from the first question; `db.renameConversation`. Client: `src/lib/http.js` shared by the
  accumulators and conversations clients; `useAssistant` keeps and remembers the conversation,
  restores messages after a reload (not the slip), `open()` restores the slip; a deleted
  conversation or ended session makes Try again start a new one; signing out or switching account
  clears the chat. `ConversationHistory` in the panel. Browser check with the real model: ask →
  reload → restored → history. Found there: the hidden log still showed under the history (CSS
  `display: flex` beat `hidden`; jsdom cannot see it), fixed; the model cited "DATA; get_fixtures"
  as a source, prompt now forbids citing tool or field names.
- [x] B8 Streaming replies ✅ (iteration 21): audit against AI-STREAM-01..03. Added `?stream=1`
  as an alternative to the Accept header; client asks for a stream only when it can read one
  (`canStream`), and reads an event stream without a readable body whole (was reported as
  offline). Parser now takes text chunks from either source (`readEvents`). Tests: done with
  slip and actions over `?stream=1`; error after a step (no done, no slip); panel shows Try again
  with the slip unchanged and the partial text dropped; both fallbacks. Spec named the tool event
  `status`; kept `step` and corrected the TEST.md row.
- [x] B9 Chat UI completeness ✅ (iteration 22): accumulator card gains Copy (this version, via
  `slipText`) and Save (only while the builder still holds the same legs, so Save never stores
  something other than what the card shows), the independence note, the same-match note and
  18+. Fixture cards: `mentionedFixtures` (both team names as whole words, accents and case
  folded, ≥3 letters, reply order, max 4) under replies without a slip; "Show in predictions"
  goes to `/predictions?sport=…&match=…`, where the row opens (also if already on screen) and
  scrolls into view. UI-AI-01/02/05 were already covered by existing tests (suggestions,
  steps/pending, errors, no retry when not configured). **Bug found in the live check:** the
  assistant's match context (`describeMatch`) still included the retired placeholder model's
  picks, so it presented e.g. "Stade Renard to win" as a BetPredict Model pick while the board
  showed "No prediction" (224 of 266 matches on the live slate). Retired tips are now left out,
  with "No BetPredict model forecast" when none remains; regression test; re-checked live.
- [x] B6a Golden conversation ✅ (iteration 23): `tests/server/golden-conversation.test.mjs`
  drives POST /api/assistant through the real assistant loop and tools with a scripted model
  that only reads tool results: build 5 → remove 3rd → bogus id then Over 1.5 on a new match →
  R500 stake → explain → save "Weekend punt" → impossible odds window, plus the stored
  conversation; run signed in and signed out (save → sign_in_required, nothing stored).
  Asserts follow the CALC rules (odds shown to 2 dp, return from the unrounded product). For
  AI-E2E-09 the dashboard's Your bets panel now lists the latest 3 saved, unplaced
  accumulators (name, legs, odds or "not every leg has a price") with Open → builder; tested
  through the real path (db layer → server view → client fetch → panel). Checked in the
  browser.
- [ ] B10 Source registry and job tracking, slice 1 of 2 (iteration 24): `shared/sources.mjs`
  registry (robots.txt read for every fetched path on 2026-12-05; terms marked not reviewed);
  the fetch run gates sources by the existing `sources.disabled` setting and env vars, records a
  `fetch` job through the existing db job model (per-source status, count, ms, retries; failure
  index), marks parser drift `degraded`. `fetchWithRetry` no longer retries 4xx other than
  408/429 and counts retries per host. Found: my first draft added a second job store under the
  same `job:<id>` keys as the db layer's; removed before commit in favour of the db model.
  Sources page labels Disabled / Not configured / degraded.
- [x] B10 slice 2 ✅ (iteration 25): `shared/identity.mjs` (team keys, sameTeam with
  distinctive-word rule and squad qualifiers, sameFixture in either orientation with ±15 min only
  when both kick-offs are UTC, canonicalMarket, tipKey, dedupeTips). Slate assembly merges every
  entry for a fixture and unlisted duplicates; tips get canonical markets, `sourceUrl`,
  `retrievedAt`; `carryForward` keeps `firstSeenAt`, `tipHistory` (replaced / withdrawn), tips of
  unreached providers, and freezes settled matches' tips (they were replaced by the refetch
  before, which could misalign `tipResults`). Odds API keeps `kickoffUtc`. **Found in the live
  run:** none of the 42 expert-covered matches sat on a bettingexpert fixture, because
  bettingexpert's featured games use other markup the parser skipped; now read from their
  schema.org block. Live: Frankfurt v Werder Bremen and RB Leipzig v Mainz now merge with their
  SportsMole verdicts (264 matches, was 266), 7 fixtures with UTC kick-off and league, every one
  of 162 tips with provenance, no duplicate fixtures. Evidence that bettingexpert's displayed
  times are UTC (2 of 2 cards checked) is recorded, not acted on.
- [x] A9 ✅ (iteration 40): `shared/calibration.mjs` (logisticFit by Newton/IRLS with Gaussian
  elimination, fitPlatt, fitBeta, pav, fitIsotonic gated at n ≥ 1000, powerMap, fitPowerMap by
  golden section, reliabilityBins, ece, murphy, calibrationMethodFor, walkForward, oneVsRest).
  Tests use exactly-calibrated weighted data (weight p on y = 1, 1 − p on y = 0), so the MLE is
  known: Platt a = 1, b = 0; a planted σ(2·logit p − 0.5) is recovered as 2 / −0.5; beta a = b = 1,
  c = 0; PAV 1 3 2 4 3 5 → 1 2.5 2.5 3.5 3.5 5; Murphy 0.0025 − 0.0625 + 0.25 = 0.19 = Brier;
  walk-forward: changing a later outcome leaves every earlier calibrated value unchanged, and
  ties do not train each other. **Bug found by the tests:** equal-mass bins split runs of equal
  forecasts, so a perfectly calibrated set showed ECE 0.28 depending on input order; bins now
  keep ties together, with a shuffle-invariance test. Stats: `scores.calibration` per forecaster
  (bins only from 30 one-vs-rest points). Performance: a "Calibration" panel with a reliability
  diagram per forecaster (diagonal, Wilson whiskers, table view). Browser: renders "0 scored
  forecasts so far" for both on the real data (correct), no overflow. Recalibration is not applied
  to displayed probabilities: the market needs none by default and there is no model yet.
- [x] A12 ✅ (iteration 39): `RISK_MIN_PROB` (65/55/45 % per leg) is gone. `RISK_TIERS` in
  `shared/acca-math.mjs` makes a risk level a band of the accumulator's combined estimated chance
  (conservative ≥ 25 %, balanced 10–25 %, bold 2–10 %, the existing `RISK_BANDS`). `autoBuild`
  takes legs in the usual order, then swaps one at a time (respecting one-leg-per-match and the
  half-per-market cap) until the combined chance is in the band and the combined odds in any
  window, minimising a log-scale distance to both. Legs without a probability estimate are no
  longer auto-picked. Errors say how near the nearest combination came and which way to move;
  my first wording said "bolder" for both directions and was corrected before the tests.
  Hand-checked: 0.48, 0.18, 0.8⁶·0.75⁶ = 4.7 %, 25 %. An old test asked for "bold" with combined
  odds ≤ 2.2, which is contradictory (≥ ~45 % implied); it now asserts the band error. The daily
  accumulators' `MIN_LEG_PROB` (0.5) stays as an eligibility rule ("likelier than not"), not a
  risk level, since those accumulators have fixed sizes and show their band; documented in code.
  The compounded margin and "1 in N" were already shown (ALG-AC-06). New ID ALG-AC-07.
  **Real data:** the 2026-12-04 slate has 161 selections and only 1 with a probability estimate
  (no Odds API key; the model is unavailable since A3), so every automatic build answers "Only 0
  matches have a selection that fits", as it already did before this change (checked on the
  previous commit). The assistant's suggested "conservative 5-leg" prompt therefore needs
  `THE_ODDS_API_KEY`. Known limitation, not a defect.
- [x] A11 ✅ (iteration 38): `shared/ratings/{elo,glicko2,pi,index}.mjs` and
  `shared/models/margin.mjs`. Sourced constants only (World Football Elo HFA 100, K 20–60, G;
  538 NBA K 20, HFA 100, carryover 0.75 → 1505, MOV multiplier; Paine NHL K 6, HFA 50, 0.7
  carryover, MOVmult, autocorrelation, P(OT); Glicko-2; pi λ 0.035, γ 0.7, b 10, c 3). A test
  greps the code for the research's unverified constants (tennis K, NFL MOV, σ 11–13, TrueSkill).
  **Finding:** Glickman's published v = 1.7785 / Δ = −0.4834 come from intermediates rounded to
  3–4 places (reproduced exactly from them); full precision gives v 1.77898, r′ 1464.051, RD′
  151.517, σ′ 0.059996, so ALG-G2-01 matches within the paper's rounding and TEST.md says so.
  Also corrected my own hand value (25.195, not 25.19) before accepting the Elo test. NHL P(OT)
  uses |EloDiff| (Paine gives no sign convention; noted in the code). `ratingMethod` registers
  football, basketball, ice hockey and tennis as `not-fitted`; baseball, American football,
  cricket, handball and volleyball are `unavailable` (ALG-ELO-04). `modelPredict` still
  publishes nothing and its reason now names what the sport lacks. Fitting waits on A6.
- [x] A10 ✅ slice 2 (iteration 37): `consensusProbability(match, consensus, stats.consensusModel, ρ)`
  in `shared/predictions.mjs`; `computeStats` adds `consensusModel` (per-source confusion counts
  of settled match-result picks by actual outcome; favourite hit rate). Hand-checked cases: one
  pick at prior accuracy 0.5 reproduces ALG-AGG-02; two agreeing picks with ρ unmeasured equal
  one (the cautious assumption); ρ = 0 gives (0.766, 0.119, 0.115); a 10/10 record row shrinks
  to 0.667 → (0.686, 0.160, 0.154). Null without a market price, a pick, or ≥ 30 settled priced
  matches. Shown in the expert panel ("Market updated by the experts", the market alone, each
  source's settled picks, the favourite rate, the dependence assumption) and returned by the
  assistant's `get_match_predictions` (`consensus_probability` or the reason it is not
  available; `independent_sources`). **Real data:** favourite n = 0 (no Odds API key, no settle
  since 4 Dec), so it is not shown. BLOCKED for display only on `THE_ODDS_API_KEY` plus history.
- [x] A10 slice 1 (iteration 36): `shared/aggregate.mjs`
  (linearPool, logPool, nEff, symmetricConfusion, naiveBayes with tempering, cohenKappa,
  favCopyRate, confusionPosterior, sourceDependence, independentSources). All three TEST.md
  vectors were checked by hand before coding (5/3.4 = 1.4706; 0.225 : 0.07 : 0.0675 →
  0.621, 0.193, 0.186, which TEST.md writes as 0.620; linear/log pools). `computeStats` adds
  `dependence` (pairwise κ of the experts' result picks, settled or not; ρ = n-weighted mean over
  pairs with ≥ 20 shared matches, clipped to [0, 1]). `buildConsensus(m, { rho })` adds `nEff`
  and `independentSources` (null without ρ; counts unchanged). UI: "3/3 Derby (≈ 1.4
  independent)", a note in the expert panel ("Agreement is not a probability: 3 of 3 sources
  agreeing does not mean a 100% chance…") and on the dashboard; the dashboard's "(100%)" after
  the count was removed, since it read as a probability. **Measured on the real retained data:
  ρ = null**: no match yet has ≥ 2 expert result picks (Sportskeeda contributed 2 items), so the
  UI says "not measured yet" and shows no number. Slice 2: `prob` (naive Bayes, market prior,
  confusion matrices shrunk toward the favourite's hit rate, tempered by n_eff / n).
- [x] Critical tests (iteration 35): CALC-01/02/03 pinned to TEST.md's exact vectors (5.40;
  2700.00; 1.33³ × 10 = 23.53, not 23.50 from the rounded product). CALC-07: one test renders the
  builder, the assistant's card and the compare view for the same slip and reads 5.40 and
  R500.00 → R2,700.00 from each. **Found:** the compare view had its own copy of the money
  formatter → all three now use `fmtMoney` from `shared/slip.mjs`. CALC-08: **found** the copied
  text wrote "R2700.00" (no grouping) and dropped the independence note → `slipText` now uses
  `fmtMoney` and ends with the same `INDEPENDENCE_NOTE` the chat card shows (only when there are
  combined odds). UI-BTN-01: a sweep over all 13 pages, plus the open assistant, the command
  palette and an expanded match, finds no button or link without a handler, a submitting form or
  a real href (React props read from the DOM); a self-test proves it flags a handler-less button
  and `href="#"`. The accessibility sweep now really opens the assistant (its fake server reports
  it configured; before, the check silently skipped it).
- [x] B18 ✅ (iteration 34): the README is now checked against the code by
  `tests/scripts/docs.test.mjs` (50 checks): all 35 API routes are in the API table with their
  method (mutation-checked by deleting one row); every setting the code reads is in
  `.env.example` and the deployment table; every `npm run …` exists; every repository path named
  exists (one optional, reader-created file allow-listed, with a check the code still reads it);
  every registry source has a row; every page has a row in *Sections*. **Found:** the deployment
  table lacked `ODDS_API_FOOTBALL_LEAGUES`, `NODE_ENV`, `SECURE_COOKIES`, `ADMIN_PASSWORD`,
  `HTTP_BACKOFF_MS` (also absent from `.env.example`); the deploy steps skipped `migrate` and
  creating the first administrator (now steps plus a paragraph); the registry section listed no
  sources (now a table, plus where final scores come from); *Sections* lacked Admin and
  Responsible gambling; the quick start did not mention the assistant key. Also corrected
  `PROMPT.md`: A1–A4 were done (iterations 1–11) but unticked. DoD evidence recorded below.
- [x] B17 ✅ (iteration 33): `@playwright/test` 1.62.1 (its Chromium build was already cached),
  `playwright.config.mjs`, `npm run e2e` (outside verify and the coverage gate). `e2e/server.mjs`
  runs the real app on the production build with in-memory storage, a seeded admin and fetch
  run, a slate dated today and a scripted model answering in OpenRouter's SSE format.
  E2E-01..07 and UI-RESP-01 pass, twice in a row (36 s). **Found (real bug):** a match with
  `link: null` blanked the whole app: `linkLabel(url = '')` (a default parameter does not cover
  null) threw on `/predictions`, and there was no error boundary, so React unmounted everything.
  Today's real slates have no null links, but the schema allows it. Fixed `linkLabel`, and added a
  page-level `ErrorBoundary` (keyed by path; the menu, top bar and assistant survive, with
  "Reload the page" / "Go to overview"). Unit tests for both; the MatchRow test fails with the
  old `linkLabel` (mutation-checked).
- [x] B16 ✅ (iteration 32): theme persistence and AA contrast were already tested (UI-A11Y-02).
  New `tests/ui/a11y.test.jsx` renders all 13 routes (and the open assistant) and requires an
  accessible name on every interactive control, no positive tabindex, and a role on focusable
  SVG marks. **Found:** the daily-record chart's focusable bars had a label but no role → `role="img"`;
  their keyboard focus was only a faint fill (below 3:1) → a link-coloured ring; the command
  palette's search box had no focus style → underline on `:focus-within`. A CSS test now fails
  any focus rule that removes the outline without another indicator (its first version passed
  with the bug present, because `outline: none` matched its own "not none" check; fixed and
  mutation-checked). **Browser at 320 px (touch):** the Accumulators page scrolled sideways to
  492 px (grid columns sized to a wide table; card actions did not wrap) → `minmax(0, 1fr)` on
  `.page` and `.acca`, wrapping actions; the menu button was squeezed to 18 × 32 px → icon
  buttons never shrink, 44 px top-bar targets on touch screens; the top bar overflowed by 11 px and
  the "Snapshot" chip overlapped the title → chip shrinks to its dot below 420 px (label kept for
  screen readers), titles truncate. After: no page scrolls sideways at 320, 768, 1024 or 1440 px;
  30 Tab stops on the Overview all show a ring. UI-RESP-01 stays open for the scripted check (B17).
- [x] B15 ✅ (iteration 31): the 7/14/31-day periods existed (loop 1); added a hand-counted test
  (TRK-01: five days of W/L/V/pending picks, 50 % · 66.7 % · 58.3 %, voids and pending reported
  apart). TRK-02: one `nText(n)` helper ("n = 12 · small sample" below 20; "n = 0" alone when
  nothing is settled) now sits beside **every** percentage: Overview hit rate, provider bars and
  the rolling-trend table, tracker hit rate **and ROI** (ROI had no n), size table, history
  line, Results, the breakdown's track record. TRK-03: "Saved accumulator outcomes" on the
  Tracker: every saved accumulator (placed or not) by status and by category (low-leg / medium /
  high-variance / daily / weekend / own / BetPredict); the category rules moved from the server
  to `shared/slip.mjs` (`accaCategories`, `outcomeHistory`) so the API and the page agree.
  **Test-timeout change:** the UI project's per-test timeout went from 15 s to 30 s; two
  different heavy UI tests timed out at ~15.1 s on consecutive full runs at load 5–6 on 4 cores
  and pass alone; no assertion or coverage threshold changed.
- [x] B14 ✅ (iteration 30): most widgets existed (B6a and earlier); added grades on the saved
  accumulators (from every slate their legs need), a signed-out prompt whose button opens the
  sign-in dialog (hidden where accounts are unavailable), and "Recently updated sources" (newest
  run first with its time; "not run" otherwise) in place of "Provider sync". Whole-Overview tests
  with an empty slate and no stats (every empty state, no NaN / placeholder) and with a real
  slate. **Found in the browser check:** the sources list put "BetPredict Model · Retrieved ·
  662" first; the 662 were the retired placeholder picks, counted as items in `providerRows`
  (also the Data Sources page). Now such a provider is Inactive with "662 placeholder picks
  retired: not predictions" and 0 items.
- [x] B13 ✅ (iteration 29): Draw No Bet from the strip (conditional on no draw; draw = void),
  correct score offered only when published (SportsMole: 40 a day), tagged High uncertainty in
  the breakdown, builder and assistant tool output, priced from the goal model only when one
  exists, excluded from autoBuild; Asian handicap parsed from published picks (quarter and split
  lines), priced from the goal model. Grading reuses the score-matrix settlement rules (new
  `settleScore`), adding half-won / half-lost grades and bookmaker payouts (`legFactor`); stored
  results, slip status and settlement accept them. Builder market filter lists the new markets;
  each leg states what its market means. Browser: SportsMole's 3-1 for Bayern v Paderborn shows
  the tag, can be added by hand, and has no price or chance (no goal model for that match).
  No source publishes handicaps today, so that path is tested with fixtures only.
- [x] B12 ✅ (iteration 28): football-data.org adapter (`scripts/lib/match-stats.mjs`), new
  registry source `footballdata` (role stats, `FOOTBALL_DATA_API_KEY`). The API was checked
  against its documentation first: only the three documented endpoints are used; head-to-head
  and form are computed from this season's results because the head2head resource is not
  documented and the table's `form` field is not documented as available on the free plan.
  Cached in Redis via new `db.cacheGet/cacheSet` (TTL), paced on the quota headers, 429 retried
  once, 30-request budget, expert-covered matches first. Match row detail shows a statistics
  block, or five "Not available" fields with the reason; the assistant tool returns the data
  or reasons. No key on this machine, so the live provider was not exercised (tests use a fake
  of the documented responses). **Found in the browser check:** the opened match listed the
  retired placeholder model's picks (e.g. "Over 2.5 · from home advantage and seeded form
  rating") as BetPredict Model predictions, and they were counted in the row's "Show all N",
  its source badges, the filter options and the Overview's Predictions figure (now 162, all
  external). Fixed: hidden with a footnote, never counted; a match with none now says "No
  source has a prediction for this match"; the toggle reads "Show match details" / "Hide
  details", since the panel now holds statistics too.
- [x] B11 slice 2 ✅ (iteration 27): `/admin` page (`src/pages/Admin.jsx`, `src/lib/admin.js`):
  refresh (polls while running, then reloads runs and quality), data quality, source switches,
  fetch runs with a failures filter and per-run detail from GET /jobs/:id, users (role, disable;
  own row locked), assistant settings form (blank = default, server reasons shown), tool usage.
  Each panel loads alone with loading / error + retry / empty states. Route `requires: 'admin'`
  and `noSlate` (works when the slate is down); non-admins get "Administrators only" and no
  link, and no /api/admin request is made. Browser check on real Redis with a temporary admin
  (deleted after): all 7 panels at 1366 px and 390 px (no sideways scroll); the Sportskeeda
  switch went off and on through the real API (`sources.disabled` back to []). Found: the API
  process was still running pre-fix code (showed 0 without a prediction; 224 after restart);
  six figures were cramped at half width (panel made full width); "1 retained days".
  Observation: all 266 matches of the one retained past day have no result yet, since no
  fetch has run since 2026-12-04 16:30 (the scheduled job, not a code fault).
- [x] B11 Admin console, slice 1 of 2 (iteration 26): `server/admin.mjs` (sources with switches
  and last run, jobs and failures, refresh, data quality, users, settings, usage) behind
  requireAdmin and the CSRF guard; `server/refresh.mjs` runs the fetch as a child process (one at
  a time, rate limited per admin) so it never closes the API's Redis connection. Users gain
  `disabled` (sessions revoked, sign-in refused with account_disabled only after a correct
  password, treated as signed out); an admin cannot change their own account. Settings
  `assistant.ratePerMin` / `assistant.maxToolRounds` (integers, null = server default) join
  `assistant.enabled` / `assistant.model`, which were defined but unused: now the assistant reads
  all four per request (enabled false gives 503 assistant_disabled and GET /api/assistant reports
  not configured). Live check on real Redis (temporary admin deleted): found `withoutPredictions`
  counted retired placeholder tips as predictions (0 instead of 224); fixed with a test.
- [x] B8 Streaming replies (iteration 21)
- [x] B9 Chat UI completeness (iteration 22) · [x] B6a Golden conversation (iteration 23)
### P2 / P2-A
- [x] B10 Source registry and jobs (iterations 24–25) · [x] B11 Admin (26–27) · [x] B12 Match statistics (28) · [x] B13 Markets (29)
- [x] A6 Data loader (2026-12-11: parser, polite loader and `npm run history:load`; the owner runs it, the site has not been fetched yet) · [~] A7 Fitted Dixon–Coles (fit, weekly walk-forward refits and ξ tuning done; app wiring waits on the A8 verdict on real files) · [x] A8 Backtest (`npm run backtest`, 2026-12-11; not yet run on real files) · [x] A9 Calibration
- [x] A10 Consensus as probability · [x] A11 Ratings · [x] A12 Risk tiers
### P3
- [x] B14 Dashboard ✅ (iteration 30)
- [x] B15 Tracking ✅ (iteration 31)
- [x] B16 Dark theme and responsive ✅ (iteration 32)
- [x] B17 E2E ✅ (iteration 33) · [x] B18 Docs ✅ (iteration 34)

## Bugs / blockers
- (noted, iteration 31) Signed out, the browser console logs "401 Unauthorized" for
  `/api/auth/me` on each load: the expected "not signed in" answer, not a fault. Kept: changing it
  to 200 `{ user: null }` changes an API contract that eight tests and session revocation rely on.
- (spec corrected, iteration 8) ALG-DC-01 said Σ P(i,j) "≥ 0.999999"; the exact truncated mass at
  λ 1.6, μ 1.1, N 10 is 0.99999895 (the research rounded it), so the test asserts it *rounds* to
  0.999999. TEST.md updated.
- (fixed, iteration 6) Sportskeeda moneyline probabilities used proportional de-margining on
  2-dp-rounded prices, inconsistent with A1 → power method on exact prices.
- (fixed, iteration 4) A second fetch on the same day replaced the stored slate wholesale:
  settled results were lost until the next settle, matches no longer listed (finished games)
  vanished from history, BetPredict accumulators were rebuilt after legs had kicked off, and any
  frozen forecast would have been replaced by in-play prices (look-ahead leakage) → `carryForward`.
- (fixed, iteration 4) The fetch `run()` test could read the live local Redis once `run` loaded
  the stored slate (TEST.md §2: tests never touch Redis) → `load` is injected and stubbed; read only,
  nothing was written.
- (fixed, iteration 1) `tips[].bookmakers` counted bookmakers that priced no h2h market
  (3 instead of 2 in the test fixture) → now counts only books that priced the market.
- (fixed, iteration 1) `npm run lint` failed on `research_notes/` worked-example scripts →
  excluded from lint (reference notes, not app code).
- (noted, iteration 2) The research gives "616" picks to tell 55 % from 50 % (one-sided, 80 %
  power); the unrounded value is 616.16, and a sample size is rounded up, so the code returns 617
  (616.16 with `round: false`). Two-sided 782.53 → 783 agrees.
- (noted, iteration 2) Probability vectors are accepted within 1e-4 of summing to 1 (the
  research's own 5-dp vectors sum to 1.00001). Legacy slates rounded to 2 dp must be
  renormalised before scoring (slice 3).

## Test log (newest first, keep last 10)
- 2026-12-09 loop 10 I-23: verify ✅ lint, 1124/1124, build ok; e2e 15/15; IDs ticked: IMP-23-1
- 2026-12-09 loop 10 I-22: verify ✅ lint, 1123/1123; IDs ticked: IMP-22-1..4
- 2026-12-08 I-21: verify ✅ lint, 1119/1119, build ok; IDs ticked: IMP-21-1..5
- 2026-12-08 I-20: verify ✅ lint, 1114/1114, build ok; IDs ticked: IMP-20-1..6
- 2026-12-08 I-19: verify ✅ lint, 1108/1108, cov 98.38 %, build ok; e2e 15/15; IDs ticked: IMP-19-1..4
- 2026-12-08 loop 9 I-18: verify ✅ lint, 1104/1104, cov 98.39 %, build ok; e2e 15/15; IDs ticked: IMP-18-1..2
- 2026-12-08 loop 8 I-17: verify ✅ lint, 1102/1102, cov 98.38 %, build ok; IDs ticked: IMP-17-1..4
- 2026-12-08 loop 7 I-16: verify ✅ lint, 1098/1098, cov 98.37 %, build ok; e2e 15/15; IDs ticked: IMP-16-1
- 2026-12-08 loop 7 I-15: verify ✅ lint, 1097/1097, cov 98.37 %, build ok; IDs ticked: IMP-15-1..4
- 2026-12-08 loop 7 I-14: verify ✅ lint, 1093/1093, cov 98.39 %, build ok; e2e 15/15; IDs ticked: IMP-14-1..6
- 2026-12-08 loop 6 I-13: verify ✅ lint, 1086/1086, cov 98.41 %, build ok; e2e 15/15; IDs ticked: IMP-13-1
- 2026-12-08 loop 6 I-12: verify ✅ lint, 1085/1085, cov 98.4 %, build ok; IDs ticked: IMP-12-1..2
- 2026-12-08 loop 5 I-11: verify ✅ lint, 1084/1084, cov 98.4 %, build ok; e2e 15/15; IDs ticked: IMP-11-1..8
- 2026-12-07 loop 5 I-10: verify ✅ lint, 1076/1076, cov 98.41 %, build ok (main 306.88 kB); e2e **15/15**; smoke 26 page loads, 0 console errors; secrets and fake-data sweep clean; audit 0; IDs ticked: IMP-10-1..4, E2E-13..14
- 2026-12-07 loop 5 I-09: verify ✅ lint, 1073/1073, cov 98.41 %, build ok (main 306.60 kB); e2e 13/13; IDs ticked: IMP-09-1..2
- 2026-12-07 loop 5 I-08: verify ✅ lint, 1073/1073, cov 98.4 %, build ok; IDs ticked: SEC-06, IMP-08-1..4; UI unchanged (no e2e needed)
- 2026-12-07 loop 5 I-07: verify ✅ lint, 1065/1065, cov 98.4 %, build ok; e2e **13/13**; IDs ticked: E2E-08..12, IMP-07-1
- 2026-12-07 loop 5 I-06: verify ✅ lint, 1065/1065, cov 98.4 % stmts, build ok; IDs ticked: ALG-FIT-01..03, ALG-BT-01..02, IMP-06-1..3; UI unchanged (no e2e needed)
- 2026-12-07 loop 5 I-05: verify ✅ lint, build ok; e2e 8/8; IDs ticked: IMP-05-1..10; 1055/1055, cov 98.34 %; live fetch: statistics 18 of 18 covered (was 5); 18 panels checked in the browser, screenshots 1280/375; duplicate rows folded (85 → 81), tickets rebuilt
- 2026-12-07 loop 5 I-04: verify ✅ lint, 1045/1045, cov 98.38 % stmts, build ok; e2e 8/8; IDs ticked: IMP-04-1..5; live fetch: Statarea 32 tips, expert-pick matches 25 → 52
- 2026-12-07 loop 5 I-03: verify ✅ lint, 1039/1039, cov 98.41 % stmts, build ok; e2e 8/8; IDs ticked: IMP-03-1..15; live settle + Data sources screenshots ✅
- 2026-12-07 loop 5 I-02: verify ✅ lint, 1024/1024, cov 98.43 % stmts, build ok; e2e 8/8; IDs ticked: IMP-02-1..8; live fetch TBD 24 → 1
- 2026-12-07 loop 5 I-01: verify ✅ lint, 1016/1016, cov 98.44 % stmts, build ok; e2e baseline 8/8; IDs ticked: IMP-01-1..8
- 2026-12-07 excluded matches: verify ✅ lint, 1007/1007, cov 98.44 % stmts, build ok; IDs ticked: EXCL-01..05; live rebuild ✅ (match gone from Redis, snapshot, /api/slate)
- 2026-12-07 loop 3 follow-up: verify ✅ lint, 998/998, cov 98.43 % stmts, build ok; IDs ticked: ACCA-T-11..15
- 2026-12-05 loop 3 it. 2: verify ✅ 949/949, cov 98.41 % stmts, build ok; IDs ticked: ACCA-T-08..10; manual rebuild ✅
- 2026-12-05 loop 3 it. 1: verify ✅ 942/942, cov 98.51 % stmts, build ok; IDs ticked: ACCA-T-01..07
- 2026-12-05 verify ✅ 934/934, cov 98.52 %, build ok; browser /analytics Calibration panel (empty state, real data); IDs ticked: ALG-CAL-01..03
- 2026-12-05 verify ✅ 917/917, cov 98.5 %, build ok; IDs ticked: ALG-AC-07 (new)
- 2026-12-05 verify ✅ 914/914, cov 98.50 % (shared/ratings 100 % lines), build ok; IDs ticked: ALG-ELO-01..04, ALG-G2-01, ALG-PI-01
- 2026-12-05 verify ✅ 899/899, cov 98.50 %, build ok; real data: consensusModel favourite n = 0, so no consensus probability is shown (correct)
- 2026-12-05 verify ✅ 892/892, cov 98.50 %, build ok; real-data ρ: null (no match with ≥ 2 expert picks); IDs ticked: ALG-AGG-01..04
- 2026-12-05 verify ✅ 875/875, cov 98.50 %, build ok; IDs ticked: CALC-01, 02, 03, 07, 08, UI-BTN-01
- 2026-12-05 verify ✅ 855/855, cov 98.45 %, build ok; docs checks 50/50; DoD evidence: `grep hashSeed|rnd() providers.mjs` → none; `npm audit --omit=dev --audit-level=high` → 0 vulnerabilities; `grep -r OPENROUTER dist/` → none; the configured OpenRouter key's value not in dist/
- 2026-12-05 verify ✅ 805/805, cov 98.45 %, build ok; e2e ✅ 8/8 twice (desktop 1280 px, mobile 375/320 px); IDs ticked: E2E-01..07, UI-RESP-01
- 2026-12-05 verify ✅ 801/801, cov 98.47 %, build ok; browser: 12 pages × 320/768/1024/1440 px (touch at 320), Tab order with focus rings; IDs ticked: UI-A11Y-01, UI-A11Y-02
- 2026-12-05 verify ✅ 778/778, cov 98.47 %, build ok (two runs failed on 15 s UI timeouts under load before the 30 s change); browser: Tracker outcomes panel, n = 0 wording; IDs ticked: TRK-01..03
- 2026-12-05 verify ✅ 772/772, cov 98.46 %, build ok; browser: Overview signed out (grades, sign-in dialog, sources panel); IDs ticked: UI-DASH-01..03
- 2026-12-05 verify ✅ 763/763, cov 98.47 %, build ok; browser: correct score in breakdown and builder; IDs ticked: MKT-01, MKT-02, MKT-03
- 2026-12-05 verify ✅ 757/757, cov 98.52 %, build ok; browser: statistics block and the hidden placeholder picks; IDs ticked: STAT-01, STAT-02
- 2026-12-05 verify ✅ 738/738, cov 98.5 %, build ok; /admin in the browser (desktop + mobile, real Redis); IDs ticked: ADM-08
- 2026-12-05 verify ✅ 726/726, cov 98.47 %, build ok; admin API live on real Redis; IDs ticked: ADM-01..07
- 2026-12-05 verify ✅ 713/713, cov 98.44 %, build ok; live fetch (in-memory db, no save) ok;
  IDs ticked: ING-06, ING-07, ING-08, ING-10
- 2026-12-05 verify ✅ 697/697, cov 98.44 %, build ok; IDs ticked: ING-01..05, ING-09
- 2026-12-05 verify ✅ 686/686, cov 98.49 %, build ok; IDs ticked: AI-E2E-01..10
- 2026-12-05 verify ✅ 669/669, cov 98.49 %, build ok; live model: fixture card → predictions row
  opened and in view; retired-pick fix confirmed; IDs ticked: UI-AI-01..05
- 2026-12-05 verify ✅ 662/662, cov 98.49 %, build ok; IDs ticked: AI-STREAM-01..03
- 2026-12-05 verify ✅ 657/657, cov 98.49 %, build ok; browser + real model: stored, restored after
  reload, history ✅; IDs ticked: AI-CONV-01..03
- 2026-12-05 verify ✅ 638/638, cov 98.5 %, build ok; live model: fixtures count in one call,
  save signed out reports sign-in; IDs ticked: AI-TOOL-01..10
- 2026-12-05 verify ✅ 620/620, cov 98.57 %, build ok; browser: compare 3 with a clash ✅,
  390 px no page overflow; IDs ticked: ACC-CMP-01, ACC-CMP-02
- 2026-12-05 verify ✅ 608/608, cov 98.53 %, build ok; browser: sign-up → import offer → import →
  tracker → sign-out ✅; IDs ticked: ACC-06
- 2026-12-05 verify ✅ 600/600, cov 98.62 %, build ok; IDs ticked: ACC-01..05, ACC-07
- 2026-12-05 verify ✅ 590/590, cov 98.66 %, build ok; browser: gate → support page ✅; IDs
  ticked: UI-RG-01, UI-RG-02
- 2026-12-05 verify ✅ 583/583, cov 98.69 %, build ok; browser: register → account menu → sign
  out ✅; IDs ticked: AUTH-01..08, SEC-01..05
- 2026-12-05 verify ✅ 561/561, cov 98.7 %, build ok; live Redis smoke of db.mjs ✅ (user,
  session, unique email, accumulator, job, settings; cleaned up); `npm run migrate` 0 → 1, rerun
  "up to date"; IDs ticked: DB-01..08
- 2026-12-05 verify ✅ 532/532, cov 98.64 %, build ok; e2e n/a; IDs ticked: ALG-AC-01..06
- 2026-12-05 verify ✅ 520/520, cov 98.7 %, build ok; e2e n/a; A4 complete
- 2026-12-05 verify ✅ 517/517, cov 98.71 %, build ok; e2e n/a; A4 slice 3a
- 2026-12-05 verify ✅ 514/514, cov 98.71 %, build ok; e2e n/a; IDs ticked: ALG-IG-01..03
- 2026-12-05 verify ✅ 508/508, cov 98.77 %, build ok; e2e n/a; IDs ticked: ALG-DC-01..12
- 2026-12-05 verify ✅ 488/488, cov 98.75 %, build ok; e2e n/a; A3 complete
- 2026-12-05 verify ✅ 479/479, cov 98.74 %, build ok; e2e n/a; IDs ticked: ALG-INT-01..03
- 2026-12-05 verify ✅ 478/478 (+1 after), cov 98.71 %, build ok; e2e n/a; IDs: A2 complete (ALG-SC/ALG-CI ticked earlier)
- 2026-12-05 verify ✅ 468/468, cov 98.73 %, build ok; e2e n/a; IDs: none ticked (A2 slice 3a; supports ING-08 "history kept across refreshes")
- 2026-12-05 verify ✅ 454/454, cov 98.68 %, build ok; e2e n/a; IDs ticked: ALG-CI-07 (TRK-02 partly: intervals and n shown; the tracker's own hit rates get intervals with TRK work)
- 2026-12-05 verify ✅ 449/449, cov 98.65 %, build ok; e2e n/a; IDs ticked: ALG-SC-01..05, ALG-CI-01..06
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
