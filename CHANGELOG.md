# Changelog

Notable changes to BetPredict. Dates are when the work landed on the `ralph/hardening` branch.
Backlog IDs (B-nn) refer to `docs/ralph/BACKLOG.md`. Open items are tracked in the register at the
top of `ENTERPRISE_PROGRESS.md`.

## Unreleased (enterprise upgrade, see `ENTERPRISE_PROGRESS.md`)

**Added**
- Paste a placed bet: copy your bet's text from your bookmaker into the builder, check the matches found, and track it.
- Your own calls: give your own chance for each result of a match before kick-off, then see how close you were beside the bookmaker market. Practice only. Signed in, they are kept in your account and follow you to other devices; signed out, in your browser. Results are added to saved calls every day, also when you stay away.
- "Add to calendar" on an opened match, on the matches you follow and on an accumulator saves the kick-offs as a file for your own calendar: teams and times only.
- The bet tracker points out open bets that share a match, with what is staked on them: they are not separate chances.
- You can check that we never edit our accumulators after posting them: *How we grade* lists a fingerprint of each posted set, with its file to download and a check for a file you kept.
- Each visit downloads less: mixed accumulators, over half of a day's data, arrive only when you open them. *Data use* in the menu can also turn off web fonts, automatic refresh and saving for offline use; it follows your browser's data-saving setting until you choose.
- Each source's record and each accumulator size show the longest losing run and how many have lost in a row now.
- The Bet tracker compares the wins your prices implied with your actual wins, shows the range luck alone would give, and what your settled bets have cost in all.
- An opened match shows each team's goal trends this season: games over 2.5 goals, both teams scoring and no goal conceded, in all and at home or away, and the days since its last game.
- An opened match shows the market's chance and fair price when we first saw it and at the last price before kick-off, each with its time.
- `npm run demo` runs the whole app on one computer with sample matches, without the internet or a deployment.

**Fixed**
- The builder no longer offers picks such as "Half-time correct score 2-1", and a saved bet on one is void. It was graded from the final score.
- If the database is ever emptied, the service status says so after the next daily backup, and the good backups are kept. Before, nothing warned and a month later they were gone.
- *Your own calls* no longer says "No calls yet" while your account cannot be reached.
- A condition on any pick makes it void, not only on a win: "Both teams to score twice", "Over 2.5 goals with Saka scoring" and "Penalty shootout winner" were graded as the plain pick.
- A Sportskeeda pick with a condition is shown in the source's own words, and "Over 2.25" is no longer read as "Over 2".
- Moving your own calls into your account no longer loses them when your sign-in ends at that moment.
- On a server of your own, the daily job for unused accounts now runs; before, it only reported that it had.
- The list of fingerprints on *How we grade*, and the check of a file you kept, stay quick however long the record gets.
- A database that stops answering no longer leaves pages loading for good: they wait 10 seconds at most, then say so.
- Accounts come back by themselves after a long database outage. They stayed away until the server was restarted.
- Conditions written as a title, such as "Arsenal Avoid Defeat" or "Arsenal Loses", are void. They were graded as a plain win.
- A database that stops answering no longer leaves signed-in people waiting for good: after 6 seconds they are told.
- Visitors without an account are no longer told that "your account" could not be reached when they are offline.
- A football score no match has ever had, such as 200-0, is refused instead of grading picks; basketball has its own limit too.
- Starting a break deletes the matches saved on the device for use without a connection. They were hidden before, not removed.
- On a self-hosted server, the stored copy of the day's picks (`/data`) is closed during a break, like the rest.
- Restoring a backup no longer ends breaks started after it was made: `npm run redis:keep-breaks` sets them again, and the recovery guide says when.
- While the database cannot be reached, a signed-in person is told so, and the page asks again by itself. Before, the Bet tracker showed no saved bets and said to sign in to keep them. A bet tracked meanwhile is offered to the account afterwards.
- Signed-in requests answer 503 with a time to retry while the database is down, not 500, and `/api/live` and `/api/health` no longer depend on the account.
- A pick that puts a condition on a win ("to win without conceding", "on penalties") is void: before, some were graded as a plain win.
- Picks on a match marked postponed or abandoned stay ungraded even when it is played the next day, as *How we grade* says.
- A break started on another device or in another tab now also closes a tab that uses less data, or that has the mixed accumulators open.
- During a break, search says so and until when, and lists no matches; a tab left open when the break started elsewhere closes at its next refresh.
- The *Best price* table of an opened match fits its column: the value (EV) figures were cut off at the side.
- A long team name on a *Follow* button no longer makes a small phone's page scroll sideways.
- Opening a match with bookmaker prices on a phone no longer makes the page scroll sideways.
- Changing your email address either happens or does not: a change cut off half-way no longer keeps the new address from being used.
- *Results*, *Performance* and *Data sources* no longer ask for a script file that does not exist when opened directly.
- *Service status* sees that results are being graded on a server that updates itself; it said "no answer yet" there.
- One word each: a bet is an *accumulator* (a *combo* on the Combos page) and its parts are *selections*. Pages, the assistant, share links, phone
  notices and CSV files no longer mix in "ticket", "slip" and "leg"; accumulators of one size are numbered *No. 1*, *No. 2*. Old links still work.
- The site opens in your device's light or dark theme until you choose one, and the menu has a *Theme* setting, on phones too. A browser that
  has been here before keeps the theme it had.
- Plainer words: pages no longer speak of slates, providers, the settlement ledger or Redis.
- *Remove limit* asks before it removes your monthly limit, and says when it is done.
- Starting a break closes the settings and shows until when the break runs.
- *What the numbers mean* shows the decimal price beside fractional or American odds and works one sum through; 60% is no
  longer called "about 1 in 2".
- *Data sources* says that the BetPredict Model is switched off while it is tested, and why, instead of "Not available".
- The bet tracker says "0 won · 0 lost · 4 pending" for a new bet, not "0/4 won".
- *Accumulators* has two sets of buttons, one for the day and one for *Daily*, *Mixed* or *Combos*, instead of one with two lit.
- Selections copied from an accumulator or a combo now end with "An estimate, not a guarantee. 18+.", as the builder's do.
- The builder no longer shows "Chance the prices imply" for selections from the same match, unless you enter your bookmaker's one
  price for the bet: it was worked out as if they were unrelated.
- A daily backup that could not run is made later the same morning; it was skipped until the next day.
- **Two-step sign-in.** Two recovery codes used at the same moment are now both used up; one could work again a day later. A code
  used while you turn two-step sign-in off no longer turns it back on.
- The accumulator builder and the assistant no longer put the same selection in twice when you replace one, which made the total
  odds too high.
- A sign-up that failed half-way no longer blocks its email address with "already registered".
- A notice for a phone that is switched off is no longer delivered after 23:00, nor accumulators once their day is over.
- **Taking a break.** Two breaks chosen at the same moment, say on two devices, now always leave the longer one. Too many wrong
  passwords or codes no longer stop you from starting a break.
- A bet tracked while your list is still loading, or while the connection is down, is kept and saved again. If it is not
  saved to your account yet, the page says so and offers to try again.
- Void picks no longer lower the hit rate on Results.
- The Bet tracker shows your biggest loss and longest losing run beside your biggest win and longest winning run. The notice
  about settled bets gives the amount lost, and Overview shows your latest settled bet, won or lost.
- The assistant points to our own help page, and asks you not to type personal details.
- Picks that ask for two things at once ("to win and both teams to score", "to win by 2+ goals") are void: they could be
  graded on one part. A score settles only a match of its own sport, and of its own day when teams meet twice in a row.
- On a phone, Results and an opened match show each pick as a card, with the result and the Slip button in view. So do
  the tables on Data sources and Performance. Other wide tables fade at the edge while there is more to the side.
- "What do these numbers mean?" stands beside the numbers. The menu fits smaller screens and shows when there is more below.
- Helplines come first on Responsible gambling, and searching for "help" finds that page.
- After an account form is sent, the keyboard focus goes to the answer. Matches are headings, and their buttons name the match.
- When only the statistics fail to load, pages say so instead of "no record". The edges of form fields are easier to see.
- During a break, a browser can no longer fetch predictions data that our host had cached.
- Keyboard and screen-reader users keep their place after *Track as placed*, after closing a form in the Bet tracker, and after
  removing a selection, a saved accumulator, a conversation, a followed team or a notice; they
  were sent back to the top of the page.
- The accumulator builder says when it cannot use a stake or price you typed, and what is allowed. A number past the limit
  used to vanish from the box, and the selections' own prices were used instead. Opening another accumulator clears it.
- A "team or draw" (double chance) selection on a ticket is graded from the final score when its tip has left the match.
- Notices to a phone: one about several matches no longer arrives after the first has started, and a match notice you
  closed in the app is not sent to your phone too. The setting says that signing in again turns them back on.
- During a break, matches could show for a moment while the account check was slow; the break now holds from the start.
  Offline, the notice about saved matches no longer stands above the break screen.
- On return visits the day's matches were often downloaded twice.
- The notice about settled bets no longer shows on the break screen.
- Admin's item count for Statarea no longer includes the coming days when some of its entries are dropped as malformed.
- The bot protection and its burst limit could be avoided by adding a slash or a capital letter to an address
  (`/api/slate/`); both forms are now protected.
- Escape with the search palette open over another dialog closed both, losing what was typed in the dialog. Only the one
  on top closes now.
- Two changes to one account at the same moment could undo each other, a self-exclusion break
  included; both now stay.
- The live site had no matches (25 December): with bettingexpert's fixture lists off since
  22 December, the slate dropped every match the remaining sources named. They now make the
  slate on their own.
- Escape pressed the moment a dialog, the phone menu, the search palette or the assistant opens
  closes it; on a busy device it could be lost. The search palette also closes with Escape when
  focus has left its search box.

**Added**
- *Combos* has 8 to 10 tickets a day when 16 or more matches qualify (it was 6 at most), and one for every two matches on a
  quieter day. A match is in one ticket only. If a match is taken off the list or postponed, a new ticket takes the lost
  one's place while matches are left, and says when it was added.
- *Total odds* in the accumulator builder: your bookmaker's one price for the whole bet, used instead of the selections' prices.
- Combos can be tracked as placed and shared by link, and the bet tracker lists them all under *Combos*. A tracked combo takes
  your bookmaker's one price for the whole bet (*Add odds*); the prices of linked selections are never multiplied.
- *Combos* on Accumulators: tickets of two or three football matches with three linked selections each, chosen from this
  season's results, with the figures behind them, an estimated chance and their own track record.
- *Share link* on BetPredict's accumulators: sends a link that opens that exact ticket, with its results. The preview in a
  chat app names the ticket and says 18+, not the picks.
- Bet tracker: set the most you want to stake in a month and see your tracked stakes against it. It blocks nothing, and asks
  every 30 days whether it still suits you. Kept in your account when signed in, otherwise in this browser.
- New page "What the numbers mean": chance, the bookmaker's margin, value (EV), accumulators, small samples and closing
  prices, in plain words with worked examples.
- The two notices can also come to your phone or computer while BetPredict is closed: tick *Also notify this device* under a
  notice you turned on (signed in; on an iPhone, install the app first). None at night, during a break, or on the day a
  tracked bet loses or the day after.
- BetPredict can be installed on a phone or computer like an app (*Install the app* in the menu). Without a connection
  it opens with the last matches you loaded, and says you are offline and when they were saved.
- A source's record page shows whether its percentages come true: the chance it gave its picks against how
  often they won, with sample sizes. Statarea is the only source that gives them; the others say so.
- Notices you can turn on: when a match you follow starts within the hour (Overview, *Following*), and when
  the day's accumulators are posted (*Accumulators*). Off by default, and silent during a break.
- Follow a competition from an opened match, as you can a team. *My teams* is now *Following* and lists both.
- Admin shows when a source was not fully read for today or a coming day, and which.
- A daily check that deletes accounts nobody has used for a set time (`POST /api/cron/accounts`). Off until
  the owner chooses the period; "Download my data" now shows when the account was last used.
- Draft PAIA manual (how to ask for our records), for administrators only until the legal pages are
  published. It names what the owner and their lawyer still have to supply.
- Accepting the terms of use: a box to tick at sign-up, and a question to existing accounts, also when
  the terms change (`POST /api/auth/terms`). Off until the legal pages are published.
- *Account settings* can change the account's email address (`POST /api/auth/email`): password, and a
  code with two-step sign-in on. Other devices are signed out; a break stays in force.

**Changed**
- The script every page loads first is 4 kB smaller: a match's details and the Tracker's reports load on their own.
- Draft *Privacy*, *Terms of use* and *Cookies and browser storage* pages, for administrators only until they are
  complete and approved. *Admin* lists what is still missing.
- `npm run third-party` (part of `verify` and CI) fails when the built site would load anything
  from another site or carries an analytics or advertising script; the daily live check fails
  when a page contacts another site.
- *Bet tracker* lists every mixed accumulator too (*Mixed*), lost ones included, and the Overview's
  record line counts daily and mixed accumulators apart.
  `GET /api/accumulators/history?kind=mixed` serves them.
- Source record: a page for each source with its hit rate, its yield where it gave real prices, its
  latest graded picks (wrong ones too) with when each was first seen, and the split by market and
  league. Open it from *Data sources*. `GET /api/source-record?source=` serves it.
- Predictions says when a day has no matches at all, and offers the next day that has some,
  instead of blaming filters nobody set. A sport with none that day offers all sports.
- `GET /api/slate?tickets=count` answers 200 with no matches, not 404, for one of the next two
  days with nothing saved yet.
- Statarea's tips for the next two days are read as well, so tomorrow and the day after list
  its matches too.
- The health check, the status page and the admin console report a slate with no matches.
- Follow teams: *Follow* on an opened match, a *My teams* filter on Predictions and a panel on
  Overview. The list is kept in the browser.
- Prices can be shown as decimal, fractional or American odds (*Odds format*, at the foot of the
  menu). The choice is remembered in the browser.
- Picks are locked at kick-off, with their prices. A pick first seen after the stated start is
  listed with the match but never graded or counted.
- New page "How we grade": when picks are published, where results come from, how each pick is
  marked and what counts in the record. An opened match shows when each pick was first seen and
  which picks their source changed or removed.
- Account settings has "Download my data": a JSON file of what BetPredict stores about the
  account, after the password. Data sources credits football-data.org, as its terms ask.
- On Predictions the model's and the bookmakers' badges stand apart from the experts', and a
  kick-off whose source states no time zone says "source time".
- The top bar's buttons keep their place while a page loads, and the Overview's panels fill
  their rows on a wide screen.
- On a wide screen Predictions shows three filters; the other five are behind "More filters",
  which counts the active ones.
- Percentages are written one way: "10–25%", not "10–25 %".
- Links to the Performance page call it "Performance", and the OpenLigaDB credit also reads in
  English.
- Results & history opens on the latest day with results instead of an often empty today.
- The assistant's disclaimer no longer names the AI model; the admin page shows the one in use.
- On phones an accumulator ticket starts about 170 px higher: the day and ticket pickers take one
  row each, and the note on when tickets are posted follows the ticket.
- Past days read "1 won · 0 lost" ("1W · 0L" on phones), and a match's expert count reads
  "2 of 2 experts: Arsenal", not "2/2 Arsenal".
- Every password box has a "Show" button, to check what was typed.
- The stake's currency picker in the builder is labelled, and its empty choice reads "None".
- Overview: "Upcoming" mentions matches awaiting a result only when there are some, and a source
  with items but no recorded run reads "Run not recorded", not "Not reported".
- An accumulator without an AI summary says so in one line, and "Mixed" can be opened when it has
  no tickets yet, to read why.
- The Responsible gambling page offers BetPredict's own break, with a button that opens it.
- Accumulators, the builder and the tracker link to that page for help, not to a UK charity only.
- Source names on the Overview no longer break mid-word: a status that does not fit goes below.
- The empty Bet tracker names the buttons that track a bet as they are now.
- The backtest tables show every column on a laptop, one table per row until two fit, and ranges
  of rates are written one way ("44–97%").
- The backtest's profit chart has a units scale, and says so when no pick had a price instead of
  drawing a flat line.
- Accumulators shows each size's estimated chance under it, and lists 10 legs or more apart as
  "Long shots" with a reminder that one losing leg loses the ticket.
- Predictions has one date picker instead of two: a strip from the past days through today to the
  next two. On every page the days now run oldest to newest, the same way as the arrows.
- The menu is grouped into Today, Your bets and Track record, with Responsible gambling always in
  view below, and it scrolls on short screens.
- Phones show the word "Snapshot" when the data is a saved copy, not only an amber dot.
- The Overview opens with today's top picks: up to five, each with its kick-off, estimated chance
  and who backs it. The six counters are folded into one line below.
- The Bet tracker's accumulator history lists 50 at a time with "Show more", and shows each
  accumulator as a card on phones.
- System health is now "Service status", linked from the footer: three plain checks for visitors,
  with the technical checks shown to administrators only.
- Data sources shows how many of each provider's graded picks won, with the sample size.
- Page titles are no longer cut short on phones, tablets and small laptops, and the current menu
  item shows the keyboard focus ring in the dark theme.
- The Builder's list marks which prices are BetPredict's own estimates ("fair", "est."), and the
  combined odds, stake and Save stay in view while the selections scroll.
- When the live data cannot be reached, the page says it is showing the last saved copy instead of
  "Today's slate is not published yet".
- Data sources describes the statistical model by its fit and leagues when its estimates are on the
  slate, instead of "Not yet fitted".
- The Builder and the comparison no longer show a bookmaker margin for fair prices.
- Helpline numbers are tap-to-call, and the help list reads as cards on phones.
- Email addresses typed at sign-in are no longer kept in the rate limiter's Redis key names.
- Assistant questions asked at once from two tabs of one conversation are both kept.
- Closing the assistant stops the answer it was writing, and one answer takes at most a minute.
- Imported accumulators are graded by the server; results sent by the browser are ignored.
- Statistics and the day list no longer show figures from before the latest settlement for up to
  35 minutes.
- Hit rates now sit beside what the odds of the same picks implied, small samples read "5 of 6"
  instead of "83.3%", and the accuracy bars are visible on the dark theme.
- The accumulator history opens on every result instead of wins only, and the Overview shows how
  many accumulators won out of all settled instead of the latest winner. The statistical model is
  badged "BP", not "AI", and legs backed only by bookmaker odds say "Bookmaker market only".
- Knockout games settle on the 90-minute score from football-data.org, not the score after extra
  time or penalties; team form and head-to-head use it too.
- Saved and tracked slips pay quarter-line totals (Over 2.75) as half wins and half losses, and
  grade European handicaps instead of voiding them.
- Half-time, first-half, corners, cards and one-team totals are no longer graded from the full-time
  score (they are void), and a "win or draw" result pick is graded as a double chance.
- Settlement no longer grades a match with the score of an earlier game between the same teams
  (a cup tie's first leg, a playoff game), and never grades a match before it has kicked off.
- Admin "Refresh now" and the host's daily cron script take the same lock as the scheduled updates,
  so two refreshes can no longer overwrite each other's slate. A refresh started while another is
  running is refused (admin) or waits, then skips (cron script).
- Settlement: a run stops asking result sources after four minutes and grades with what it has,
  instead of running into the hosting time limit and saving nothing. Slow sources are asked
  several days at once. The admin console shows such a run as partial, with what it skipped.
- Data fetching: a site that sends its page very slowly, or sends far too much, can no longer
  hold up the daily jobs. The time limit now covers the whole download, and pages over 8 MB are
  refused.
- Two-step sign-in: a code or recovery code can be used only once, even by two sign-ins sent
  at the same moment.
- Two-step sign-in: after ten wrong codes in an hour, the account accepts no codes for the
  rest of the hour, whichever address they come from.
- Sources whose terms of use forbid how BetPredict uses them (bettingexpert's fixtures and
  tipsters, SoccerVital, SportsMole) are now off by default, in the slate build and in
  settlement, and shown as "Off: terms of use". `SOURCES_PERMITTED` turns one back on once the
  owner has written permission; `SOURCE_TERMS=personal` keeps the earlier behaviour for a
  private site.
- Core Web Vitals: pages no longer jump while they load (layout shift ≤ 0.04 on every page on
  a throttled phone, from up to 0.18), and pages opened directly paint sooner (route chunks
  preloaded with the HTML; LCP 2.2–2.55 s → 1.5–1.9 s). Metric-matched fallback fonts,
  reserved space for late content, and a build plugin (`scripts/lib/route-preload.mjs`).

**Added**
- Every test file is type-checked (206 of 206, iteration 59); the exclusion list is gone.
- Forecast scores, assistant tool results and the settle store are typed (iteration 60); no casts or `any` needed to read them.
- No test file uses an explicit `any` (iteration 61); a ratchet test keeps it that way.
- A self-exclusion break now holds on the browser after sign-out (iteration 62): a `bp_break` cookie, enforced by the API, with the break screen shown signed out.
- The main chunk is about 3 kB gzip smaller (iteration 63): the assistant client and the command palette load on demand.
- Deleting an account during a self-exclusion break no longer frees its email for a new sign-up until the break ends (iteration 64); only a hash of the address is kept.
- The model-fit tests run in about 8 s instead of 12 s (iteration 65): `run` takes the number of bootstrap refits.
- The dynamic model's probability ranges come from simulated seasons, not resampled matches (iteration 66).
- bettingexpert regulation-time tips ("in ordinary time" totals, ice-hockey results) are graded only where the final score, which may include overtime, settles them for certain (iteration 67).
- Crashes in users' browsers reach the server log through `POST /api/client-errors` (iteration 68).
- CI checks Core Web Vitals (iteration 69): every page on a throttled phone profile must keep LCP within 4 s and CLS under 0.1 (`e2e/vitals.spec.mjs`, `config/budgets.json`).
- The Builder page no longer jumps down when the assistant button appears (iteration 70): its place is held while the assistant's status loads (CLS 0.062 -> 0.008 on a throttled phone).
- The fallback fonts are sized per weight to match Barlow, so fewer lines re-wrap when the web fonts arrive (iteration 71); the vitals log names the elements behind each layout shift.
- Every settle run records a `settle` job with its validation totals, shown in the admin console's run detail (iteration 72).
- The web app reads API errors from their standard problem-document members (`type`, `detail`), with the legacy `error`/`message` as the fallback (iteration 73).
- The fetch and settle steps write structured log lines with fields (`step`, `settled`, `matches`, ...) instead of free text, and logs default to readable text in a terminal (iteration 74).
- One register of open items, at the top of `ENTERPRISE_PROGRESS.md`; the older status files are kept as history and point to it (iteration 75).
- Mixed tickets get AI summaries too: ticket 1 of the four smallest sizes in each batch (`ACCA_MIXED_AI_MAX`), with each leg's day in the prompt (iteration 76, B-13).
- **Changed:** API errors no longer repeat their code as `error` and their text as `message`; read `type` and `detail` (iteration 77). Account and sign-in errors in the app now read those too.
- The accumulator builder shows your slip and saved accumulators straight away; only the list of matches waits for the slate (iteration 78).
- 26 more test files are type-checked (166 of 206); two test-data bugs it found are fixed
  (iteration 58).
- 21 more test files are type-checked (140 of 206), and two incomplete app types were fixed on
  the way (iteration 57).
- The tests are type-checked (`tsconfig.tests.json`, run by `npm run typecheck`): 119 of 206
  files now, the rest listed and allowed only to shrink. The cron routes refuse to start with a
  store that has no lock calls (iteration 56).
- The Vite, ESLint and Playwright config files are type-checked strictly (iteration 55).
- `rebuild-accas` refuses an unusable snapshot file with its problems, and a stored summary that
  is not `{ rev, at, value }` is recomputed instead of served (iteration 54).
- Model probabilities now have 95% ranges: `model:fit` stores 100 refits on resampled matches,
  and model EV gets a range and verdict like market EV (iteration 53).
- Closing-line value: each match keeps its last bookmaker snapshot before kick-off
  (`closing`), and the backtest reports, overall and per provider, market, league and sport,
  how priced result picks compare with that close (mean CLV and the share that beat it).
  Over/under picks count too when their line is the closing totals line (football).
- A track record longer than 31 days: each settle run archives every retained day's graded
  predictions (`archive:ledger:{date}`, no expiry), and the backtest adds the archived days
  before the window, counting each fixture once. The dashboard says how far back it goes.
- The track record grades Asian and European handicap, draw no bet and double chance tips
  from the final score; quarter lines can be half won or half lost, and the backtest prices
  them exactly (`gradeTip` in `shared/predictions.mjs`).
- bettingexpert tipsters (`bet`) as an expert source: the community tips on the match pages of
  listed fixtures (up to 40 a run, busiest first), in every market, including Asian and European
  handicap, draw no bet and double chance; markets the app has no name for are kept under
  "Other". One pick per market (the majority) at the median quoted price
  (`scripts/lib/bettingexpert-tips.mjs`).
- Self-exclusion ("Take a break" in account settings): a signed-in user closes predictions,
  statistics, accumulators and the assistant to their account for 24 hours to a year. The API
  enforces it (403 `self_excluded`, `POST /api/auth/self-exclusion`); the app shows a break
  screen with support links. A break can be lengthened, never shortened or ended early.

- Bot protection on the public prediction reads (`server/bot-guard.mjs`): requests without a
  User-Agent or from HTTP automation libraries get 403 `automated_client`, and more than
  `BOT_BURST_LIMIT` (40) reads per client in 10 s get 429. `BOT_GUARD=block|log|off`
  (default `block`); refusals are logged and counted in `/api/metrics`. Health checks, cron,
  auth and signed-in routes are not affected.

- Backtesting dashboard: `GET /api/backtest` and a Backtest panel on the Analytics page,
  filtering every graded prediction in the stored history by sport, league, market, provider
  and date range, with hit rate, flat-stake yield and profit (each with a 95 % interval where
  it applies), breakdown tables and a running-profit line. Filters are kept in the URL.

- Expected value with confidence intervals (`shared/value.mjs`): The Odds API ingestion
  publishes a 95 % interval across bookmakers for each outcome and the best price per outcome;
  the match details show EV for every bookmaker or quoted result pick with a +EV / −EV /
  Unclear / No interval verdict, and a best-price table (implied vs estimated probability,
  fair odds, EV). +EV is claimed only when the whole interval is above zero.

- `shared/logger.mjs`: one structured JSON logger for the API, the pipeline library and the
  browser, with `LOG_LEVEL`, `LOG_FORMAT=pretty` and redaction of secret-looking fields.
  Source scrapers, the odds API, Redis errors, the model loader, server start/stop and the UI
  error boundary log structured events instead of free text; ESLint forbids raw `console`
  calls in application and library code.

- `tsconfig.strict.json`: a strict (`strict` + `noImplicitAny`) type check, run by
  `npm run typecheck`, for a growing list of files. The money, odds, EV, score-matrix,
  ratings, dates and logger modules pass it with no explicit `any`.

- Feed validation (`scripts/lib/feed-validation.mjs`): every scraped source, bettingexpert
  fixtures and The Odds API events are checked before they reach a slate. Malformed entries are
  quarantined, bad tips and impossible prices removed, and the source's report and the Data
  sources page say how many.

- `Idempotency-Key` support for POST/PATCH on the accumulators, conversations and admin APIs
  (`server/idempotency.mjs`, Redis-backed): a retried request replays the first answer. The app
  keys accumulator creation by its local id and retries it once on a network failure.

**Changed**
- Final scores are validated before they settle anything (whole numbers 0–999, real names and
  dates). When two results sources disagree, the first in collection order now stands (the
  APIs before scraped pages) instead of the last, a manual override always wins, and each
  disagreement is logged (`result_conflict`).
- Every `/api` error is an RFC 7807 problem document (`application/problem+json`): `type`,
  `title`, `status`, `detail`, `instance` and `requestId`, with the old `error` code and
  `message` kept as extension members (`server/problem.mjs`). A failed cron step is now
  `500 cron_step_failed` (its run status was the string `"error"` in `status`).

## Unreleased (branch `vercel/deploy`)

Plan IDs (V-nn) refer to `docs/vercel/PLAN.md`.

**Added**
- The API can run as one Vercel Function: `api/index.mjs`, `server/vercel.mjs` and
  `vercel.json` (rewrites, SPA fallback, the front end's security headers) (V-1).
  `server/build.mjs` assembles the app for both the container route and Vercel; the
  container route is unchanged.

- The refresh steps can run inside the API process, for Vercel. In-process steps keep the
  shared Redis client open, and an unsaved slate fails the run (V-3). Vercel never creates
  the auto-updater (V-2).

- Scheduled endpoints `POST /api/cron/fetch` and `POST /api/cron/settle`. They need a bearer
  `CRON_SECRET`, share the refresh lock with the auto-updater, skip a fetch while the slate is
  fresh, and write `cron:<task>` job records (V-4).

- On Vercel the scheduled steps write no files. `npm run build:vercel` leaves the committed
  data snapshot out of the build, so the front end never falls back to an old slate there
  (V-7).

- On Vercel, AI ticket summaries are written by `POST /api/cron/summaries` in batches that
  fit the time limit and continue where the last stopped. Until then a ticket says its summary
  is still being written (V-5).

- Vercel Schedules in `vercel.json`: fetch hourly at :01 (00:01 is the midnight build),
  settle at :31, summaries every 15 minutes from 00:00 to 03:45, Africa/Johannesburg. A
  switched-off GitHub Actions fallback (`.github/workflows/schedule.yml`) is ready (V-6).

- An unreachable Redis fails a request in about 20 ms (refused) or 10 s (no answer), not 39 s:
  a client that never connected retries once. Reconnects after a drop keep the old schedule
  (V-8).

- `engines.node` is `>=20.12 <23`, so Vercel builds on Node 22 like CI and Docker, not 26 (V-14).

- `npm run redis:dump` / `redis:dump-restore` (`scripts/redis-dump.mjs`): a logical backup that works on managed Redis such as Upstash, with checksum, a refusal to overwrite, and a refusal to write to a remote host unless asked. Drilled against production on 2026-12-10 (V-12).

- Daily off-site Redis backup (`POST /api/cron/backup`, schedule `backup-daily`) into a private Vercel Blob store in another region, keeping 30; `npm run redis:backup-fetch` downloads the newest (V-12).
- `npm run vercel:rollback-drill`: rolls production back and forward again, checking health at each step.
- Branch pushes no longer make Vercel preview deployments (`git.deploymentEnabled`: only `main` deploys); old previews were removed.
- `main` is protected on GitHub: changes merge only through pull requests with green `secrets`, `verify`, `e2e` and `image` checks, admins included; no force pushes or deletion.
- Previews have their own database: Redis Cloud `betpredict-redis-preview` (free, 30 MB, iad1), connected to preview only. Production's Upstash database is connected to production only, so tests on a preview never touch live data (V-18).
- `npm run loop:ship`: a loop ships its own work. It pushes the loop branch, opens a pull request, waits for the four required checks, merges when they are green (never `--admin`), then checks that production serves the merge and is healthy. Loop prompts run it after each commit (owner's rule, 2026-12-11), and loops no longer `git add -A`.
- `npm run loop:branch`: every Ralph loop run gets its own `loop/<task>-<start time>` branch cut from `main`, created in iteration 1 and reused after; the loop prompts run it first in every iteration. `main` deploys production (the repo is connected to Vercel), so loops never commit to it.

**Security**
- `.vercelignore` keeps `.env` and backups out of Vercel CLI uploads. The CLI's defaults
  skip only `.env.local` (V-1).

## Unreleased (branch `ralph/hardening`, not yet merged to `main`)

### 2026-12-09, loop 3: operations, deployment and security automation

**Added**
- Startup configuration checks (`server/config.mjs`): every setting is validated before the
  server listens, and a malformed value stops it with `config_invalid` naming the setting (B-23).
- Access log: one JSON `request` line per API call, without query strings (B-24).
- `GET /api/metrics` (Prometheus text, behind `METRICS_TOKEN`) with request counts and latency
  by route template, data freshness, store and auto-update state, and process health (B-24).
- `GET /api/live` liveness check, separate from the `/api/health` readiness check (B-24).
- Production container: multi-stage `Dockerfile`, non-root, no package managers at runtime,
  `HEALTHCHECK`; `docker-compose.yml` with Redis (AOF) (B-25).
- CI jobs: `image` (build, smoke test, Trivy scan) and `secrets` (gitleaks over the whole history) (B-25, B-26).
- Docs: ARCHITECTURE, API, DATABASE, DEPLOYMENT, OPERATIONS, SECURITY, TESTING,
  TECHNICAL_DEBT, ENTERPRISE_AUDIT, ENTERPRISE_ROADMAP, and this changelog.
- Admin audit trail: every admin change of a user, source or setting, and every refresh an admin
  starts, is stored with who, when and the values before and after; `GET /api/admin/audit` and an
  "Admin changes" panel in the console (B-31-a).
- Optional two-step sign-in (TOTP, RFC 6238) with 8 single-use recovery codes, server side:
  `POST /api/auth/mfa/setup`, `/enable` and `/disable`, a `code` field on sign-in, and the `MFA_KEY`
  setting that encrypts the secrets. New dependency `otpauth` (MIT). Screens follow (B-31-b-1).
- Failed sign-ins and password checks are logged as `auth_failed` security events (reason, action,
  client address, request id; never the email, password or code) and counted in
  `bp_auth_failures_total{reason}`, with two alert rules in OPERATIONS.md (B-40).
- Two-step sign-in screens: the sign-in dialog asks for a code after the password; Account
  settings sets it up (key, link for an authenticator app, first code, recovery codes shown once)
  and turns it off; the admin users table shows who has it on (B-31-b-2).

**Changed**
- `CORS_ORIGIN` unset in production now means no cross-origin readers (was `*`) (B-17).
- Type check (`tsc --checkJs`) covers `server/` and `scripts/` as well as `shared/` (B-19).
- `docs/operations.md` became `docs/BACKUP_AND_RECOVERY.md`, with recovery objectives added.

**Fixed**
- The admin page's warning figures ("Backup: Off", "Without a price") are shown in the warning
  colour, and the top bar no longer runs under the open assistant on a tablet-sized screen.
- The top bar's Sign in button had no accessible name on screens up to 720 px (B-42).
- Keyboard focus no longer drops to the page in the two-step sign-in steps; the code hint is
  linked to its field (B-43).
- Rate limits are counted in Redis and shared by every API process, so replicas no longer multiply
  them (sign-in included); if Redis fails, each process counts on its own and warns once (B-29).
- The slowest UI tests no longer time out on a loaded machine: their role queries skip Testing
  Library's per-candidate visibility walk (about 1 s per query) and check visibility on the matches
  only (`tests/ui/queries.js`, B-15).
- The refresh lock is released with an atomic compare-and-delete: a holder whose lock expired
  and was re-taken can no longer delete the new holder's lock (B-30).
- No sideways scrolling at 320 px: the day strip's screen-reader text stays inside the strip and the
  day switch wraps (B-33). The selected day's labels and sport-tab counts reach 4.5:1 in both themes (B-34).
- The phone e2e checks could never fail (they compared with `innerWidth`, which Chrome widens with
  `isMobile`); they now use the layout viewport and a fixture with a scrolling day strip (B-36).
- `/api/slate` and `/api/accumulators/history` are serialised and gzipped once per cache period, with a
  strong ETag and 304 for `If-None-Match`. `/api/slate` at concurrency 10: p50 993 → 81 ms (B-37).
- `/api/stats`, `/api/accumulators/history` and `/api/dates` no longer recompute on every request;
  concurrent requests share one build. Warm `/api/stats` at concurrency 10: p50 2,020 → 81 ms (B-32).
- The site's offline fallback served snapshots frozen at build time; it now gets the ones
  fetch and settle write through the day (B-27).
- Listing a user's saved accumulators or conversations made one Redis round trip per record;
  now one pipelined batch (median 55.7 → 5.6 ms for 200 on local Redis) (B-28).

### 2026-12-09, loops 1 and 2: data integrity and accounts

- Exact decimal money arithmetic in integer minor units (B-01).
- Record and index writes in one transaction; the per-user limit holds under races (B-02).
- Sign-up throttle, 5 an hour per address (B-03).
- Revisions and stale-edit checks on saved accumulators (B-04); compare-and-set in Redis, safe
  across API processes (B-20).
- `X-Request-Id` on every response (B-05).
- `tsc --checkJs` over `shared/` (B-06).
- Redis backup and restore scripts, rehearsed, and a runbook (B-07).
- Audit trail for stake, cash-out, currency and placement edits on tracked bets (B-08).
- Settlement idempotency pinned by tests (B-09).
- e2e (Playwright) in CI; CI on every branch with a Redis service for integration tests (B-16).
- User deletion in one transaction (B-18).
- Change password and delete my account, in the API and the UI (B-21, B-22).

## Earlier

Feature work before the hardening branch (sources, settlement, accumulators, the assistant, the
admin console, mixed tickets) is described in `BUILD_STATUS.md` and the git history up to `38957a4`.
