# What the best prediction, tipster and odds products offer that BetPredict does not
_Researched 2026-12-22 · question: which features and trust practices of comparable products would most improve BetPredict before it goes live? Use: a prioritised feature backlog for the owner._

## Answer

BetPredict already beats most of the products checked on **statistical honesty**: frozen
pre-kick-off forecasts, Wilson intervals and "small sample" flags on every rate, yield with a
t-interval, closing-line value, proper scores and calibration charts. None of the consumer
products found publish that much. Where it falls behind is **retention and everyday usefulness**:

- Users cannot follow teams or competitions and get alerts. FotMob, OLBG and Action Network all offer this.
- There is no odds-format choice. Flashscore says every major bookmaker it lists lets users choose.
- Odds history is not visible. OddsPortal shows dropping odds and per-bookmaker movement.
- There is no team news or lineups.
- There is no public, per-source record page that links each pick to the time it was published,
  the way tipster platforms present a "verified" record.

The highest-value pre-launch work therefore makes the existing honest record more visible and
follow-able, rather than adding new prediction sources.

**Main caveat:** this environment refused page fetches to every product host tried (pyckio.com,
tipstrr.com, oddsportal.com, apps.apple.com, fivethirtyeight.com, wikipedia.org; bettingexpert.com
answered 403). Every external claim below comes from **WebSearch result summaries of the linked
pages, not from reading the pages themselves**. Treat each one as "reported by the search index
for that URL" and re-check it before quoting it publicly. Claims about BetPredict come from the
code and README in this repo, read on 2026-12-22.

## Findings

### 1. Comparable products: what they show users

**Tipster and verification platforms**

- **bettingexpert**: profiles show profit, yield, form, win rate, average stake, average odds and tip count ([profile example](https://www.bettingexpert.com/user/profile/Topgni); [hot tips](https://www.bettingexpert.com/tips/hot)). Tipster of the Year went to the most profit over a year ([FAQ](https://www.bettingexpert.com/about/faq)). A profile notice reportedly says all competitions are paused indefinitely after 30/06/2026 (**unverified**; summary only). The search found no description of how bettingexpert checks results.
- **Tipstrr**: its support site says tips are locked as soon as they are published, so a tipster cannot move winners or losers between result sets. It also lists reasons a tip can be left out of global results ([Tipstrr help: why is a tip not included](https://tipstrr.freshdesk.com/support/solutions/articles/1000081545-why-is-a-tip-not-included-in-results)). Whether the lock is tied to a pre-kick-off timestamp: **unverified**.
- **Pyckio**: its App Store listing says it "audits and verifies" all picks, but gives no method ([App Store](https://apps.apple.com/us/app/id982943708)).
- **Betstamp** (mentioned in the same results): a bet counts as verified only if the odds or spread were available at a sportsbook when it was entered ([SiGMA](https://sigma.world/news/tipsters-verified-performance-is-new-trust-layer/)).
- **OLBG**: free monthly tipster competitions. Profit is computed at a 10-point stake. Profiles show profit, ROI, strike rate and profitable months, the last 35 days of tips, 12 months of monthly statistics, and 7- and 30-day profit. Users can follow tipsters in the feed or app and get notifications. OLBG states that past profit does not guarantee future returns ([OLBG best football tipsters](https://www.olbg.com/best-tipsters/Football/1/615365); [OLBG help](https://www.olbg.com/help.php?cat=9)).
- **Blogabet**: no primary description of its rules was found (**unverified**).
- **Smart Betting Club**: independent proofing funded by subscriptions. Its founder says it tracks a tipster for at least a year before reviewing them, and looks at the practical reality of following them ([Trademate podcast ep. 24](https://trademate.podbean.com/e/ep-24-talking-tipsters-their-legitimacy-with-smart-betting-club-founder-pete-ling); [Bettoredge comparison](https://bettoredge.com/post/tipster-platforms-comparison), secondary).

**Prediction and analytics sites**

- **Opta Analyst**: match probabilities come from betting-market odds plus Opta Power Rankings. Remaining fixtures are simulated many times (10,000 in one season article) to give title, top-four and relegation chances. The article explains the method in plain words but not the weights ([Opta football predictions](https://theanalyst.com/articles/opta-football-predictions); [PL 2025-26 predictions](https://theanalyst.com/articles/premier-league-predictions-2025-26-opta-supercomputer?mm-view=app)). Opta also publishes look-backs at its own past predictions ([2023-24 retrospective](https://theanalyst.com/eu/2024/05/opta-supercomputer-premier-league-2023-24-predictions/)).
- **FiveThirtyEight club soccer (SPI)**: published a methodology page ([how our club soccer predictions work](https://fivethirtyeight.com/features/how-our-club-soccer-predictions-work)) and open data ([datahub](https://datahub.io/fivethirtyeight/soccer-spi)). It is no longer published ([From the Byline](https://fromthebyline.substack.com/p/fivethirtyeight-is-dead-long-live)); no official shutdown date was found.
- **Forebet**: predictions are "entirely" statistical, with no human input. It gives a percentage for each outcome across 1X2, correct score and over/under. It shows human-readable "trends" (football only) and a "Value" section that uses the Kelly criterion against official odds. It says its predictions are probabilities, not certainties ([Forebet FAQ](https://www.forebet.com/en/faq); [What is Forebet](https://www.forebet.com/en/what-is-forebet)).
- **Infogol (Timeform)**: shows its model's home/draw/away % next to Betfair Sportsbook prices so users can see where model and market disagree. An "Analyst Verdict" suggests another market when the two agree. It also offers in-play predictions and xG-based expected league tables ([Timeform/Infogol](https://timeform.com/football)). One app listing was last updated in July 2021 ([AppFollow](https://apps.appfollow.io/ios/infogol-expected-goals-app/1232539970?country=gr)).
- **Dimers**: win % from simulations ("6,350 wins in 10,000 runs = 63.5 %"), edge against the books, best odds across named US sportsbooks, +EV alerts, an AI assistant ("Dimebot"), and a Pro tier that can limit odds to the user's own books ([How to use Dimers Bet Hub](https://www.dimers.com/sports-betting-101/how-to-use-dimers/how-to-use-dimers-bet-hub); [Dimers app launch](https://www.dimers.com/news/the-dimers-app-is-officially-here-sharper-bets-faster-insights); [Dimebot](https://www.dimers.com/nfl/news/introducing-dimebot-your-new-personal-dimers-pro-assistant); [subscription](https://www.dimers.com/subscription)). Search summaries give conflicting prices ($24.99 vs $29.99 a month); not resolved.
- **Action Network**: not a sportsbook. Bets can be tracked manually, or synced automatically from sportsbooks (BetSync, paid). Push alerts when a game starts, at half-time and when a bet goes final. Free line-move alerts; paid custom-target line alerts and public ticket/money splits ([BetSync](https://www.actionnetwork.com/news/action-network-betsync-bet-tracking); [App Store](https://apps.apple.com/app/id1083677479); [FAQ](https://www.actionnetwork.com/general/faq)).
- **FotMob** (scores app, a benchmark for favourites): pick clubs and players at onboarding, a Favourites area, per-event notification choices (goals, penalties), lineups, xG and shot maps ([App Store](https://apps.apple.com/gb/app/id488575683)). No official injury feature was found; one user review calls its injury news unreliable.

**Odds comparison and value-bet tools**

- **OddsPortal**: a dropping-odds page filterable by window (1 h, 12 h, 24 h) and by the share of bookmakers moving; pre-match only. Archived results pages show each bookmaker's odds movement on hover. "My Matches" appears in the navigation, but no description of it was found ([OddsPortal dropping odds](https://www.oddsportal.com/dropping-odds/); [OddsAlert](https://www.oddsportal.com/news/oddsalert-odds-change-notification-32/)).
- **Oddschecker**: the search found nothing confirming its own alert or price-chart features (**unverified**). Odds-format choice is standard: Flashscore says every major bookmaker it features lets users choose ([Flashscore odds formats](https://www.flashscore.co.uk/betting/guide/formats-of-odds-explained/)).
- **RebelBetting**: fair odds from sharp-book consensus (Pinnacle among the inputs), EV, and a ¼-Kelly suggested stake. All of this comes from third-party guides and user reviews; RebelBetting's own pages did not appear ([Toffeeweb guide](https://www.toffeeweb.com/value-betting-explained/); [Trustpilot](https://ca.trustpilot.com/review/rebelbetting.com?page=2)). Reviews repeatedly mention bookmakers restricting winning accounts.
- **Trademate**: nothing about its product was found (**unverified**).

### 2. Trust and transparency practices

| Practice | Who does it (as reported) | BetPredict today |
|---|---|---|
| Picks locked once published | Tipstrr (locked on publish); SportBusy-style "locked at game start" ([SportBusy docs](https://sportbusy.com/picks/docs/)) | **Partly.** Tips keep `firstSeenAt` (`scripts/lib/slate.mjs`), and forecasts are frozen at first build and never replaced (`shared/forecasts.mjs`). Not shown to users as a "published at" time, and there is no public, append-only log |
| Price verified as available at entry | Betstamp ([SiGMA](https://sigma.world/news/tipsters-verified-performance-is-new-trust-layer/)) | **Partly.** Every price is labelled bookmaker / quoted / model / estimate (`shared/slip.mjs`), and the backtest counts only bookmaker or quoted prices |
| Sample-size warnings | General checklists: at least 100 picks to start forming a view, 500+ to separate skill from luck ([Gambling911](https://gambling911.com/node/82874)); bettingexpert notes that 200+ bet losing runs are not unusual for 5–10 % yield tipsters ([bettingexpert randomness](https://www.bettingexpert.com/how-to/understand-randomness)) | **Yes, stronger than peers.** `n`, 95 % Wilson interval and `small` (n < 20) on every rate; yield t-interval |
| CLV as a skill signal | Widely promoted ([Action Network](https://www.actionnetwork.com/education/closing-line-value-definition-importance-sports-betting); [VSiN](https://vsin.com/how-to-bet/the-importance-of-closing-line-value/)). Sceptical view: [Karl Whelan](https://www.karlwhelan.com/?p=2595) (only an excerpt was seen). The "+7.7 % ROI on positive-CLV bets" figure in one summary has no traceable source (**unverified**, do not cite) | **Yes.** `clv`, `beatClose`, `clvN` in `/api/backtest` (`shared/closing.mjs`) |
| Independent audit or proofing | Smart Betting Club (year-long tracking); industry guidance that proofing should be done by an independent third party (secondary, [SiGMA](https://sigma.world/news/tipsters-verified-performance-is-new-trust-layer/)) | **No.** The record is self-reported, though it is reproducible from stored slates |
| Grading rules published | Tipstrr lists exclusion reasons (link above) | **Yes** in README/code (voids, half-won/lost, `results-override.json`, `npm run unsettle`). Not on a user-facing page |
| Proper scoring and calibration | Gneiting & Raftery 2007, strictly proper scoring rules ([PDF](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jrssb.pdf)); reliability diagram + Murphy diagram + ROC "triptych" ([arXiv 2301.10803](https://pdf.arxiv.org/pdf/2301.10803)) | **Yes.** Log loss / RPS / Brier, a Diebold–Mariano test and reliability charts (`scripts/lib/stats.mjs`, `src/pages/Analytics.jsx`). No consumer product found publishes this |
| "Past results ≠ future returns" disclaimer | OLBG, Forebet | Yes (CLV wording in `shared/closing.mjs`, responsible-gambling page) |
| Does following "experienced" tipsters help? | A UEA study of aggregated tips found that restricting to more experienced or historically better tipsters did **not** improve returns ([UEA accepted manuscript](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf)) | Relevant to how much weight per-source records should get in ranking. Worth reading in full before any "follow the best source" feature |

### 3. High-value user features: availability and fit

- **Favourites and alerts.** FotMob, OLBG and Action Network all have them (above).
  - In BetPredict: listed under "Product ideas, not started" (ENTERPRISE_PROGRESS.md).
  - No email or push code exists: grep for nodemailer, sendgrid, SMTP, web-push and serviceWorker over `server`, `scripts`, `src` and `package.json` found none.
  - Web Push works in installed Home Screen web apps on iOS/iPadOS 16.4+, and permission may only be asked after a direct user action ([WebKit blog](https://webkit.org/?p=13878); [Apple docs](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers.md)). So iOS push needs the PWA item first. An in-app notice (like the existing `SettledBanner`) or email needs no PWA.
- **Odds format (decimal / fractional / American).**
  - Industry standard (Flashscore).
  - In BetPredict: listed as not started. `shared/odds.mjs` has no fractional or American formatting.
- **Line movement.**
  - OddsPortal has dropping odds and per-bookmaker movement; Action Network has line alerts.
  - In BetPredict, two points already exist per match: the opening snapshot (`forecasts.market`, the first, frozen) and the close (`closing`, the last snapshot before kick-off), in `shared/closing.mjs`. So "opened at X, closed at Y" is cheap.
  - A full chart needs every fetch's snapshot kept. Alternatively, The Odds API historical endpoint has 5-minute snapshots since September 2022, but only on paid plans, at 10 quota units per region per market ([The Odds API historical odds](https://the-odds-api.com/historical-odds-data/)), as of 2026-12-22.
- **Injuries and lineups.**
  - Not collected (README, *Match statistics*), and the assistant returns them as `unavailable`.
  - API-Football reportedly includes `/injuries` and `/fixtures/lineups` on a free plan of about 100 requests a day ([api-football.com](https://api-football.com); [pricing](https://www.api-football.com/pricing)). Endpoint details come from secondary summaries (**unverified**), and terms of use need checking.
- **Form and head-to-head.**
  - Already present where `FOOTBALL_DATA_API_KEY` covers the competition: last 5 results and this season's meetings (`scripts/lib/match-stats.mjs`). Elsewhere they show "Not available".
- **Explainer of model probability.**
  - Opta, FiveThirtyEight, Forebet and Dimers all publish plain-language method pages, and Dimers turns simulations into "X in 10,000".
  - BetPredict already shows "1 in N", bands, labels such as *market-implied* or *model estimate*, and 95 % ranges for model probabilities (bootstrap). It has no user-facing "how our numbers work" page; the method lives in README and `docs/research/`.
- **Season simulations** (title, top-4 and relegation %): Opta and FiveThirtyEight. BetPredict has a Dixon–Coles fit (`config/models/football-dc.json`) but only for covered leagues and only where it beats the market.
- **Shareable tickets.** No product source found. BetPredict has *Copy selections* (plain text) and an OG image for the site, but no per-ticket share link or image.
- **Bankroll tools.**
  - RebelBetting and Forebet use Kelly staking.
  - **Not recommended for BetPredict**: the assistant "never suggests" a stake (README), and stake suggestions push towards betting.
  - Personal limits fit better. UK rules now require operators to prompt for a financial limit before the first deposit and to send six-monthly review reminders ([UKGC deposit-limit rules](https://www.gamblingcommission.gov.uk/news/article/new-deposit-limit-rules-provide-clarity-for-consumers)), and reality checks are mandatory for remote gambling under RTS 13 ([BIT audit](https://www.bi.team/wp-content/uploads/2024/03/PUBLISHED-External-results-Behavioural-Audit-of-Gambling-Management-Tools.pdf)).
  - BetPredict is not an operator, so these rules do not bind it. A voluntary "tracked stake limit" or "monthly review" in the bet tracker follows the same idea.
- **Public API.** Listed (OpenAPI, `/api/v1`). No competitor's public API was researched.

### 4. Responsible-gambling constraints on these features

- CAP guidance treats urgent calls to action ("Bet now!") as likely breaches, and the rules cover affiliates acting for an advertiser ([ASA responsibility and problem gambling guidance](https://www.asa.org.uk/news/responsibility-and-problem-gambling-guidance.html); [ASA free bets and bonuses](https://www.asa.org.uk/advice-online/gambling-betting-and-gaming-free-bets-and-bonuses.html)). Whether BetPredict counts as gambling marketing under CAP depends on whether it takes affiliate money. It does not today, so this is a design guide, not a ruling.
  - **Alerts:** informational only ("ticket posted", "bet settled", "kick-off in 1 h for a team you follow"). Never "price dropping, act now", never after a loss, and no streak or "win it back" wording. Respect quiet hours and self-exclusion: no alerts during a break.
  - **Line-movement and "dropping odds" views** invite urgency. Show them on the match detail as history, not as a feed of "moves to catch", and never as push alerts.
- No source found addresses tipster-specific advertising rules (**open**).

## Unverified or open

- **No external page was opened directly.** Every product claim comes from search-result summaries of the cited URLs; the hosts were refused or answered 403. To settle them, allow these hosts in the environment's network settings and re-read: bettingexpert.com, tipstrr.com, pyckio.com, oddsportal.com, apps.apple.com, theanalyst.com, forebet.com, dimers.com, actionnetwork.com, the-odds-api.com, api-football.com, asa.org.uk, gamblingcommission.gov.uk.
- No primary method was found for how bettingexpert, Blogabet, Pyckio or Trademate verify picks, nor any Oddschecker alert or chart feature.
- Whether bettingexpert competitions really paused after 2026-06-30. This matters because bettingexpert is a BetPredict source.
- API-Football free-plan limits (30/min vs 10/min) and terms for showing injuries and lineups on a public site.
- The full argument of Karl Whelan's CLV critique, and the full text of the UEA and Springer tipster papers.
- Whether CAP gambling rules apply to a free, non-affiliate prediction site.

## Sources

All of these were seen only as search-result summaries (see above).

- bettingexpert: [profile](https://www.bettingexpert.com/user/profile/Topgni), [hot tips](https://www.bettingexpert.com/tips/hot), [FAQ](https://www.bettingexpert.com/about/faq), [randomness](https://www.bettingexpert.com/how-to/understand-randomness)
- Tipstrr: [help article](https://tipstrr.freshdesk.com/support/solutions/articles/1000081545-why-is-a-tip-not-included-in-results); [SiGMA on verified performance](https://sigma.world/news/tipsters-verified-performance-is-new-trust-layer/)
- Pyckio: [App Store](https://apps.apple.com/us/app/id982943708)
- OLBG: [best tipsters](https://www.olbg.com/best-tipsters/Football/1/615365), [help](https://www.olbg.com/help.php?cat=9)
- Smart Betting Club: [podcast](https://trademate.podbean.com/e/ep-24-talking-tipsters-their-legitimacy-with-smart-betting-club-founder-pete-ling), [Bettoredge](https://bettoredge.com/post/tipster-platforms-comparison)
- [SportBusy picks docs](https://sportbusy.com/picks/docs/); [Gambling911 checklist](https://gambling911.com/node/82874)
- Opta Analyst: [method](https://theanalyst.com/articles/opta-football-predictions), [2025-26](https://theanalyst.com/articles/premier-league-predictions-2025-26-opta-supercomputer?mm-view=app), [retrospective](https://theanalyst.com/eu/2024/05/opta-supercomputer-premier-league-2023-24-predictions/)
- FiveThirtyEight: [method](https://fivethirtyeight.com/features/how-our-club-soccer-predictions-work), [data](https://datahub.io/fivethirtyeight/soccer-spi), [From the Byline](https://fromthebyline.substack.com/p/fivethirtyeight-is-dead-long-live)
- Forebet: [FAQ](https://www.forebet.com/en/faq), [What is Forebet](https://www.forebet.com/en/what-is-forebet)
- Infogol: [Timeform](https://timeform.com/football), [AppFollow](https://apps.appfollow.io/ios/infogol-expected-goals-app/1232539970?country=gr)
- Dimers: [Bet Hub](https://www.dimers.com/sports-betting-101/how-to-use-dimers/how-to-use-dimers-bet-hub), [app launch](https://www.dimers.com/news/the-dimers-app-is-officially-here-sharper-bets-faster-insights), [Dimebot](https://www.dimers.com/nfl/news/introducing-dimebot-your-new-personal-dimers-pro-assistant), [subscription](https://www.dimers.com/subscription)
- Action Network: [BetSync](https://www.actionnetwork.com/news/action-network-betsync-bet-tracking), [App Store](https://apps.apple.com/app/id1083677479), [FAQ](https://www.actionnetwork.com/general/faq), [CLV](https://www.actionnetwork.com/education/closing-line-value-definition-importance-sports-betting)
- FotMob: [App Store](https://apps.apple.com/gb/app/id488575683)
- OddsPortal: [dropping odds](https://www.oddsportal.com/dropping-odds/), [OddsAlert](https://www.oddsportal.com/news/oddsalert-odds-change-notification-32/)
- [Flashscore odds formats](https://www.flashscore.co.uk/betting/guide/formats-of-odds-explained/)
- RebelBetting (secondary): [Toffeeweb](https://www.toffeeweb.com/value-betting-explained/), [Trustpilot](https://ca.trustpilot.com/review/rebelbetting.com?page=2)
- CLV: [VSiN](https://vsin.com/how-to-bet/the-importance-of-closing-line-value/), [Karl Whelan](https://www.karlwhelan.com/?p=2595)
- Research: [Gneiting & Raftery 2007](https://sites.stat.washington.edu/people/raftery/Research/PDF/Gneiting2007jrssb.pdf), [triptych, arXiv 2301.10803](https://pdf.arxiv.org/pdf/2301.10803), [UEA aggregated tips](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf)
- Data: [The Odds API historical odds](https://the-odds-api.com/historical-odds-data/), [API-Football](https://api-football.com), [API-Football pricing](https://www.api-football.com/pricing)
- Push: [WebKit Web Push on iOS](https://webkit.org/?p=13878), [Apple developer docs](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers.md)
- Regulation: [UKGC deposit-limit rules](https://www.gamblingcommission.gov.uk/news/article/new-deposit-limit-rules-provide-clarity-for-consumers), [BIT audit of gambling management tools](https://www.bi.team/wp-content/uploads/2024/03/PUBLISHED-External-results-Behavioural-Audit-of-Gambling-Management-Tools.pdf), [ASA responsibility guidance](https://www.asa.org.uk/news/responsibility-and-problem-gambling-guidance.html), [ASA free bets](https://www.asa.org.uk/advice-online/gambling-betting-and-gaming-free-bets-and-bonuses.html)
- BetPredict (read in repo): README.md, ENTERPRISE_PROGRESS.md ("Open items"), `shared/forecasts.mjs`, `shared/closing.mjs`, `shared/odds.mjs`, `scripts/lib/slate.mjs`, `scripts/lib/match-stats.mjs`, `src/pages/Analytics.jsx`

## Recommended backlog

Ranked by user value against effort, for go-live. "Already listed" means it is in ENTERPRISE_PROGRESS.md under "Product ideas, not started". "Pro?" marks features that would suit a paid tier later; no billing is designed here.

| # | Feature | Why (evidence) | Effort (reason from the code) | Risk / RG guard | Depends on | Exists partly? |
|---|---|---|---|---|---|---|
| 1 | **Public "How we grade and verify" page + "published at" time on every tip and ticket** | Locked, timestamped records are the core of tipster trust (Tipstrr, Betstamp, checklists). BetPredict already stores the data | **Low.** `firstSeenAt` and frozen `forecasts.*.createdAt` exist; the grading rules are written in README. Mostly a page and a column | Low. Must not overclaim "independently audited" | – | Data yes; UI no |
| 2 | **Odds-format toggle (decimal / fractional / American)** | Standard on every bookmaker and comparison site (Flashscore); needed for UK/US users | **Low–medium.** One formatter in `shared/odds.mjs` plus a setting. Every price render must route through it (5+ `toFixed(2)` sites in `src`) | Low | – | Already listed; not started |
| 3 | **Favourite teams and competitions** (filter, Overview panel, "my teams" first) | FotMob, OLBG and Action Network all centre on following | **Medium.** A new owner-scoped key (like `user:{id}:accas`) plus `localStorage` when signed out; team identity already normalised in `shared/identity.mjs` | Low | – | Already listed |
| 4 | **In-app and email notifications: ticket posted, bet settled, followed team's match previewed** | Alerts drive retention (Action Network, OLBG, FotMob) | **Medium–high.** No mail or push code exists. Start with an in-app inbox (extend `SettledBanner`), then email (new provider + env var); push after the PWA | **High if done badly.** Informational only; no price-move or "act now" alerts; none after losses; off during self-exclusion; quiet hours; opt-in per type | #3 for team alerts | Already listed; `SettledBanner` only |
| 5 | **Per-source public record page** (hit rate, yield, CLV, calibration, n and CI per source, with "small sample" flags) | Tipster platforms lead with per-tipster profiles; BetPredict has the numbers but spreads them across dashboards | **Low–medium.** `/api/backtest` already returns `bySource` with `yieldCi`, `clv`, `beatClose`; calibration exists per forecaster, not per source (`scripts/lib/stats.mjs`) | Low. Show CIs prominently. The UEA finding warns against implying that "follow the top source" works | – | Partly; per-source calibration already listed |
| 6 | **"How our numbers work" explainer** (market-implied vs model, 1 in N, why 60 % loses 4 in 10, CLV meaning) | Opta, FiveThirtyEight, Forebet and Dimers all publish method pages | **Low.** Content page; reuse README and `docs/research/MODEL_WIRING.md` wording | Low. Reinforces "probability, not certainty" | – | No (developer docs only) |
| 7 | **Opening → closing price on match detail** ("opened 2.10, closed 1.95") | OddsPortal movement history; helps users understand CLV | **Low.** The first snapshot (`forecasts.market`) and `closing` are both stored per match (`shared/closing.mjs`) | Medium. Present as history, never as a "dropping now" feed or alert | Odds API key configured | Data yes; UI no |
| 8 | **Mixed tickets in the Track record table** | Every ticket type should have a visible record (trust) | **Low–medium.** Legs already carry `leg.result` via `stampMixedResults`; stats aggregation needs a mixed bucket | Low | – | Gap noted in README |
| 9 | **Voluntary personal limits and monthly review in the bet tracker** ("tracked stakes this month: X of your Y limit", 30-day review reminder) | Mirrors UKGC limit-prompt and review rules and reality-check practice | **Low–medium.** The tracker already sums staked/P&L by reporting period; add a stored limit and a notice | Low, positive for RG. Never block or shame; link to support | – | Self-exclusion only |
| 10 | **Shareable ticket link and image** (read-only `/accumulators?…` deep link with OG card) | Social sharing is the cheapest growth loop; current copy is plain text | **Medium.** URLs already address size/ticket/batch; needs per-ticket OG rendering (server or edge image) | Medium. The card must carry 18+ and RG text and no "sure win" wording | – | Copy selections only |
| 11 | **Injuries and lineups** (football, covered leagues) | Standard on FotMob-class apps; the assistant currently answers `unavailable` | **Medium–high.** A new provider module like `match-stats.mjs`. API-Football's free plan of about 100 requests/day (**unverified**) caps coverage; check terms | Low; data reliability (FotMob reviewers complain) | Provider terms check | No |
| 12 | **PWA with offline last slate** (prerequisite for iOS push) | WebKit: push only for Home Screen web apps | **Medium.** No service worker today; `public/preload-slate.js` and static `predictions.json` fallbacks help | Low | – | Already listed |
| 13 | **Season simulations for model-covered leagues** (title / top-4 / relegation %) | Opta and FiveThirtyEight flagship feature | **Medium–high.** The DC fit exists (`config/models/football-dc.json`), but it needs remaining fixtures and a Monte Carlo runner, and only covers about 7.5 % of fixtures | Low. Good "Pro?" candidate | Model shipped per league (M-01) | No |
| 14 | **Line-movement chart (full history)** | OddsPortal / Action Network; Pro-tier feature elsewhere | **High.** Every fetch snapshot must be stored (new Redis key, TTL), or the paid historical Odds API used (10 credits per region per market) | Medium–high (urgency). History only, no alerts | #7, paid odds plan | Two points only |
| 15 | **Public read-only API `/api/v1` + OpenAPI** | Developer reach; "Pro?" candidate | **Medium.** Routes exist; needs versioning, keys and rate tiers | Low | Billing decision later | Already listed |

**Not recommended:** Kelly or other stake suggestions (they conflict with the assistant's "never suggests a stake" rule and with RG aims); "dropping odds" push alerts; public betting splits (no data source, and urgency-prone).
