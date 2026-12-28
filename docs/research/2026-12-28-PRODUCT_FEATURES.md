# What comparable products offer that BetPredict still does not (second pass)
_Researched 2026-12-28 · question: after the 2026-12-22 backlog was mostly built, which features of tipster, statistics, odds and bet-tracking products are still missing, and which legal feeds could supply the data they need? Use: a ranked backlog for the owner (review iteration 166)._

## Answer

Most of the earlier backlog is built. What is left falls into three groups:

- **Data BetPredict already holds but does not show**: goal trends per team, losing runs, and what a person's own bets were expected to win.
- **Proof an outsider can check**: the record is honest but self-reported. A pre-kick-off fingerprint would let a reader check it.
- **Paid data**: line-ups, injuries, corners, cards and South African football. No free feed was confirmed to supply these for a public site; each needs an owner decision and written terms.

**Main caveat:** every product, feed and research page below was seen **only as a web-search summary**, never opened, except four GitHub READMEs. This environment refused the product hosts tried. **Every external claim is therefore unverified unless marked "read".** Claims about BetPredict come from the code on 2026-12-28.

## The 15 items of 2026-12-22

| # | Item | Status |
|---|---|---|
| 1 | "How we grade" page and "first seen" times | Built (122; picks locked at kick-off, 123) |
| 2 | Odds formats | Built (124) |
| 3 | Favourite teams and competitions | Built (125, 145) |
| 4 | Notices | In the app (146) and to a phone (151, 152) built. **Email not built**: needs a paid provider (register) |
| 5 | Record page per source | Built (131; stated chances checked, 147) |
| 6 | "What the numbers mean" | Built (154) |
| 7 | Opening and closing price on an opened match | **Not built.** `forecasts.market` and `closing` are stored; no component shows them for a match. The closing line appears only in the backtest |
| 8 | Mixed tickets in the track record | Built (132) |
| 9 | Personal monthly limit and review | Built (155) |
| 10 | Share a ticket | Link built (156). A picture drawn per ticket was left out |
| 11 | Injuries and line-ups | **Not built**: needs a feed (item 11 below) |
| 12 | Installable, offline | Built (148) |
| 13 | Season simulations | **Not built** |
| 14 | Full price-movement chart | **Not built** |
| 15 | Public `/api/v1` with OpenAPI | **Not built** (in the register) |

Also built since: same-match combos (157, 158) and one price for the whole bet (159). Items 7, 13, 14 and 15 stand as written there and are not repeated below. Item 7 is still cheap and needs no new data where an odds key is set.

## Findings

### 1. Trust: verified records, timestamps, losses

- **TipsAudit** publishes predictions with closing prices as open data, with daily snapshots on Zenodo. Its maintainer says the row hash proves *what* was logged but not *when*; the dated snapshots supply the time, and 81.4% of played rows first appear in a snapshot dated before kick-off ([maintainer's post](https://discuss.huggingface.co/t/football-soccer-predictions-logged-before-kick-off-with-pinnacle-closing-prices-and-bookmaker-margins-cc-by-4-0/191224)).
- **OpenTimestamps** gives a file a proof of existence through public calendar servers and the Bitcoin blockchain. Confirmation takes a few hours, and verifying needs a local Bitcoin node (**read**: [client README](https://github.com/opentimestamps/opentimestamps-client)). A hash proves neither that a record is complete nor that it is good.
- **Betstamp** calls a bet verified when its price was available at a sportsbook at entry ([SiGMA](https://sigma.world/news/tipsters-verified-performance-is-new-trust-layer/)).
- **Losses.** Betshoot advertises win and loss streaks with yield and full tip history on tipster profiles ([Betshoot](https://www.betshoot.com/editors/)). Another article says tipping services usually show only winning streaks ([geegeez](https://www.geegeez.co.uk/the-ups-and-downs-of-tipping-services/)). No description of Tipstrr's or Blogabet's losing-run figures was found.
- **BetPredict today:** first-seen times, locked picks, ranges, sample sizes and closing-line value are all present. There is no external witness and no longest losing run per source. The tracker's *Highlights* show biggest win, longest odds landed, best winning streak and current run (`src/pages/Tracker.jsx`), but **not the longest losing run**.

### 2. Match-page depth

- **Forebet** lists weather, team comparison, "next matches difficulty", injured players, trends, and card and corner predictions, all free ([main features](https://www.forebet.com/en/main-features)).
- **FootyStats** team pages split over 2.5 and both-teams-to-score into overall, home and away ([example](https://footystats.org/clubs/brighton-hove-albion-fc-209)).
- **Flashscore** shows predicted line-ups that take injuries and cards into account ([announcement](https://www.flashscore.com.ng/news/soccer-premier-league-pre-match-football-content-boost-flashscore-introduces-predicted-lineups/fw2Jv6j5/)). **Sofascore** offers line-ups, head-to-head and team news ([Sofascore](https://www.sofascore.com/news/football-lineups-and-head-to-head-stats-your-ultimate-match-preview-tool)).
- **BetPredict today:** table position, points, goals, last five and this season's meetings. `addMatchStats` already downloads every finished match of each covered competition, so trends need **no extra request**.

### 3. Bet trackers

- **Pikkit** is reported to show closing-line value per bet and expected profit ([review](https://pod-mu.vercel.app/blog/pikkit-pro-review)).
- **Scanning is the usual entry method.** Parlay Tracker reads a slip photo, matches each line to a game and lets the user correct the text ([App Store](https://apps.apple.com/app/id6817018215)). BetLog reads the text on the device ([App Store](https://apps.apple.com/us/app/id6761331877)).
- **Statements can help.** In a simulated-betting study by the Australian government's behavioural economics team, people shown an activity statement bet less ([report](https://www.pmc.gov.au/sites/default/files/2025-06/better-choices-online-wagering-report_0.pdf)). A field study of 1,015 online gamblers reported lower spending after personal feedback on money and time (Auer and Griffiths; a summary did not say which of the returned papers it was, so check before citing).
- Those studies concern gambling operators, so any effect in a voluntary tracker is an inference.

### 4. South Africa and elsewhere in Africa

- **Booking-code converters** are the visible regional feature: Betloy is said to cover Hollywoodbets, SportyBet and Betway ([Nairametrics](https://nairametrics.com/2026/06/16/from-lagos-to-nairobi-how-bet-code-conversion-is-solving-africas-cross-bookmaker-problem/), [Oddschecker Nigeria](https://www.oddschecker.com/ng/betting-guide/best-booking-code-converters-in-nigeria-transfer-slips-to-melbet)). See *Not recommended*.
- **Superbru** runs free score-prediction pools, including the DStv Premiership, Currie Cup and Rugby Championship. An exact score earns 3 points, a close one 1.5 and the right outcome 1. Some pools have cash prizes or free bets from a bookmaker ([DStv Premiership](https://www.superbru.com/dstv_premiership/?p=12476516)).
- **Low data.** Bet9ja launched a browser-based Lite version for older phones and slow connections ([Focus Gaming News](https://focusgn.com/africa/bet9ja-rolls-out-mobile-lite-to-expand-betting-access-across-nigeria)). Hollywoodbets and Betway South Africa are reported to offer data-free use ([SiGMA](https://sigma.world/news/how-data-free-betting-is-changing-africas-gambling-industry/)). South Africa is reported 31st of 45 African countries for the cost of 1 GB ([ITWeb](https://www.itweb.co.za/article/data-prices-ease-but-affordability-gap-persists/j5alrvQAz86vpYQk)).
- **BetPredict today**, measured on the committed 10 December snapshot (256 matches, `packLegs`, gzip): the day's data is about 66 kB, of which **about 30 kB is mixed tickets**. A search of `src` found only `src/pages/Accumulators.jsx` reading them, yet every page downloads them. An open, visible tab asks again every 15 minutes.

### 5. Calendar and live scores

- **FotMob** has "Add to calendar" for a team, with Apple, Google, Outlook and ICS ([example](https://www.fotmob.com/teams/9919/synccalendar)). Flashscore UK says it has no calendar export ([FAQ](https://www.flashscore.co.uk/faq/capabilities)).
- Live scores are standard in score apps. One study linked higher-risk gambling with **in-play betting and cash-out**, but found no group difference for multi bets ([Journal of Behavioral Addictions, 2026](https://real.mtak.hu/239032/1/2006-article-p509.pdf)). A score shown without prices is not in-play betting, but it is close enough to need care.

### 6. Data feeds and what their terms say

Prices and terms as reported on 2026-12-28. **None was read directly; get written confirmation before paying or publishing.**

| Feed | Could supply | Cost | Republishing |
|---|---|---|---|
| [football-data.org](https://www.football-data.org/pricing) (in use) | Free: 12 competitions, delayed scores. Deep Data: line-ups, substitutes, scorers, bookings, squads. Corners not confirmed | €0; livescores €12 a month; Deep Data €29; odds add-on €15 | Credit required. Its [blog](https://www.football-data.org/blog) says free access is for **non-commercial use only**; the 2018 [terms](https://www.football-data.org/client/register) do not say so. `docs/GO_LIVE.md` already tells the owner to ask them |
| [API-Football](https://www.api-football.com/pricing) | Injuries, line-ups and match statistics where covered; cards and corners not confirmed | Free: 100 requests a day, limited seasons. Paid prices conflict ($10 to $19 a month to start) | [Terms](https://www.api-football.com/terms): use in apps and websites allowed, resale forbidden, and use for **"betting platforms"** may need extra licences from rights holders. Ask whether a tips site counts |
| [Sportmonks](https://www.sportmonks.com/football-api/plans-pricing) | Line-ups with a "confirmed" flag, statistics, events | Free: Danish Superliga and Scottish Premiership. Paid from €29 or €34 | [Terms](https://www.sportmonks.com/terms-of-service/) require written consent to distribute and speak of non-commercial use; its [integrity page](https://www.sportmonks.com/integrity-support/) allows showing data to your own users. **They conflict** |
| [The Odds API](https://the-odds-api.com/sports-odds-data/betting-markets.html) (supported) | Corner and card **prices** (`alternate_totals_corners`, `alternate_totals_cards`), not results. Closing odds: BetPredict's own last snapshot, or [historical odds](https://the-odds-api.com/historical-odds-data/) | Historical odds on paid plans only | [Terms](https://the-odds-api.com/terms-and-conditions.html): display in websites is encouraged, commercial use included; no resale as a feed; credit optional. **The clearest terms found** |
| [TheSportsDB](https://www.thesportsdb.com/docs_terms_of_use.php) (supported) | Lists the [South African league](https://www.thesportsdb.com/league/4802); line-ups and statistics there not confirmed | Free key; paid tier for livescores | No resale; forum posts expect commercial users to pay; artwork has its own licences |
| [OpenLigaDB](https://github.com/OpenLigaDB/OpenLigaDB-Samples) (in use) | German results | Free | Results can be edited by any signed-in user for six days (**read**). Licence not confirmed in this pass |
| [openfootball](https://github.com/openfootball/football.json) | Fixtures and results of large European leagues; a cross-check, no line-ups or cards | Free | States "public domain" (**read**). Its upstream files have no automatic daily update |
| [StatsBomb open data](https://github.com/statsbomb/open-data) | Past events and line-ups of selected competitions | Free | For research; name and logo required (**read**). Not a live feed |

No feed was confirmed to supply line-ups, cards or corners for South African football.

## Ranked backlog

Effort: S = one short iteration, M = one full iteration, L = several.

| # | Item | Who offers it | User value | Effort and files | Gambling risk and guard | Depends on | Build now? |
|---|---|---|---|---|---|---|---|
| 1 | **Goal trends on an opened match**: each side's share of games over 2.5, both teams scoring and clean sheets, all and at this venue, as "7 of 11"; days since the last game | FootyStats, Forebet | High: explains the totals and both-to-score picks shown beside it | **S–M.** A pure function beside `teamForm` in `scripts/lib/match-stats.mjs`; rows in `src/components/MatchStats.jsx`; watch the slate budget in `config/budgets.json` | Low. Counts, small-sample flag, "past results do not predict" | Matches football-data.org covers | **Yes** |
| 2 | **"Expected and actual" in the Bet tracker**: wins the prices implied against wins, total cost, and the longest losing run beside the best winning one | Pikkit (expected profit); activity statements | High: the honest answer to "am I good or lucky?" | **S–M.** `summary.impliedChance` exists per priced bet; add to `shared/bet-history.mjs`; `Highlights` and the report in `src/pages/Tracker.jsx` | **Lowers risk**: today's highlights show the best win, odds and winning streak, but not the longest losing run. Say that implied chances include the margin; never a target or advice; no notice about it | – | **Yes** |
| 3 | **Losing runs on the record pages**: longest and current run without a win, per source and accumulator size | Betshoot | High for trust; shows what a hit rate feels like | **S.** `sourceReport` in `scripts/lib/track-record.mjs`; `src/pages/SourceRecord.jsx`; record by size in `src/pages/Accumulators.jsx` | Low. Never "due a win"; say that runs do not predict the next pick | Order by kick-off, then by time first seen | **Yes** |
| 4 | **A record outsiders can check**: a fingerprint of each day's posted tickets and own forecasts, published before the first kick-off, with a download to compare | TipsAudit; OpenTimestamps | High: turns "trust us" into "check it" | **M.** Hash at posting (`scripts/fetch-predictions.mjs`, `scripts/lib/store.mjs`), a read route in `server/app.mjs`, a section in `src/pages/HowWeGrade.jsx` | Low. Say what it does not prove; never "audited". Leave other sources' picks out of the download (their terms) | An outside witness: OpenTimestamps servers or a public repository (**owner**). Lasting history needs the deferred production database | **Partly**: fingerprint and download yes; witness after the owner chooses |
| 5 | **Less data per visit**: send mixed tickets only to the page that shows them; a "Use less data" switch (system fonts, no automatic refresh), on by itself when the browser asks to save data | Bet9ja Lite | High on prepaid data: the day's download nearly halves on the sample | **M.** `/api/slate` in `server/app.mjs`, `src/lib/api.js`, `src/hooks/useAutoRefresh.js`, `src/pages/Accumulators.jsx`, and `SAVED_URL` in `scripts/lib/service-worker.mjs` so offline still works. A new stored choice goes in `shared/legal.mjs` | None | – | **Yes** |
| 6 | **Your open bets that share a match**: "Arsenal v Leeds is in 3 of your open bets, R150 staked" | No product source found; BetPredict's own idea | Medium–high: people read three slips as three chances | **S.** Group open bets by `matchKey` (`shared/slip.mjs`); show in `src/pages/Tracker.jsx`. The comparison tool already does this for up to 3 saved accumulators | **Lowers risk.** State the fact; do not suggest cashing out or hedging | – | **Yes** |
| 7 | **Add to calendar**: a followed match, or a ticket's kick-offs, as an `.ics` file | FotMob | Medium: a reminder with no account or permission | **S.** One function in `src/lib/`, buttons in `src/components/MatchDetails.jsx`; `downloadText` in `src/lib/csv.js` does the download | Low. Teams and time only, no pick, price or link to bet; not during a break | Matches with `kickoffUtc` | **Yes** |
| 8 | **Paste your slip**: paste the text of a placed bet, check the matches found, then track it | Parlay Tracker, BetLog, Zort (photo) | Medium–high: typing long slips is the tracker's main cost | **M–L.** `findSelections`, `teamFits` in `shared/slip.mjs`; a dialog in `src/pages/Builder.jsx`. No AI and no upload. Real slip texts are needed as test data | Low–medium. For bets already placed; no booking codes; nothing guessed silently | Sample slips from the **owner** | Yes, once samples exist |
| 9 | **League page**: full table, recent results, next matches and that league's graded record | FotMob, Forebet | Medium: a reason to visit that is not a bet | **M.** Tables and results are already fetched in `scripts/lib/match-stats.mjs` but not stored whole; needs a stored record, a route and a page | Low | football-data.org's answer on public use | Yes |
| 10 | **Your own calls**: give your chance for a match before kick-off, then see how often you were right, beside the market and the model | Superbru (scores, not chances) | Medium: practice at judging chances without money | **M–L.** Per-user record in `scripts/lib/db.mjs` (with `deleteUser`, `server/account-export.mjs`, `shared/legal.mjs`), scoring from `scripts/lib/stats.mjs`, a page | Medium. No prizes, public ranking, streak rewards or prompts to bet your call; off during a break | **Owner**: is a game wanted? | Yes, after that decision |
| 11 | **One paid statistics feed**: line-ups and absences on the match page, then cards and corners that can be graded, which combos leave out today | Forebet, Flashscore, Sofascore | High | **L.** A provider module like `match-stats.mjs`, an entry in `shared/sources.mjs`, then `shared/match-combos.mjs`, `gradeTip` in `shared/predictions.mjs`, `scripts/lib/results.mjs` | Low for team news; medium for more combo markets | **Owner**: cost, and written terms for a tips site | No |
| 12 | **South African football, then rugby** | Superbru; Sofascore and FotMob list the league | High for the home audience | **M–L.** Fixtures and results sources, club aliases in `shared/identity.mjs`; rugby also needs a new sport and grading rules | Low | **Owner**: a feed. The Odds API's South African coverage was not confirmed; only the Six Nations was seen for rugby union | No. First list which local matches appear today |
| 13 | **Current score on followed matches and open tickets** | Every score app | Medium | **M.** Status and score from football-data.org in `scripts/lib/match-stats.mjs`; `src/components/MatchRow.jsx` | **Medium.** Score only: no live prices, cash-out hints or goal alerts; not on by default | Free scores are delayed; live ones €12 a month (**owner**) | Partly, with delayed scores labelled |

### Two corrections found on the way

- **BeGambleAware.** GambleAware is reported to have closed on 31 March 2026, with its website kept up for at least 12 months, to about March 2027 ([iGaming Expert](https://igamingexpert.com/regions/europe/gambleaware-website-live-temporarily/)). The assistant still sends people in difficulty there (`server/assistant.mjs`, line 277), as does the top of `README.md`. Point the assistant to the app's own Responsible gambling page, which lists helplines by country, South Africa's included. This is small and should not wait for the backlog.
- **football-data.org.** The "non-commercial" sentence in its blog strengthens the question in `docs/GO_LIVE.md`. `shared/sources.mjs` still says no attribution or commercial terms were found; both are now known or reported.

## The five to build first

1. **Goal trends on an opened match** (1): the largest gain in match depth, from data already downloaded.
2. **Expected and actual in the Bet tracker** (2): balances highlights that now lean towards wins.
3. **Losing runs on the record pages** (3): small, and few tipster products were found to show it.
4. **Less data per visit** (5): mixed tickets are nearly half of the day's download on the sample, on every page.
5. **A record outsiders can check** (4): start with the fingerprint and download; the owner chooses the witness.

Item 6 is small enough to go with item 2. Items 11 and 12 matter most to users after these, but wait for a feed.

## Not recommended, and why

- **Booking-code converters or codes on tickets.** Popular in Africa, but they send people to bookmakers to place a bet, which README rules out and which raises the promotion question under the National Gambling Act.
- **Bookmaker account sync** (Pikkit, Juice Reel). Needs people's bookmaker sign-ins or a data partner; no South African support was found.
- **Slip photos sent to an AI model.** Slips can carry account details, and the free AI allowance is already shared out. Pasted text (item 8) avoids both.
- **Prize pools, public rankings of users, streak rewards.** They reward volume and risk; a prize may also raise a legal question.
- **Live prices, in-play tips, goal alerts, cash-out advice.** In-play betting and cash-out are the features linked to higher risk in the study above.
- **"Falling odds" lists and value alerts.** Urgency, against the data rules.
- **Scraping Sofascore, Flashscore, FotMob or Forebet** for line-ups or corners. Their terms were not read and no permission exists.
- **Card and corner tips before a feed can grade them.** They could not be settled honestly.
- **Weather and referee figures.** Offered by Forebet and [4score](https://4score.ru/en/info/features/match-stats/), but no evidence was found that they improve a forecast here.

## Unverified or open

- **Everything external except the GitHub READMEs marked "read".** Search summaries can be old or wrong, and several sources are marketing or affiliate pages.
- Hosts to allow so the claims can be checked:
  - **Feeds first:** www.api-football.com, www.football-data.org, docs.football-data.org, www.sportmonks.com, docs.sportmonks.com, the-odds-api.com, www.thesportsdb.com, www.openligadb.de.
  - **Products:** www.forebet.com, footystats.org, www.fotmob.com, www.flashscore.co.uk, www.sofascore.com, www.superbru.com, apps.apple.com, www.betshoot.com, discuss.huggingface.co, zenodo.org, sigma.world.
  - **Research and help:** www.pmc.gov.au, real.mtak.hu, pmc.ncbi.nlm.nih.gov, www.bi.team, igamingexpert.com, responsiblegambling.org.za.
- Whether a tips site is a "betting platform" under API-Football's terms.
- Whether any feed covers South African line-ups, cards or corners, and whether The Odds API prices that league. Its sports list is free to call with a key.
- Whether the South African programme's WhatsApp line (076 675 0710 in search results) works; one source says it was suspended in 2025 and later restored. Not proposed for the help page until confirmed.
- How much each item would be used. No usage data exists, so the ranking is a judgement from competitors, the code and risk.
- The 30 kB and 66 kB figures come from one December snapshot, not from today's live slate.

## Sources

**Read:** the READMEs of [openfootball/football.json](https://github.com/openfootball/football.json), [OpenLigaDB-Samples](https://github.com/OpenLigaDB/OpenLigaDB-Samples), [statsbomb/open-data](https://github.com/statsbomb/open-data) and [opentimestamps-client](https://github.com/opentimestamps/opentimestamps-client), each in part. In this repository: README.md, CHANGELOG.md and ENTERPRISE_PROGRESS.md (in part), docs/GO_LIVE.md (searched), the 2026-12-22 product research, and the files named above.

**Seen only as search summaries:** every other link on this page.
