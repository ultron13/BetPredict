# BetPredict — Multi-Sport Prediction Intelligence

BetPredict is a trustworthy, global-first sports-prediction product. It aggregates daily
predictions across **9 sports**, compares expert verdicts against bookmaker markets,
**settles predictions against real final scores**, and reports provider
accuracy over a rolling **31-day history** kept in **Redis**.

> ⚠️ **Gambling involves financial risk.** Predictions are opinions and estimates, not
> guarantees. Past accuracy does not predict future results.
> 18+. Free helplines by country are on the app's [Responsible gambling page](https://betpredict-xi.vercel.app/responsible-gambling).

## Quick start (run locally)

Requires Node 20.12+ (below 23; CI, Docker and Vercel use 22) and Docker.

```bash
npm install
npm run redis      # start Redis 7 (container "betpredict-redis", persistent volume) on :6379
npm run update     # fetch today's slate → Redis, settle, write public/data snapshots (~30 s)
npm run server     # API on http://localhost:3001 (reads Redis)
npm run dev        # app on http://localhost:5173 (proxies /api to :3001)
```

Open http://localhost:5173. The top bar shows **Live** when data comes from the API/Redis and
**Snapshot** when the app has fallen back to the static JSON in `public/data` (e.g. the API is
down or Redis holds no slates yet — run `npm run update`). Re-run `npm run update` later in the
day to settle finished matches; `bash scripts/setup-cron.sh` schedules it daily.
The API also keeps the data fresh on its own: every `AUTO_UPDATE_MINUTES` (default 60; `0`
turns it off) it fetches today's slate when the newest one is from an earlier day (or older
than the interval) and otherwise settles finished matches. One run at a time, with a Redis lock
across servers; the admin console's **Refresh** panel shows the last run, its error and the next
check. **Daily tickets:** besides the interval it wakes at 00:01 local time (`SLATE_TZ`), so
every day's accumulator tickets are built at midnight and posted in the app (Overview and
Accumulators say how many and when; they stay fixed for that date). Summaries the AI could
not write at midnight (free models are often rate-limited) are asked for again on later runs. A failed run is retried
after 5 minutes. If the API is not running at midnight, the tickets are built on its first
check after start-up, or by the cron job (`setup-cron.sh` now defaults to 00:01). When the newest slate is not today's, every page says so ("Today's slate is not
published yet") instead of showing old matches as today's.

**With sample matches** (no internet, keys or deployment needed): start Redis as above, then

```bash
npm run demo               # builds the site and serves it at http://localhost:3001
npm run demo -- --fresh    # the same, starting over (sample accounts too)
```

It fills two weeks of invented matches, today and the next two days, posts accumulators and combos, grades
finished games every five minutes with the real settlement, and prints a sample admin and user to sign in
with. It uses its own Redis database (number 9) and refuses a remote one, so real data is never touched.

Optional `.env` (copy `.env.example`): `THE_ODDS_API_KEY` enables bookmaker odds (football,
basketball, cricket) and basketball/cricket scores, `ODDS_API_FOOTBALL_LEAGUES` picks the
football leagues it prices; `FOOTBALL_DATA_API_KEY` enables match statistics (league table, form,
head-to-head); `THESPORTSDB_KEY` upgrades football scores; `REDIS_URL`, `PORT`,
`CORS_ORIGIN`, `RATE_LIMIT_PER_MIN` tune the API; `OPENROUTER_API_KEY` turns on the AI assistant.
Every setting is listed under *Deploying to production*.

Press Ctrl/⌘ K (or /) for the command palette: jump to any page, switch theme, refresh, open the assistant or find a team. The theme follows the device until one is chosen (menu, *Theme*); the sun/moon button in the top bar switches to light (remembered per browser).

## Sections

| Section | What it shows |
|---|---|
| **Overview** | Slate KPIs (matches, predictions, external predictions, upcoming / awaiting / settled / pending), 31-day hit rate with sample size, quick actions, your tracked bets (P/L, ROI, latest win) and your latest saved accumulators, each graded from final scores (signed out: a prompt to sign in so they are kept in the account), today's BetPredict accumulator and how many have won in the last 31 days, strongest multi-source agreement (counts, not probabilities), accuracy by source and sport, recently updated sources (newest run first, with its time), expert-covered matches, recently settled results. Every panel has an empty state; retired placeholder picks are never counted |
| **Predictions** | Dense match ledger: kick-off & status, teams, home/draw/away probability strip (labelled *market-implied* or *model estimate*), top pick, expert agreement, sources. Each row expands into the full per-provider breakdown. Filters: sport, team search, status, source, prediction type, market, top-pick outcome, agreement, odds availability — all in the URL, so views can be bookmarked or shared. **Add to calendar** on an opened match, or for all you follow on Overview, saves the kick-offs as an `.ics` file: teams and times only |
| **Sports** | Per-sport coverage and settled record |
| **Expert insights** | Matches with an external match-result verdict; expert vote vs bookmaker market vs model, disagreements first |
| **Accumulators** | BetPredict's own 2–30 selection accumulators (up to 6 per size) built from the slate's expert and model predictions, with an AI summary, a grade per selection and a 31-day track record per size, with the longest losing run and the one now. *Share link* gives a posted ticket its own address. **Add to calendar** saves the kick-offs of its matches as an `.ics` file |
| **Accumulator builder** | The user's own accumulator: add selections (from the picker, any match's prediction breakdown, a BetPredict accumulator or the assistant), change a selection's market, enter your bookmaker's price for a leg, or its one price for the whole bet (**Total odds**), and a stake, see combined odds, returns and estimated chance, save / reopen / duplicate / delete, graded when matches settle |
| **Bet tracker** | *My bets*: saved accumulators you mark as placed (**Save & track as placed** in the builder, **Track as placed** on a BetPredict accumulator, or the ticket button on a saved one; a bet tracked without a stake counts in the hit rate only until you add one with **Add stake** in the table), graded from final scores (each leg's result is stored on the bet once it settles, so bets older than the server's 31-day window stay graded), with won / lost / pending / void counts. A *reporting period* (all time, 7, 30 or 90 days, by time placed) narrows every figure, table, chart and export. If you cashed a bet out early, the banknote button records the amount received: the bet then counts as *cashed out* at that amount in profit / loss and ROI (not in the hit rate), hit rate with sample size, staked, returned, profit / loss and ROI (void legs count at 1.00). A bet without a price, such as a combo, takes one price for the whole bet with **Add odds** (or *Total odds* in the builder); if one of its matches is void, its return is left open, as the bookmaker sets a new price. *Expected and actual* compares the wins your bets' prices implied with your wins, gives the range luck alone would produce, and shows what your settled bets have cost; it counts bets with bookmaker or own prices and every selection decided. *Open bets that share a match* lists the matches that two or more of your open bets depend on, whenever placed, with what is staked on those bets and whether some of them cannot win together. *Highs and lows* show your biggest win and loss, the longest odds you landed, your longest winning and losing runs and your current run. A running profit / loss line charts settled, staked bets in the order placed. A *By size* table compares singles with 2–4, 5–9 and 10+ leg accumulators. **Print report** prints the tracker (or saves it as PDF) in a clean light layout. When tracked bets settle while you are away, a notice on your next visit says which won or lost. **Back up** downloads all saved accumulators (with their tracked-bet status) as JSON; **Restore** merges such a file back, so bets survive clearing the browser or move to another device. Click a column header to sort the bets table (missing values last). Open tabs stay in step: tracking or editing in one tab shows in the others at once and is never overwritten by them. Both tables export to CSV (the rows currently shown, in the order shown). *Saved accumulator outcomes*: every accumulator you saved, placed or not, counted by result (won, lost, void, pending) and by category (low-leg 1–3, medium 4–6, high-variance 7+, daily, weekend, your own, from BetPredict), with the win rate and its sample size. *BetPredict accumulator history*: every daily BetPredict accumulator in the 31-day window, wins and losses together, with leg-by-leg results. A person can set the most they want to stake in a month and see the month's stakes against it; it blocks nothing, and is looked at again every 30 days |
| **Results & history** | Daily won/lost chart across the retained window, per-day settled table with scores and settlement times |
| **Performance** | Hit rate by provider / sport / market at **match level** (one headline pick per match) or **individual-prediction level**, plus a 7-day rolling trend. Periods of 7, 14 and 31 days. Every percentage on the site (hit rates, ROI, win rates) shows its sample size as `n = …`, and its **95 % Wilson interval** where it is a rate (a whisker on each bar); samples under 20 are flagged "small sample". Voids and pending picks are never in a rate and are counted separately |
| **Your own calls** | On an opened match, before kick-off, you can give your own chance for each result. Afterwards this page shows how often your most likely result happened, how far your chances were from what happened (a Brier score) beside the bookmaker market's at the time of your call, and how often results you gave, say, 40–59% came about. No stakes, points, streaks or ranking. Kept in your account when you are signed in, else in this browser; what you called while signed out can be moved to your account |
| **How we grade** | When picks are published, where results come from, worked examples graded by the settlement code itself, and what counts in the record. An opened match shows when each pick was first seen, and the picks that are not graded (changed or removed by their source, or first seen after kick-off) |
| **What the numbers mean** | Chance, the bookmaker's margin, fair odds and value (EV), accumulators, ranges and small samples, and the closing price, in plain words. The examples are worked out by the app's own functions |
| **Data sources** | Each provider's role, access method, supported sports, the latest run's integration status / errors, items on the slate, and whether data came live from Redis or from the static snapshot |
| **Source record** | One source's graded picks, right and wrong: hit rate with its range, yield and profit where it gave real prices, its longest losing run and the one now, its latest 20 graded picks with when each was first seen, and the split by market and league. Opened from Data sources |
| **Service status** | Is the service up, are predictions fresh and results coming in (linked from the footer); the API, Redis, backup, statistics and retention checks for administrators |
| **Admin** | Administrators only: refresh now, data quality, source switches, fetch runs, users and assistant settings (see *Admin console* below) |
| **Responsible gambling** | What BetPredict is and is not, staying in control, warning signs and free support; reachable without the 18+ gate |
| **Privacy** | Draft, for administrators only (linked from **Admin**; not found for anyone else): what is kept about a person, why, for how long, who receives it, and their rights. Completing and publishing the four legal pages: [docs/LEGAL_PAGES.md](docs/LEGAL_PAGES.md) |
| **Terms of use** | Draft, as above: what BetPredict is and is not, who may use it, and the rules |
| **Cookies and browser storage** | Draft, as above: every cookie and storage key, checked against the code by a test |
| **Access to information** | Draft, as above: the PAIA manual, which South African law asks of every private body. Which records are held, how to ask for one, the fees and time limits, and what to do if refused |

### Installing it, and using it offline

BetPredict can be installed from the menu (*Install the app*) or the browser's own menu; on an
iPhone or iPad, with Share, then Add to Home Screen. Without a connection it opens with the last
day of matches loaded, marked "Offline" with the time they were saved. Accounts, statistics and
the assistant need a connection. The worker behind this is written by the build
(`scripts/lib/service-worker.mjs`); `npm run dev` has none.

The day's mixed accumulators are downloaded, and kept for offline use, only once their view is opened.
*Data use* in the menu follows the browser's data-saving setting until one is chosen. *Less* uses the
device's fonts, refreshes only when asked, and does not set up offline use (if it is set up already, it stays).

## Global product experience & visual language

The product should feel like a calm sports-intelligence service, not a casino: fast to scan,
clear about uncertainty, and useful before a user ever considers a bookmaker. The design must
earn trust in every market by showing source, timestamp, sample size and risk context next to
every consequential recommendation.

### Experience principles

| Principle | Product decision |
|---|---|
| **Trust before hype** | Lead with fixtures, evidence and track record. Never use celebratory animations, "sure win" language, fabricated urgency or a default stake amount. |
| **One-glance clarity** | A match, recommendation or accumulator answers the same questions in a predictable order: what is it, why is it here, what does it cost/mean, and when does it start? |
| **Useful worldwide** | Detect the user's locale, time zone and odds preference; let them change each independently. Do not infer a betting jurisdiction from language alone. |
| **Mobile is the primary constraint** | Build for a 320 px-wide screen first; enhance into a multi-column workspace only when space permits. All core actions must be reachable with one hand. |
| **Inclusive by default** | Meet WCAG 2.2 AA, respect reduced motion and system light/dark preference, support keyboard-only use, and make colour only a supporting signal—not the only signal. |
| **Responsible by design** | Predictions are opinions, never instructions to wager. Keep the 18+ and responsible-gambling route visible wherever bets, odds or accumulators appear. |

### Information architecture

Keep the primary navigation short and task-oriented. Secondary reporting belongs under
**More**, rather than competing with a user's daily sports workflow.

| Area | Main job | Essential content |
|---|---|---|
| **Today** | Give users a useful first screen in under ten seconds. | Local-date fixture agenda, live/upcoming states, top evidence-backed insights, availability notice and data freshness. |
| **Discover** | Find a fixture or league quickly. | Search, sport/league/date filters, saved teams, odds-format switcher and clear empty states. |
| **Accumulators** | Browse BetPredict's own accumulator ideas, built from the day's predictions. | Number of selections, estimated chance and its band (≥ 50 % … < 2 %), fair odds, event start times, which sources back each leg and a full selection breakdown. |
| **Insights** | Understand agreement and disagreement. | Expert, market and model evidence shown side by side; source links and uncertainty. |
| **Track record** | Decide whether a source deserves attention. | Settled results, sample size, hit rate, voids and historical context—not a single headline percentage. |
| **More** | Keep advanced and operational views available without clutter. | Results history, data sources, performance detail and service status. |

On desktop, this maps to a persistent left rail and a utility top bar. On mobile, use a compact
top bar, a bottom navigation with at most five destinations, and a sheet/drawer for filters and
the AI assistant. Preserve the user's filters and scroll position when moving between a fixture,
its insight and the accumulators it appears in.

### Visual system

The existing Barlow family is a good fit for a sport-data product: use **Barlow** for readable
interface and body copy, and **Barlow Semi Condensed** only for concise headings, scores and
numeric figures. For scripts that Barlow does not cover, fall back to the platform UI font and
then `Noto Sans`; never render missing-glyph boxes for a global audience. Use tabular numerals
for odds, scores, percentages, money and times so columns do not jump as data updates.

| Token | Value | Intended use |
|---|---:|---|
| Ink navy | `#0F1B2D` | Navigation, high-emphasis headers and stable data anchors. |
| Action blue | `#1D5FA8` | Links, focus-visible state and primary non-bookmaker actions. |
| Signal gold | `#E0A526` | Small active-navigation and attention cues only; never an entire page background. |
| Canvas | `#F2F4F7` | Calm app background behind white working surfaces. |
| Surface | `#FFFFFF` | Tables, forms and reading areas in light mode. |
| Success teal | `#0F7B6C` | Confirmed positive/settled states, always paired with text or an icon. |
| Caution amber | `#7A5C0A` | Pending, price-changed and limited-availability states. |
| Error orange | `#C2410C` | Unavailable, failed or lost states; never used for normal navigation. |

Any partner branding must stay inside clearly labelled provider cards or outbound actions.
BetPredict remains visually neutral, so users can distinguish product evidence
from an affiliate destination. Provide a dark theme using the same semantic tokens—not a
colour-inverted screenshot—and retain at least WCAG AA contrast for all text, borders and focus
indicators in both themes.

### UI rules that scale internationally

- Use a responsive 8 px spacing rhythm, readable line lengths, and one dominant primary action
  per view. Avoid dense card grids that make odds look more important than the event itself.
- Keep body copy at 16 px on small screens and never below 14 px on desktop. Targets for touch
  actions must be at least 44 × 44 px; icon-only controls need accessible labels.
- Show times in the user's chosen time zone with the zone name on detail views. Localise dates,
  numbers, currencies and decimal separators, while letting users select decimal, fractional or
  American odds independently of their locale.
- Support right-to-left layout from the start: logical CSS properties, mirrored directional icons
  where appropriate, no embedded left/right meaning in content, and no flag used as a language
  selector.
- Use plain, translatable language. For example, say “Price changed” rather than “Odds drifted”,
  and pair every chart colour with a visible label, shape or value.
- Load the fixture agenda and text first; defer non-essential charts, avatars and imagery. Cache
  the last successful slate for unreliable connections and make loading, empty and error states
  as carefully designed as the happy path.

### Accumulator experience

An accumulator is a decision aid, not a promotional banner. Before listing any legs, show a short
risk label (for example, “High variance · every selection must win”), the number of selections, the
estimated chance in plain words (“about 1 in 4,500”), the fair odds, and how many legs are backed
by expert and model together. The selection table lists every leg with its market, pick, kick-off,
backing sources, estimated chance and live grade. Never hide legs behind a generic “same game”
label. **Copy selections** puts only the plain-text leg list on the clipboard and announces
“Selections copied” to screen readers. The page never offers a stake amount, a booking code or a
bet-placing action.

### AI assistant

The responsive AI sidebar is a companion to the board, not a replacement for it. It should answer
questions about the currently visible fixture or accumulator, cite the product's source labels and
clearly distinguish a model inference from sourced information. On small screens it opens as a
resizable sheet so the board remains usable.

All OpenRouter requests must stay behind the server: load configuration from the root `.env`,
never send a provider key to the browser, and redact credentials and sensitive request content
from logs. Use `nvidia/nemotron-3.5-super-vl:free`, with a rate limit, timeout, friendly
offline/error state and an explicit disclaimer that the assistant cannot guarantee results or
provide personalised wagering instructions.

### Definition of a shippable global UI

- [ ] Test the complete Today → fixture → accumulator journey at 320 px, 768 px
  and desktop widths using keyboard, touch and screen-reader checks.
- [ ] Test light, dark, high-contrast and reduced-motion preferences; record contrast results for
  every semantic token.
- [ ] Localise an end-to-end flow in at least one non-Latin language and one right-to-left language.
- [ ] Verify time-zone, currency and all three odds-format conversions against known fixtures.
- [ ] Measure Core Web Vitals on a throttled mid-range mobile device; keep meaningful content and
  controls usable before optional visualisations load.
- [ ] Conduct usability sessions in each initial launch market, including users unfamiliar with
  betting terminology, and change copy/flows based on observed confusion.
- [ ] Obtain legal, affiliate, privacy and responsible-gambling approval for each market before
  enabling any outbound-provider action.

Verified so far (2026-12-05, B16): every main page at 320, 768, 1024 and 1440 px without
horizontal scrolling, in a browser, with touch emulation at 320 px (top-bar buttons 44 × 44 px);
the first 30 Tab stops on the Overview all show a focus ring; an automated test names every
interactive control on every page (and in the open assistant) and rejects positive `tabindex`;
AA contrast for every text token on every surface in both themes; reduced motion turns all
animation off; any rule that removes a focus outline must give another indicator. Not yet done:
screen-reader runs, forced-colours checks and the scripted end-to-end journey (B17).

## BetPredict accumulators

BetPredict builds its **own** accumulators from the day's slate. It does not use bookmaker
booking codes or partner feeds. The daily fetch (`scripts/fetch-predictions.mjs`) builds **up to
6 different tickets** for each size, **2, 4, 5, 6, 8, 10, 13, 16, 20, 25 and 30 selections** (the page opens on 6), and stores
them on the slate as one flat `accumulators` list (`size`, `ticket` 1–6). The *Accumulators* page
(`/accumulators?size=N&ticket=K`) has size buttons and a **No. 1–6** switcher. Each ticket has
its own Copy selections, Open in builder and Track as placed.

**Leg selection is deterministic** (`shared/accumulators.mjs`). The AI never picks legs.

- Every leg is a real tip on the slate, together with the providers that back it.
- At most one leg per match, because legs from the same match are correlated. Settled matches
  are excluded.
- Only picks a final score can grade: no correct scores, team goals or totals without a line.
- A leg qualifies if its estimate is **50% or better**, or if it has **no estimate** but an
  expert source picked it. Result markets use the match's probability strip (market-implied when
  priced); other markets use the market goal model or a fitted model.
  - An expert pick without an estimate is kept with `prob: null`. A ticket holding such a leg
    shows **no** chance, fair odds or band ("Not available") rather than a guessed one.
  - An estimate below 50% excludes the leg.
- Legs are ranked **expert + model agree > expert only > model only**, then by probability,
  then by how many sources back them. Equally strong legs are not ordered by name (that put
  the same game at the top of every ticket): ties break by a hash of the date and the pick, so
  the order differs from day to day but never between two runs on the same slate.
- No market group (Result, Both teams to score, Totals…) may take more than half the legs, so
  every ticket mixes markets.
- **Sports mix:** no sport may take more than two-thirds of a ticket's legs. If the pool cannot
  fill the ticket that way, the cap relaxes to "all but one leg", so a second sport still gets
  in, and only then lifts; the ticket records `sportCapRelaxed`.
  - The cap applies only when at least two sports have two or more open matches. A sport with
    a single match is never forced in (it would sit in every ticket); it competes on strength.
  - Today almost every real pick is football, because without `THE_ODDS_API_KEY` the other
    sports have no predictions. So expect mostly-football tickets until more sources are
    configured.
- **Tickets differ:**
  - Ticket 1 ("Strongest legs") takes the best-ranked legs.
  - Each later ticket prefers the matches used least by the earlier tickets of its size. If it
    would still repeat an earlier ticket's match set, it leaves those matches out one at a time.
  - No two tickets of a size share the same match set. `overlapMax` records the largest number
    of matches a ticket shares with an earlier one.
  - No match appears in more than half of a size's tickets while the pool can spare it.
  - **Sizes differ too:** among equally strong legs, the matches used least by the sizes built
    so far that day come first, so ticket 1 of the 2-, 4- and 5-leg sizes is not the same games.
  - When the pool cannot make 6 different tickets, fewer are built. Each one records
    `ticketsBuilt` and a `reason`, which the page shows ("4 of 6 tickets: …").
- If the slate cannot fill even one ticket of a size, that size is stored as `insufficient`
  with the number of qualifying matches.

**Excluded matches** (`config/excluded-matches.json`): a match listed there (by `sport` and
slate `id`, with a `reason` and the date `added`) is dropped from the slate on every fetch and
every `rebuild-accas`, including when the stored slate already carried it. The counts are
corrected, and published tickets that held it are rebuilt (and summarised again); the slate's
`accumulatorsMeta.excludedMatches` records what was removed. Use it for a game that has already
been played but whose stale preview a source still links as today's. Earlier days' history is
not rewritten. Since 2026-12-07 the list holds **USC v Penn State** (basketball): a stale
Sportskeeda preview with kick-off "TBD" that had been read as a new game every day since 2026-12-04.

Each built ticket records:

- its combined probability: the leg probabilities multiplied, which assumes the legs are
  independent; null if any leg has no estimate;
- the fair odds implied by that probability (these are not bookmaker prices);
- its band and "1 in N";
- its market and sport mix;
- how many legs are expert-backed, backed by expert and model together, or have no estimate.

Slates stored before tickets existed are read as ticket 1 of 1.

**AI summary** (`scripts/lib/acca-ai.mjs`): when `OPENROUTER_API_KEY` is set, OpenRouter writes a
2–3 sentence neutral summary of a ticket.
- **What it covers:** agreement, the market mix and the weakest legs.
- **How many:** requests go one at a time to stay within free-tier rate limits. At most
  `ACCA_AI_MAX` tickets (default 11: ticket 1 of each size) get one. The rest are marked
  `aiSkipped`, and the page says so.
- **Mixed tickets** (iteration 76): each new mixed batch gets summaries for ticket 1 of its
  `ACCA_MIXED_AI_MAX` smallest sizes (default 4), written when the batch is posted and filled in
  by the summaries step like the day's. The prompt gives each leg its day. A day posts at most 6
  batches, so at most 24 such requests a day beside the day's 11, within the free model's 50 a
  day that the assistant shares. Each batch keeps its own record (`batch.ai`); batches posted
  before this have none, and the page says they were posted before mixed summaries.
- **Wording:** the prompt forbids "certain/safe/banker" language and staking advice.
- **Cut-off replies:** free reasoning models spend part of `max_tokens` thinking, so a reply can
  come back empty or stop mid-sentence. It is retried once with more room (1,500 → 4,000
  tokens); a reply still cut off is trimmed to its last full sentence, never stored half-finished.
- **Failures and status:** if a request fails, that ticket simply has no summary.
  `accumulatorsMeta.ai` reports `ok`, `partial`, `error` or `skipped`.

**Rebuilding without re-scraping:** `npm run rebuild-accas [-- YYYY-MM-DD] [--ai] [--sizes 2,4,5]` loads a stored
slate (from Redis, or `public/data/predictions.json` when Redis is down). It rebuilds the tickets
with the current rules and saves the slate, then re-materialises the snapshot. It fetches no
provider. AI summaries are written only with `--ai`.
`--sizes` rebuilds only the listed sizes and keeps every other ticket and its AI summary (tickets
of one size never depend on another's), e.g. to add the 2-, 4- and 5-leg tickets to a slate
published before they existed; with `--ai` only the new tickets are summarised.

**Grading** reuses the settlement ledger. Each leg takes the grade that `scripts/settle.mjs`
already gave that tip. An accumulator is lost if any leg lost, and won when no leg is pending,
none lost and at least one won. `GET /api/stats` includes `accumulators`, the 31-day record for
each size at both accumulator and leg level (counting every ticket, with `tickets` and `days`),
which the page shows as its track record.

The page offers **Copy selections**, which puts a plain-text list of the legs on the clipboard,
and always shows the 18+ and responsible-gambling notice. It never offers a stake, a booking
code or an outbound bet action.

### Today, the next two days, and mixed tickets (I-19 – I-22)

- **A day's slate holds that day's games.** A game whose stated kick-off falls on another local
  day (`SLATE_TZ`, default Africa/Johannesburg) leaves it. bettingexpert's fixture list states
  the day in `<h4>` headings above each group of games, and its times (list and schema.org
  alike) are Danish wall-clock time, converted from Europe/Copenhagen (`dateHeadings`,
  `parseFixtures`, `BETTINGEXPERT_TZ`; read as UTC they were an hour late, 2026-12-13). A game with no stated date stays.
- **Tomorrow and the day after** are saved by each fetch as slates of their own, outside the
  dated index: `saveSlate(date, slate, { index: false })` stores `slate:{date}` without adding
  it to `slate:index`. Stats, settlement, the auto-update and the midnight build therefore still
  see today as the newest day. `GET /api/slate?date=` serves them, and
  `public/data/upcoming/{date}.json` is their static fallback. Their tickets are **provisional**
  (`accumulatorsMeta.provisional`): they are rebuilt on every run, never carried forward, and
  the day's own 00:01 build posts the final ones.
- **Mixed tickets** (`shared/mixed.mjs`) mix today's, tomorrow's and the day after's open
  games, which have not kicked off. The day cap works like the sport cap: no day holds more
  than two-thirds of a ticket's legs while the pool can fill it. There are 3 tickets per size,
  and they are posted in **batches** on today's slate (`mixed.batches`, ids `{date}-mix{n}`).
  A posted batch never changes. A new batch is added only when a day joins the window or the
  new games reach max(3, 15 % of the last batch's pool), at most 6 a day. Each leg carries its
  `date`. Settlement copies a leg's grade from whichever slate now holds its game
  (`stampMixedResults` → `leg.result`).
- **Same-match combos** (`shared/match-combos.mjs`, iteration 157) are tickets of two or three
  football matches with three linked selections each (a result and two on goals), from this
  season's results in the match's own competition (`m.stats.rates`, football-data.org; six
  games a side at least). The goals each side should score give a score matrix, and a match's
  chance is added up over the scores where all three win. Of the combos of 35 % or more, the one
  these teams raise most above an average match is chosen. A match is in one ticket only
  (iteration 176): pairs first, so 16 matches make eight tickets; from 17 some are threes, and 25 make five of each
  size. When a match leaves the slate its ticket goes, and when one is postponed its ticket stays; with fewer than
  eight others left, pairs are added from matches still to start, under new numbers. Posted once a day on
  `slate.combos`, graded from the final score, with their own record (`comboAccumulators`).
  Cards, corners and "2 up" are left out: no permitted source lists them. The estimates are
  shown on combos only; they are not the published model and join no other chance or record.
  A tracked combo (`comboSlipLegs`) has no leg prices, as linked prices cannot be multiplied: the
  person adds their bookmaker's one price for the bet (`totalOdds`, iteration 158).
- UI: *Predictions* and *Accumulators* have a **Today · Tomorrow · {day after}** switch. A day
  is offered once previews exist for it. *Accumulators* has a second one, **Daily · Mixed · Combos**; Mixed has a batch
  picker and shows later days' kick-offs with their date. Mixed tickets have their own
  record by size there, and *Bet tracker* lists every one of them under **Mixed**, lost ones
  too; they are counted apart from the daily ones because batches share selections.

## Accumulator builder and the assistant's tools

**Paste a placed bet** (iteration 218) reads the text of a bet placed elsewhere, shows the matches, picks and prices found
for checking, and opens them in the builder. Nothing is guessed: a pick it cannot read is chosen from a list, and the stake
is left out while a selection is missing. The text is not sent or kept.

The **Accumulator builder** (`/builder`, with a selection counter in the top bar) is the user's own
accumulator, or "slip". The slip being built is kept in the browser's `localStorage`. Saved
accumulators (including tracked bets) are kept in `localStorage` when signed out, and in the
account when signed in: the list is loaded from `/api/accumulators`, and every save, edit,
duplicate, delete or "track as placed" is sent to it. The browser's own list is left untouched
while signed in, so signing out brings it back. After signing in, a one-time offer imports the
browser's saved accumulators into the account (each once; "Not now" stops the offer for that
account on that browser). Results are graded on the server and never sent from the browser. The
slip otherwise leaves the device only when the user asks the assistant a question, and it is sent
along so the assistant can change it.

**Comparing accumulators** (`shared/compare.mjs`): tick 2 or 3 saved accumulators (and
optionally the one being built) and press **Compare**. Per accumulator: legs, combined odds,
estimated chance and band, the chance the prices imply, and the compounded bookmaker margin.
Matches in more than one accumulator are listed with each one's picks and their relation (same
selection, different selections, or cannot all win). For each pair:

- **Both win** = the chance of the union of their legs, a shared selection counted once and legs
  of one match priced jointly (the same model as the builder), not the product of the two chances;
- **If independent** = P(A)·P(B), for contrast; **at least one wins** = P(A) + P(B) − P(A∧B);
- **φ** = (P(A∧B) − P(A)P(B)) / √(P(A)(1−P(A))P(B)(1−P(B))), the correlation of the two
  accumulators winning: 0 when independent, positive when they win together, negative when one
  winning makes the other less likely. It is undefined (shown as —) when a chance is 0 or 1.

A warning appears when accumulators share a match, and when two back results that cannot both
happen. "Cannot both happen" is decided by logic, not a model: the selections are settled on
every final score up to 20–20, and if no score lets all of them win, the joint chance is exactly
0. The same check gives a single accumulator with contradictory legs on one match a chance of 0
and a `contradiction` warning, even where no goal model is available.

**Selections** (`shared/selections.mjs`):

- Each prediction on an open match is offered once per market and pick, whichever providers back
  it and however they capitalise it, together with Double Chance (1X, X2, 12) and Draw No Bet.
  Both are derived from the match's probability strip and labelled *estimate*. Draw No Bet's
  chance is the chance the side wins **given the match is not drawn**, p(side) ÷ (p(home) +
  p(away)), so its fair price is (p(home) + p(away)) ÷ p(side); a draw voids the leg.
- **Correct score** is offered only when a source published that score (SportsMole does for
  every preview), is tagged **High uncertainty** everywhere (one exact score among dozens), and
  is never chosen by the automatic builder or the assistant's `build_accumulator`; a user may add
  one by hand. Its chance and fair price come from the market goal model when the match has one,
  otherwise it has neither.
- **Asian handicap** is offered only when a source published the pick with a line ("Arsenal
  −0.75", "Chelsea +1", split notation "Arsenal −0.5, −1"), lines in steps of 0.25. Its chance
  (given the bet is settled) and fair price come from the goal model when there is one. No
  source publishes handicaps today, so none appear yet. Totals without a line are not offered.
- Every price says where it came from: a bookmaker average, a price quoted by the source, the
  model's fair price, or an estimate (1 ÷ estimated chance). Today almost every slate price is a
  model price, because no bookmaker feed is configured. Users can therefore enter **their
  bookmaker's price** for each leg, and that price is used instead.
- Combined odds = the product of the leg prices. Potential return = stake × combined odds,
  rounded to 2 decimal places. Estimated chance multiplies the chances of **different** matches;
  legs from the **same** match are combined jointly on that match's Dixon–Coles score matrix
  (e.g. Home win + Over 2.5 at λ 1.6 / μ 1.1 / ρ −0.1 is 29.6 %, not 0.4777 × 0.5064 = 24.2 %).
  When a same-match group has no market goal model, no chance is shown rather than a wrong
  product. The summary also gives the **chance band** (≥ 50 %, 25–50 %, 10–25 %, 2–10 %, < 2 %)
  and "1 in N" (N = round(1 / p)), the chance the prices imply (Π 1/price, margin included; none for legs of one match without the bookmaker's one price, as linked prices cannot be multiplied), and
  the bookmaker margin compounded over the legs, 1 − (1 − m)^N at a stated typical m = 5 % per
  leg (`shared/acca-math.mjs`, which also has the Poisson-binomial `kOfN`). The page warns about
  same-match legs (the combined odds still multiply their prices), legs with no price, and model
  or estimated prices.
- Legs are graded from the settlement ledger's final score: result, totals, BTTS, Double Chance,
  Draw No Bet (draw = void), correct score and Asian handicap (score-matrix settlement rules).
  Quarter lines split the stake: a leg can be **half won** (pays (odds + 1) ÷ 2 per unit) or
  **half lost** (refunds 0.5). A slip pays stake × Π leg factors (won = odds, void = 1); any
  lost leg makes it lost with nothing back; a slip whose best leg is a half loss is lost with a
  partial return.
  Saved accumulators fetch older slates when needed to grade their legs.

**The assistant can build and edit the slip from chat.** It does this through OpenRouter tool
calling (function calling), which `nvidia/nemotron-3.5-super-vl:free` supports. The model chooses
a tool and its arguments; the server runs the tool against the real slate, so every selection, price
and return comes from the data, never from the model.

| Tool | What it does |
|---|---|
| `find_selections` | Search open selections by sport, market (result / double chance / BTTS / totals), team, minimum chance and agreement (expert-backed, or expert and model agree). |
| `get_match_options` | Every selection (the available markets and picks) for one team's match. |
| `get_fixtures` | Fixtures on a slate (the current one, or a retained date), by sport and status, with open / settled counts that ignore the list limit. A date with no slate is an empty result with the reason (not yet published, or outside the 31-day window). |
| `get_match_predictions` | Every prediction for one match with its provider and kind (expert, model, market), and the expert consensus: counts, leading outcome, agreement %, with the note "agreement, not probability". |
| `get_match_statistics` | What BetPredict holds about one match: the probability strip and its source, the fitted goal model, and each tipping provider's settled record on this sport (with a small-sample flag). Form, head-to-head and injuries are returned as `unavailable`, never guessed. |
| `calculate_accumulator` | Combined odds, chance and return for given selection ids (or the slip) without changing it; the same figures as the builder. |
| `save_accumulator` / `list_saved_accumulators` / `load_saved_accumulator` | The signed-in user's saved accumulators (owner-scoped). Signed out, they return "sign in required". Loading replaces the slip. |
| `build_accumulator` | Replace the slip by fixed rules: one leg per match, only legs with a probability estimate, mixed markets unless a market is requested, never correct score. A risk level is a band for the **accumulator's combined estimated chance**, not a minimum per leg (conservative ≥ 25 %, balanced 10–25 %, bold 2–10 %, `RISK_TIERS` in `shared/acca-math.mjs`); legs are swapped one at a time until the chance is in the band and the combined odds in any requested window. If no combination gets there, it says how near the nearest came and whether fewer or more legs would help. |
| `add_selection` / `remove_selection` / `replace_selection` | Edit legs by id or position; `remove_selection` can drop the weakest leg. |
| `set_stake` | The stake (and currency) the user gave. The assistant never suggests one. |
| `get_accumulator` / `clear_accumulator` | Read or empty the slip. |

Every call is checked against the tool's own JSON schema before it runs (unknown arguments, types,
enums, ranges); a bad call, an unknown tool or a server failure inside a tool is returned to the
model as a structured error and the conversation goes on. A match, team or selection that is not on
the slate is an error, and the slip is left unchanged. Each call is counted per tool, with errors
(`usage:tools:*` in Redis; made-up tool names share one `unknown_tool` counter), for the admin
console.

Each answer allows up to 5 rounds of tool calls before a text answer is forced. A changed slip
comes back to the browser, which applies it with **Undo** and shows an accumulator card in the
chat with **Open builder**. Example requests: "Build a conservative 5-leg football accumulator",
"Make one with odds between 5 and 10", "Remove the weakest selection", "Add Under 2.5 for
Leeds", "Set a R500 stake", "Why these legs?".

Not built yet: an admin console, new scraped sources, and Asian handicaps. Team form, injuries
and head-to-head records are not collected, and the assistant says so rather than guessing.

**Conversations are saved for signed-in users.** The first answer creates a conversation titled
from the question; `POST /api/assistant` then takes its `conversationId`, and the model's context
is the stored history (the last 9 messages plus the new question, each cut to 4,000 characters,
with the accumulator summarised in the system prompt), not the browser's copy. A question and
answer are stored only once the answer has arrived, so a failed request leaves no half-turn; a
storage failure is logged and the answer still arrives. The panel remembers the open conversation:
after a reload its messages come back (the builder keeps its own accumulator). The history button
lists conversations to open (which also restores the accumulator the conversation ended with, with
Undo), rename or delete. Signed out, nothing is stored and the chat lasts until the page closes.

Streaming is asked for with `Accept: text/event-stream` or `?stream=1`. The events are `step`
`{ tool, ok }` per tool run, `delta` `{ round, text }` as the model writes, then `done` (the same
body as the JSON reply, with the slip and actions) or `error` `{ error }`; an error mid-stream
applies nothing. A browser that cannot read streams asks for JSON instead, and an event stream
whose body cannot be read incrementally is read whole.

An answer that names a fixture (both teams) gets a card for it, with **Show in predictions**,
which opens that match's row on the Predictions page (`/predictions?match=<id>`). An accumulator
card has Open builder, Copy, Save (while the builder still holds that accumulator) and Undo, and
says that combined odds assume independent selections. Picks of the retired placeholder model
are never described to the assistant as predictions.

While the assistant works, the panel lists each step as it happens ("Searching selections on the slate", "Building your accumulator", with ✓ or ✕), streamed from the server; the answer then appears as the model writes it (text from a round that ended in tool calls is replaced by the next round's).

## Prediction algorithms

The full, cited research is in [docs/research/ALGORITHMS_RESEARCH.md](docs/research/ALGORITHMS_RESEARCH.md),
with the working notes and runnable worked examples in `research_notes/`. The build backlog
(`PROMPT.md`, items A1–A12) and the test vectors (`TEST.md` §3.11) come from it.

### Where the code is today

| Area | Current behaviour | Problem |
|---|---|---|
| Model probabilities (`modelPredict`) | **Fixed (A3):** the seeded placeholder is gone; the model reports `unavailable` (no probabilities, no tips) until a fitted model exists, with a per-sport reason from `ratingMethod` (A11); matches without bookmaker odds show "Model unavailable" | A fitted model needs historical results (A6–A8, waiting on the data-source decision) |
| Calibration (A9) | `shared/calibration.mjs`: Platt and beta calibration (Newton/IRLS), pool-adjacent-violators isotonic regression (only from 1,000 points), the power map and its log-loss fit, equal-mass reliability bins with Wilson intervals (ties never split), ECE and the exact Murphy decomposition; `walkForward` maps each forecast only with forecasts settled strictly earlier (none below 100, Platt below 1,000, then isotonic). The stats run adds `scores.calibration` per forecaster and **Performance** shows a reliability diagram for the market and the model | No scored forecasts yet on this machine (no Odds API key, no fitted model), so the diagrams say how many they still need; no recalibration is applied to displayed probabilities until a model exists |
| Ratings (A11) | `shared/ratings/` has World Football Elo, 538 NBA and Paine NHL Elo (MOV multipliers, autocorrelation, carryover, P(overtime)), Glicko-2 and pi-ratings, plus a normal margin model (`shared/models/margin.mjs`) that refuses to run without a measured σ. Only sourced constants are used; `ratingMethod(sport)` registers football, basketball, ice hockey and tennis, and every other sport is `unavailable` with that reason | Not fitted: ratings need a season of results and a walk-forward check (A6–A8), so `modelPredict` still publishes nothing and says what each sport lacks |
| Odds → probability (`eventToEntry`) | **Fixed (A1):** power-method de-margining (`shared/odds.mjs`; Shin, additive, odds-ratio and proportional also available), full precision, with the booksum, method, bookmaker count and snapshot time stored on the match as `market` | — |
| Source consensus | **Fixed (A10):** still one vote per provider, but the stats run measures how alike the expert sources pick (pairwise Cohen's κ, ρ = n-weighted mean over pairs with ≥ 20 shared matches) and the UI shows "3/3 (≈ 1.4 independent)" via n_eff = m / (1 + (m − 1)ρ); unmeasured until enough shared picks exist (none yet), and then no number is shown. `shared/aggregate.mjs` also has linear and log pools, naive Bayes, κ, favourite-copy rate and a shrunk confusion matrix and a consensus *probability*: the de-margined market updated by each expert pick (naive Bayes), each source's settled confusion matrix shrunk (20 pseudo-matches per row) toward the bookmaker favourite's hit rate, tempered by n_eff / n; with ρ unmeasured the picks count as one. Shown in the expert panel and given to the assistant only with a market price and ≥ 30 settled priced matches | Needs `THE_ODDS_API_KEY` and settled history before it appears (none on this machine yet) |
| Accuracy (`stats.mjs`) | **Fixed (A2):** every rate has `n` and a 95 % Wilson interval; frozen forecasts are scored with log loss, RPS and Brier, and the model is compared with the market (skill score, Diebold–Mariano) | — |
| Accumulators (`slipSummary`) | **Fixed (A5):** legs in different matches multiply; legs in the same match are priced jointly from that match's score matrix (`chanceMethod: 'joint'`). The builder, compare view and assistant show the compounded bookmaker margin 1 − (1 − m)^N, the price-implied chance, the combined-chance band and "1 in N" | Combined odds still multiply the prices (that is how a bookmaker pays); the independence note says so |
| Risk tiers | **Fixed (A12):** a risk level is a band for the accumulator's combined estimated chance (conservative ≥ 25 %, balanced 10–25 %, bold 2–10 %); the builder swaps legs until the slip is in the band, or says how near it got. The daily accumulators keep a 50 % leg rule as eligibility, not risk | Automatic builds need legs with a probability estimate, which on this machine needs `THE_ODDS_API_KEY` |

### What the research recommends (in build order)

1. **The market is the prior.** De-margin bookmaker odds with the **power** method (Shin is
   also available) instead of proportional normalisation. In the 2017 Soccer Prediction
   Challenge, bookmaker odds (RPS 0.2020) beat every submitted model. A model may move away from
   the market only where it has measured skill.
2. **Score forecasts properly:** log loss (primary), RPS for the ordered 1X2 outcome, and
   Brier. Report skill against the market, Wilson intervals on every hit rate, and sample
   sizes. Telling a 55 % source from a 50 % one takes about 600–800 settled picks.
3. **Remove the seeded model.** Show "unavailable" until a real model exists.
4. **Football: one Dixon–Coles score matrix**, P(home goals = i, away goals = j), prices every
   market consistently: 1X2, double chance, draw no bet, totals on any line, BTTS, correct
   score, team totals and Asian handicap. It can first be backed out of the market's 1X2 and
   O/U 2.5 odds, then fitted on historical results (time-weighted maximum likelihood, in plain
   JS).
5. **Accumulators:** legs from the same match get a joint probability read off the matrix. In
   the worked example, Home win + Over 2.5 is 0.296 jointly, not 0.242 multiplied. Show the
   compounded bookmaker margin (5 legs at 5 % each is ≈ 22.6 %) and a "1 in N" chance.
6. **Other sports:** Elo variants with sourced constants (World Football Elo, 538-style NBA and
   NHL with margin-of-victory multipliers and season carryover), and Glicko-2 for tennis and
   sparse schedules. Sports with no verified method stay "unavailable".
7. **Combine sources as probabilities** with a log-odds pool, and discount sources that
   correlate: five sources with correlation 0.6 are worth about 1.5 independent ones.
8. **Validate with walk-forward backtests** against closing odds, recalibrating (Platt or beta;
   isotonic only with ≥ 1,000 points) before any model probability is shown.

Data for fitting comes from football-data.co.uk (results and closing odds; no published
licence, so raw files stay private), openfootball (CC0), Cricsheet, nflverse and Retrosheet.
The free Odds API tier has no history, so BetPredict should keep its own timestamped odds
snapshots from now on. None of this changes the product's stance: probabilities are estimates,
there is no staking advice, and Kelly is mentioned only as theory.

## How the pipeline works

```
scripts/fetch-predictions.mjs  ──▶  Redis (slate:DATE, 31-day TTL)  ──▶  scripts/settle.mjs
   │  bettingexpert fixtures (9 sports)                                    │  grades pending matches
   │  SportsMole / Sportskeeda verdicts                                    │  (headline + every tip)
   │  The Odds API bookmaker odds                                          │  against final scores
   │  BetPredict Model (unavailable until fitted)                          │
   │  integration report per provider (ingest.providers)                   ▼
   └───────────────────────────────────────────────▶  public/data/{predictions,dates,stats}.json
                                                       public/data/history/<date>.json
   React app ◀── live API (Redis) ◀── or static JSON snapshots when the API is unreachable
```

**Where final scores come from.** `settle.mjs` asks, in order: The Odds API `/scores`
(basketball and cricket, with `THE_ODDS_API_KEY`), manual overrides
(`public/data/results-override.json`), **football-data.org** (with `FOOTBALL_DATA_API_KEY`; one
request per 10 retained days, the 12 free-plan competitions) and TheSportsDB (free key "123":
only a few events a day). Preview sites shorten names ("Nottm Forest", "Qpr"), so a score is
matched to a fixture by team identity (`shared/identity.mjs`), only among results of the slate's
own date and the next day, and never when two results fit. Every score is validated first
(whole numbers, at most 31 for football, 300 for basketball and 999 for cricket; real team names; a real date); a malformed one is refused and logged
(`result_rejected`). When two sources disagree, the first in that order stands, except that a
manual override replaces any of them; each disagreement is logged (`result_conflict`) and
counted in the run's summary. **Without a result key most matches
stay pending**: on 2026-12-07 the free sources settled 0 of the 42 tipped matches of 4–5 Dec.


**How a tip is graded.** Each tip gets a grade from the final score (`gradeTip` in
`shared/predictions.mjs`): result, correct score, BTTS and totals as before, and also Asian
handicap (any sport's line; a push is void), European handicap (three-way: a draw after the
handicap loses), Draw No Bet (a draw is void) and Double Chance. Quarter lines (handicap
"-0.75", totals "Over 4.75") stake half on each neighbouring line, so they can be **half won**
or **half lost**. The backtest prices those exactly (a half win returns (odds − 1) ÷ 2, a half
loss −0.5); hit rates count a half win as won and a half loss as lost. Markets a score cannot
settle (scorers, first-half lines, "Other") stay void. Matches settled before 2026-12-18 keep
their grades.
The slate date is the local date in `SLATE_TZ` (default Africa/Johannesburg), not UTC.

Redis is the **source of truth** (durable store + settlement ledger). Re-running the fetch on the
same day never rewrites history (`carryForward`): each match's frozen probability forecasts
(`forecasts.market` / `forecasts.model`, with `createdAt` and the odds snapshot, used for proper
scoring), settled results, matches that dropped off fixture pages and the day's published
accumulators are kept. The daily job
materialises static JSON snapshots as a fallback, so the frontend works without a live server.

Code layout:

- `shared/predictions.mjs` — the single implementation of headline selection, outcome mapping,
  grading, provenance normalisation and consensus, used by the pipeline, API and UI alike.
- `shared/accumulators.mjs` — accumulator leg selection and grading (pipeline, stats and UI).
- `shared/calls.mjs`, `src/hooks/useCalls.js` — the reader's own calls (`localStorage`, or the account through `server/calls.mjs` when signed in): what may be typed, when a call closes, how it
  is settled from the day's match list and scored. Shown by `src/components/YourCall.jsx` and `src/pages/Calls.jsx`.
- `src/hooks/useFollowed.js` — the teams and competitions the reader follows (`localStorage`), matched
  within a sport by `teamKey` and `competitionKey` (`shared/competition.mjs`). `?teams=followed` on
  `/predictions` lists only their matches. `src/components/following.jsx` loads on demand.
- `src/hooks/useNotices.js`, `src/components/Notices.jsx` — in-app notices, each off until the reader turns it
  on: a followed match starting within the hour (only with a stated time zone), and the day's accumulators
  posted. They show only while the site is open, never during a break or on the support page, and not in a
  visit that reports a lost bet. The choice and what was seen are kept in `localStorage`.
- `server/push-notices.mjs` — the same notices to a phone or computer while the site is closed (iteration 151),
  for a signed-in reader who turns them on per device (`src/components/PushSwitch.jsx`, `src/lib/push.js`,
  `server/push.mjs`; the offline worker shows them). What a notice is about: `shared/notices.mjs`, for both.
- `shared/odds-format.mjs` — a decimal price shown as fractional or American odds. Components take
  their formatter from `useFmtOdds` (`src/hooks/useOddsFormat.js`; the choice is kept in
  `localStorage`). Storage, sums, price inputs, CSV files and the assistant's replies stay decimal.
- `shared/odds.mjs` — bookmaker-margin removal (`demargin`: proportional, additive, power, Shin, odds ratio).
- `shared/value.mjs` — EV, edge, implied probability and fair odds, with 95 % intervals across bookmakers.
- `shared/ratings/elo.mjs`, `shared/ratings/glicko2.mjs`, `shared/ratings/pi.mjs` — rating engines
  with sourced constants; `shared/ratings/index.mjs` — the verified method per sport, or why there is none.
- `shared/calibration.mjs` — calibration fits (Platt, beta, isotonic, power map), reliability bins, ECE, Murphy, walk-forward.
- `shared/models/margin.mjs` — normal margin model (P(margin > line) with a measured σ).
- `shared/models/score-matrix.mjs` — Dixon–Coles score matrix and the settlement of every football
  market on it (1X2, double chance, DNB, Asian handicap and totals on whole / half / quarter lines,
  team totals, BTTS, correct score) as win / push / lose with fair odds.
- `shared/models/implied-goals.mjs` — the Dixon–Coles goal rates (λ, μ, ρ) implied by margin-free
  1X2 and Over 2.5 probabilities (Levenberg–Marquardt; ρ = 0 and `totalsAssumed` without totals).
- `shared/metrics.mjs` — proper scoring rules (log loss, RPS, Brier, skill score), binomial intervals
  (Wilson, Jeffreys, Clopper–Pearson), exact binomial test, shrinkage, Benjamini–Hochberg and
  Diebold–Mariano (HLN-corrected).
- `scripts/lib/` — HTTP (timeouts/retries/pool), providers (parsers + scrapers), slate assembly,
  Odds API client, results collection, settlement, stats, Redis store, OpenRouter client and
  accumulator AI summaries.
- `server/app.mjs` — the Express API (`server/index.mjs` is the process entry).
- `server/assistant.mjs` — the grounded OpenRouter assistant behind `/api/assistant`, with a tool loop.
- `server/slip-tools.mjs` — the assistant's tools (fixtures, match predictions and statistics, search selections, build / edit / calculate the accumulator, stake, saved accumulators), with schema validation of every call.
- `shared/slip.mjs` — a slip's odds, returns and grading. Its checks and cleaning are in `shared/slip-fields.mjs`, the part every page loads.
- `shared/selections.mjs` — what can go on a slip: a match's selections, search, rule-based auto-build, and the copied text.
- `shared/paste-bet.mjs` — reads the pasted text of a bet already placed (`src/components/PasteBet.jsx`), by rules and in the browser; what is not certain is left for the person.
- `shared/wilson.mjs` — the 95% range beside every hit rate, without the rest of `metrics.mjs`.
- `shared/bet-history.mjs` — the Tracker's reports: periods, highlights, running profit, record by size and category.
- `src/` — React app: `lib/` (pure derivations), `hooks/` (data + routing), `components/`, `pages/`.

### Sources and provenance (honest accounting)

- **bettingexpert** — fixtures, kick-off times and deep links, scraped live. Its community tip
  verdicts render client-side, so each match links to them instead.
- **SportsMole** — `We say: Home X-Y Away` scoreline verdicts → Match Result, Correct Score,
  Total Goals and BTTS.
- **Sportskeeda** — football scorelines + stated `Tip N` lines; basketball/cricket quoted
  moneylines (→ market-implied probabilities), stated tips or a stated favourite.
- **The Odds API** — bookmaker consensus prices for basketball & cricket (and final scores for
  settlement), and for football in the leagues listed in `ODDS_API_FOOTBALL_LEAGUES` (default:
  the top five European leagues; 2 credits per league per fetch). Football requests 1X2 and
  Over/Under: the 2.5 line is averaged over the books that priced both sides and de-margined
  (power method) into `match.totals`, and the Dixon–Coles goal rates that reproduce 1X2 and
  Over 2.5 are stored as `match.goals` (`lambda`, `mu`, `rho`, fit error `sse`, `fitted`;
  `totalsAssumed: true` when no book priced the totals). Needs `THE_ODDS_API_KEY`; reported as
  *Not configured* when unset. Builder, accumulator and assistant chances for totals (half lines)
  and both-teams-to-score then come from that goal model's score matrix (labelled *market goal
  model*), and a totals pick at the priced line carries the bookmaker Over/Under price.
- **FootballWhispers / DailySports / JohnnyBet** — a static, hand-curated set for 2026-06-09
  only; it is never attached to later meetings of the same teams.
- **BetPredict Model**: **unavailable**. The earlier placeholder drew its probabilities from a
  pseudo-random generator seeded per matchup and date; it was removed (backlog A3). The model
  publishes nothing until a fitted, validated model exists (A4, A7, A11); the integration report
  shows it as `unavailable` with the reason. See *Prediction algorithms* below.

### Source registry, switches and fetch jobs

`shared/sources.mjs` declares every provider once: id, role (fixtures, expert, market, stats),
kind (scrape, api, static), sports, URL and fetched paths, a robots.txt note, a terms note and
the env var it needs (The Odds API: `THE_ODDS_API_KEY`; football-data.org:
`FOOTBALL_DATA_API_KEY`). Each fetch run:

- **Gates** every source: one listed in the `sources.disabled` setting is *Disabled* and never
  contacted; one missing its env var is *Not configured* and skipped without an error.
- **Retries** network errors, timeouts, 5xx, 408 and 429 with growing backoff (2 retries by
  default); any other 4xx fails at once. Retries are counted per host.
- **Detects parser drift**: a source that returns no items, without an error, after the previous
  run returned some is reported *degraded* ("page may have changed"), not *empty*. The other
  sources are unaffected.
- **Records a job** (`type: 'fetch'`) in the database with the overall status (`ok`, `partial`,
  `error`, `skipped`), the failing sources in `error`, and per source the status, item count,
  time taken and retries. Failed runs are also kept in the failure index. The slate carries the
  job id (`ingest.jobId`). Without the database the slate is still built, every source enabled,
  and the run is not recorded.

| Id | Source | Role | Kind | Sports | Needs |
|---|---|---|---|---|---|
| `bettingexpert` | bettingexpert | fixtures (the day's matches and links) | scrape | 9 sports | — |
| `sm` | SportsMole | expert previews and predicted scores | scrape | football | — |
| `sk` | Sportskeeda | expert predictions | scrape | football, basketball, cricket | — (see the robots note below) |
| `sa` | Statarea | published 1 / X / 2 tips from its free predictions page | scrape | football | — |
| `bet` | bettingexpert tipsters | Community tipsters' picks from the match pages of listed fixtures with tips (up to 40 a run, busiest first), in every market: result, totals, BTTS, Asian and European handicap, draw no bet, double chance, and others under "Other"; one pick per market (the majority; a tie keeps none) at the median quoted price; terms not reviewed | scrape | 9 sports | — |
| `sv` | SoccerVital | 1 / X / 2 tips, Over/Under 2.5 tips and predicted scores from its day pages; terms forbid reproduction, enabled by the user's decision (2026-12-08) | scrape | football | — |
| `oddsapi` | The Odds API | bookmaker odds and scores | api | football, basketball, cricket | `THE_ODDS_API_KEY` |
| `footballdata` | football-data.org | match statistics (table, form, head-to-head) | api | football | `FOOTBALL_DATA_API_KEY` |
| `curated` | FootballWhispers · DailySports · JohnnyBet | hand-collected expert tips for one past date | static | football | — |

Final scores for settlement come from The Odds API, manual overrides and TheSportsDB
(`scripts/lib/results.mjs`); they are not registry sources and cannot be switched off.

The robots.txt notes were checked on 2026-12-05 for the paths fetched. All are allowed for
generic crawlers. **Sportskeeda blocks named AI crawlers** (GPTBot, ClaudeBot, CCBot,
anthropic-ai and others) from the whole site, and BetPredict fetches with a browser user agent
while its data reaches an AI assistant. Decide whether that is acceptable before production use.
No site's terms of use had been reviewed before 2026-12-07; the registry says so for each.

**Statarea** (added 2026-12-07, I-04): robots.txt is `User-agent: * / Allow: /` and blocks no
AI crawler; its terms (`/help/terms`) forbid sharing or reproducing *purchased* information and
say nothing about the free predictions page or automated reading. BetPredict reads only
`/predictions/date/{date}`, for the day and the next two (each page once a run), and keeps only the published tip: **1** → "<home> to win",
**X** → "Draw", **2** → "<away> to win", as a Match Result pick with no price and no
confidence. The page's percentages are Statarea's own model, not market odds: the one for its tip is kept
(`statedChance`, from iteration 147) only to check how often such tips win, shown as totals on its
record page and left out of `/api/slate` and the static snapshots;
Double Chance tips (1X, X2) are skipped because settlement does not grade that market; played
matches are skipped. The page shows its clock times in the zone it detected for the visitor and
names it in its zone menu; times are converted with that zone (`statareaZone`), and a page
naming none keeps the date only (2026-12-13: 43 of 43 agreed with SoccerVital and
football-data.org). Other sites checked the same day and not added: Forebet and PredictZ (HTTP 403 to
an automated client), WinDrawWin (403 on its pages and terms), OLBG (robots.txt blocks ClaudeBot,
anthropic-ai, GPTBot, CCBot), Vitibet (robots.txt blocks AI crawlers), footballpredictions.net
and FreeSuperTips (terms: copying "only for personal, non-commercial use unless expressly agreed
in writing").

### Match statistics (`scripts/lib/match-stats.mjs`)

With `FOOTBALL_DATA_API_KEY` set, each fetch run asks [football-data.org](https://www.football-data.org)
(v4) for the day's matches in the competitions the key covers (12 on the free plan: the top
five leagues, Championship, Eredivisie, Primeira Liga, Brazil's Série A, Champions League,
World Cup, Euros), matches them to the slate (both teams the same way round; kick-offs within
15 minutes when both are UTC), and for each competition reads its league table and this
season's finished matches. Each covered match gets `stats`:

- **League table:** position (of how many), points, played, goals for and against and the
  difference, from the TOTAL table. Cups and knockout stages have no table (the API answers
  404): shown as "Not available".
- **Form:** the team's last 5 results before kick-off in this competition this season, newest
  first, with goals. Computed from the results, not from the table's `form` field, whose
  availability on the free plan is not documented.
- **Goal trends:** of the team's games before kick-off in this competition this season, how many went over 2.5
  goals, saw both teams score, and ended without a goal against, on the 90-minute score: all games, and those at
  home (home side) or away (away side; not in the World Cup and Euros), with the days since its last game there.
- **Head-to-head:** this season's meetings in this competition, either venue. The provider's
  separate head-to-head resource is not described in its documentation, so it is not used.

Only documented endpoints are called (`/matches?date=`, `/competitions/{code}/standings`,
`/competitions/{code}/matches?status=FINISHED`). Responses are cached in Redis
(`cache:stats:fd:*`: the day's list 1 hour, tables and results 6 hours). The client waits when
`X-RequestsAvailable` reaches 0 (for `X-RequestCounter-Reset` seconds), retries a 429 once, and
stops at 30 requests a run, keeping what it has; matches with expert tips are served first.
The source report (count, covered, requests) appears in the fetch job and the admin console.

Without the key nothing is requested, and every statistic of every match reads "Not available"
with the reason (no provider configured; football only; not covered by the provider; provider
unreachable). Nothing is estimated. The assistant's `get_match_statistics` returns the same data
or the same reasons. Injuries and team news are not collected.

### One match, one tip, one vocabulary (`shared/identity.mjs`)

- **Same fixture across sources.** Team names are compared by key (accents, case, punctuation
  and filler words such as FC / AFC removed; a short list of unambiguous short forms expanded:
  Man Utd, Spurs, Wolves, PSG…). Two names match when every word of the shorter is in the longer
  and one of them is distinctive (4+ letters, not "United", "City", "Real"…); U21 / II / Women
  sides never match the first team. A fixture is the same when both teams match, in either
  orientation (scorelines are flipped), and, when both kick-offs are known in UTC, they are within
  15 minutes. Bare "15:00" times are never compared across sources, because their zones are not
  stated. Unlisted matches covered by two sources are added once.
- **bettingexpert featured matches** (the day's main games, in different card markup) are read
  from their schema.org `SportsEvent` block: both teams, the competition (`league`) and the UTC
  start (`kickoffUtc`). The same block on a normal card adds those fields to it. The Odds API's
  `commence_time` is kept as `kickoffUtc` too. On the cards checked, bettingexpert's displayed
  times equal the UTC start, but the other cards' times are not converted on that evidence.
- **Kick-off times from the previews (I-02):** a Sports Mole preview states its kick-off in the
  event header ("Dec 8, 2026 7.45pm"), in UK time (checked against football-data.org on
  2026-12-07); it is converted from Europe/London to `kickoffUtc`. With
  `FOOTBALL_DATA_API_KEY`, football-data.org's `utcDate` fills the kick-off of any covered match
  still without one; a time a source stated is never overwritten. A preview for a later day
  shows that day ("8 Dec 19:45") and stays *upcoming* until its UTC kick-off. Nothing is
  guessed: a page that states no time leaves the match "TBD".
- **Settlement coverage (I-03):** `npm run settle` asks football-data.org for every fixture
  (any status) from the oldest retained date to 3 days after the newest (`dateTo` is
  exclusive, so the request sends the day after), and records on each unsettled tipped match
  whether a result source lists it (`resultSource: { provider, competition, checkedAt }`;
  basketball and cricket count as covered only with `THE_ODDS_API_KEY`). A match kicking off
  after that window stays unchecked. 48 h after kick-off (or after the slate day when no time is
  stated) a match no source lists is **"No result source"**, not pending: on the board, in
  `/api/dates` (`noSource`) and `/api/stats` (`noSource`, `daily[].noSource`). `/api/stats`
  `coverage` and the **Data sources** page list tipped matches per sport and competition
  (tipped, settled, listed, no result source, not checked yet; each fixture once); the admin
  data-quality panel shows the count and the competitions with gaps. An unlisted match whose
  page is a Sports Mole preview gets its competition from that page's header (at most 25
  articles a run). TheSportsDB's free key is still asked but counts as covering nothing.
- **Tips are stored once** per provider, market and pick (case and spacing ignored), with the
  market mapped to the app's names (1X2 → Match Result, BTTS → Both Teams To Score…; unknown
  names are kept), the page it came from (`sourceUrl`; the provider's site for the hand-curated
  set) and `retrievedAt`.
- **History across refreshes of the day:** a tip seen again keeps `firstSeenAt`; a pick a
  provider changed, or a market it dropped for a match it still covers, moves to the match's
  `tipHistory` with `replacedAt` / `withdrawnAt`; a provider that returned nothing for the match
  this time keeps its tips. **Picks are locked at kick-off** (`scripts/lib/pick-lock.mjs`): from
  the stated start on, a match keeps the tips and prices it had, and a tip first seen later goes
  to `tipHistory` with `lateAt`, never graded or counted. Settlement applies the same rule before
  it grades. A match with no `kickoffUtc` cannot be locked. A settled match's tips are frozen as
  graded.

Provenance rules (slate schema v2):

- Only numbers a source actually published are shown. Each price carries `oddsKind`:
  `bookmaker` (averaged across bookmakers), `quoted` (stated in the source article) or
  `model-fair` (the model's own price, shown as "fair"). Scraped verdicts without a quoted
  price show no odds. Confidence is shown only for the model, where it is calculated.
- `probsSource` says whether the probability strip is **market-implied** (margin removed by the
  power method, p = π^k; the match's `market` record keeps the booksum, k, bookmaker count and
  snapshot time) or a **model estimate**. Bookmaker probabilities are never presented as expert opinion.
- **Expected value with an interval** (`shared/value.mjs`). For a price `o` and a probability `p`,
  EV = p·o − 1, implied probability = 1/o and fair odds = 1/p. Each bookmaker that prices every
  outcome gives its own margin-free probability; the match's `market.intervals` holds a 95 %
  Student-t interval across them (`market.intervalBooks` books), and `market.best` the best price
  per outcome with its bookmaker. EV is linear in p, so the interval maps straight onto EV. The
  verdict is **+EV** only when the whole interval is above zero, **−EV** when it is all below,
  "Unclear" when it spans zero and "No interval" with fewer than two complete books or a model
  probability (model parameter uncertainty is not published yet). The match details show EV for
  every bookmaker or quoted result pick, never for the model's own fair price, and a best-price
  table in the market panel. On the match list, a row is marked **+EV** when one of its outcomes
  is +EV at the best price (the one with the highest EV is named), and the Predictions filter
  "Expected value" can show only those matches. A model probability is never marked: it has no
  interval yet. EV is an estimate, never a promise of profit.
- **Expert consensus** counts one vote per provider on the match-result market; tips that cannot
  be mapped to an outcome are ignored, never guessed. The market and the model are shown beside
  the vote, not inside it. Agreement is shown as a count ("3 of 3 sources"), never as a
  percentage, with the note that agreement is not a probability. Once the sources' dependence
  is measured (`stats.dependence`), it adds "≈ n independent"; until then it says it is not
  measured. Where the match has a bookmaker price and enough priced matches have settled
  (`stats.consensusModel`), the expert panel also shows **"Market updated by the experts"**,
  next to the market alone, with the record and assumptions behind it.
- Slates written before v2 are normalised on read: placeholder odds/confidence are dropped and
  reversed correct-score orientation is repaired.
- Slates stored before the seeded model was retired (A3) are normalised on read, by the server
  and the app: its tips (model tips without `modelVersion`) are kept but marked `retired` with
  their numbers removed, and never used as a headline, consensus vote, selection or new grade;
  its match probabilities are hidden (`unavailable`); the slate is flagged `legacyModel` and its
  accumulators `legacy`, so their chance, fair odds, per-leg chances and AI summary are withheld.

## Results tracking & history (Redis)

Each daily slate is stored as `slate:<date>` with a **31-day TTL** (the retention window).
`scripts/settle.mjs` grades each pending match's **headline tip** (`result.status`) and **every
individual tip** (`result.tipResults`, aligned with `tips`) against the final score, then writes
the result back to the same Redis slate. Settled headlines are never re-graded; older results
missing per-tip grades are backfilled from their stored score.

- Accuracy = won ÷ (won + lost). Void grades (markets a scoreline can't settle, pushes on whole
  lines) and pending matches are excluded and reported separately.
- `/api/stats` `scores`: proper scores of the frozen match-result forecasts, per forecaster
  (`market`, `model`: `n`, mean log loss, RPS, Brier), the model against the market on the same
  matches (`paired`: skill = 1 − model ÷ market per rule, Diebold–Mariano test on log loss), and
  what was left out (`excluded`: forecasts made after the start, matches without a usable score,
  scored forecasts whose start time is unknown). Shown on Performance as *Probability scores*.
- Every rate in `/api/stats` carries `n` (won + lost), `rate` (unrounded), `ci` (95 % Wilson
  interval, as proportions) and `small` (n < 20); `accuracy` is the rounded percentage. A 30-of-50
  record has the interval [0.46, 0.72]: consistent with a coin flip.
- Match-level and prediction-level accuracy are reported separately; identical repeated tips
  count once.
- **Scores**: The Odds API `/scores` (basketball, cricket) and TheSportsDB (football, free test
  key `123` by default — the old public key `3` was disabled upstream; set `THESPORTSDB_KEY` for
  a premium key; finished events only, I-24).
- **OpenLigaDB** (football, I-24): Champions, Europa and Conference League from the open API
  (no key), one request per league per run. Only matches it marks finished, the "Endergebnis"
  of matchday games, never extra time or penalties. Data under ODbL 1.0; the Data sources page
  carries the attribution "Daten von OpenLigaDB (www.openligadb.de), lizenziert unter ODbL 1.0".
  The league shortcuts are per season (`scripts/lib/openligadb.mjs`).
- **Manual backfill**: `public/data/results-override.json` like `{ "Home Team|Away Team": "2-1" }`.

## Application data (Redis key schema)

`scripts/lib/db.mjs` holds users, sessions, saved accumulators, assistant conversations, jobs
and settings in the same Redis, under a versioned key schema. It runs on a small key-value
interface: `redisKv` over node-redis in production and `memoryKv`, an in-memory double with the
same semantics (TTL included), in tests. One contract suite runs against both.

| Key | Holds |
|---|---|
| `schema:version` | last applied migration (`npm run migrate`, `scripts/migrate.mjs`) |
| `user:{id}`, `user:email:{email}`, `users:index` | user (email stored lower-case and unique, password hash, role `user`/`admin`) |
| `session:{sha256(token)}`, `user:{id}:sessions` | session with a Redis TTL (30 days); only the token's hash is stored |
| `acca:{id}`, `user:{id}:accas` | saved accumulator, owner-scoped, sanitised like a browser slip |
| `conv:{id}`, `user:{id}:convs` | assistant conversation (last 100 messages) and its slip |
| `job:{id}`, `jobs:index`, `jobs:failures` | job runs: the latest 200 kept, failures kept up to 500 |
| `slate:{date}`, `slate:index` | a day's slate (31-day TTL) and the sorted index of retained days; the next two days' slates are stored without an index entry (I-20) |
| `settings` | validated settings (`assistant.enabled`, `assistant.model`, `sources.disabled`, `accumulators.minLegProb`); defaults fill gaps |

Slates, summaries, locks, rate limits and idempotency records share the same Redis; the full key
registry, with each key's type and lifetime, is in [docs/DATABASE.md](docs/DATABASE.md#key-registry).
Corrupt JSON is logged and skipped, never fatal. Deleting a user removes their sessions,
accumulators and conversations. Migrations are numbered and idempotent: running
`npm run migrate` twice changes nothing the second time.

## Setup & daily automation

```bash
npm install
npm run redis                  # start the Redis container (Docker, persistent volume)
npm run migrate                # bring the Redis key schema up to date (idempotent)
cp .env.example .env           # THE_ODDS_API_KEY, THESPORTSDB_KEY, REDIS_URL (all optional)

npm run update                 # one full cycle: fetch → settle → materialise
npm run fetch                  # today's slate (→ Redis + predictions.json)
npm run settle                 # settle finished matches + rebuild history/stats
npm run rebuild-accas          # rebuild today's accumulator tickets from the stored slate (no scraping)
npm run unsettle -- --date YYYY-MM-DD --home "Team" --away "Team" --reason "why" [--apply]
                               # remove a wrongly graded result (dry run without --apply); settle grades it again
npm run history:load -- [--div E0,SP1] [--seasons 2022-2025] [--dry-run]
                               # football-data.co.uk results + closing odds for the model (A6); private
                               # files in data/football-data-uk/, robots.txt obeyed, once a day per file
npm run backtest -- [--div E0] [--xi 0.002] [--sparse prior|abstain]
                               # Dixon–Coles vs the closing market on those files (A7/A8): ξ tuned on
                               # earlier seasons, last season held out; verdict + private report
npm run model:fit -- [--div E0] [--xi 0.002] [--sparse prior|abstain]
                               # backtest + final fit per division (M-11) → config/models/football-dc.json
                               # (parameters and verdicts only, no raw data); ship it in a pull request.
                               # Also stores 100 refits on resampled matches (`bootstrap`), which give
                               # model probabilities their 95% ranges and model EV its verdict
npm run model:names -- [--days 7] [--json]
                               # share of the slates' covered fixtures whose teams match the model (M-14),
                               # and every unmatched name (candidates for FDUK_ALIASES); reads only
```

Schedule it daily (default 00:01, when the day's tickets are built; the running API also does this itself):

```bash
bash scripts/setup-cron.sh           # install
bash scripts/setup-cron.sh 07:30     # custom time
bash scripts/setup-cron.sh --remove  # uninstall
```

## API server (live from Redis)

```bash
npm run server   # http://localhost:3001  (also serves the built SPA from dist/)
```

| Endpoint | Description |
|---|---|
| `GET /api/health` | Readiness: Redis connectivity (503 if Redis is down or slow; 2 s timeout) |
| `GET /api/live` | Liveness: 200 `{ status: "ok" }` whenever the process answers; checks no dependency |
| `POST /api/cron/fetch`, `POST /api/cron/settle` | Scheduled work, with `Authorization: Bearer <CRON_SECRET>` (401 otherwise, 503 without a secret). One step per call under the shared refresh lock, with a `cron:<task>` job record. `fetch` is skipped while the newest slate is under 45 minutes old, so a duplicate or late call does nothing; the first call of a new local day builds that day's slate and tickets. On Vercel there is also `POST /api/cron/summaries`: the fetch publishes the tickets with their AI summaries pending, and this step writes as many as fit in 150 s, then the next call continues |
| `POST /api/cron/accounts` | As above, once a day: deletes accounts nobody has used for `UNUSED_ACCOUNT_MONTHS` (`shared/legal.mjs`); deletes nobody while that is not set. `POST /api/cron/accounts-missed` (and `backup-missed` on Vercel) runs the daily job only when it has not succeeded that day. Who is never deleted: [docs/LEGAL_PAGES.md](docs/LEGAL_PAGES.md) |
| `POST /api/cron/notices` | As above, twice an hour: sends the notices people asked for to their devices, and answers with counts only. Takes no refresh lock and writes no job record; each run is logged as `push_notices_run`. Who gets what, and when nothing is sent: `server/push-notices.mjs` |
| `POST /api/client-errors` | A crash the web app caught, for the server log: `{ kind, message, name?, stack?, componentStack?, page?, release? }` with `kind` one of `render`, `error`, `rejection`, `chunk` → 204, logged as `client_error` (`chunk`, a page's code missing after a deploy, as a warning) and counted in `bp_client_errors_total{kind}`. Fields are cut to size and URLs lose their query strings and fragments; `page` keeps its path only. 400 for a bad report, 413 over 16 kB, 429 over 10 a minute per client. Open during a self-exclusion break. The app sends each distinct error once, at most 5 a page load |
| `GET /api/metrics` | Prometheus text, only when `METRICS_TOKEN` is set (404 otherwise) and sent as `Authorization: Bearer <token>` (401 otherwise). Per process: `bp_http_requests_total` and `bp_http_request_duration_seconds` by method, route template and status; `bp_auth_failures_total` by reason (B-40); `bp_client_errors_total` by kind (browser crash reports); `bp_slate_age_seconds` (data freshness), `bp_slates_retained`, `bp_store_up`; `bp_auto_update_enabled`, `bp_auto_update_last_failed`, `bp_auto_update_last_tick_timestamp_seconds`; process uptime, memory and event-loop delay |
| `GET /api/slate?date=YYYY-MM-DD` | Slate for a date (defaults to the most recent). 400 on a malformed date. `&tickets=count` (S-14): the same slate with `accumulators: []`, no `mixed`, and `ticketCount` (built tickets); the app loads the next days this way, and one of the next two days with nothing saved yet answers 200 with no matches, not 404; any other `tickets` value is 400. `&mixed=apart`: without `mixed`, with `mixedBatches` (how many there are); `&mixed=only`: just `slateDate`, `generatedAt` and `mixed` (any other value is 400 `invalid_mixed`). The app asks for the day apart, and for the mixed accumulators when their view opens |
| `GET /api/dates` | Retained dates with won / lost / void / pending counts; a fixture listed on several slates is counted on one date only (`duplicates` = how many were left out of that date, `duplicateIds` = which, as `sport|id`) |
| `GET /api/stats?days=` | Accuracy over the last `days` (7, 14 or 31; default 31; 400 otherwise): `overall`, `bySource`, `bySport`, `byMarket`, `daily` (match level) and `predictions.*` (individual tips); each fixture counts once even when it sat on several slates (`duplicates`), and accumulator legs count once per size |
| `GET /api/backtest?sport=&league=&market=&source=&from=&to=` | The backtesting dashboard over the retained history and the archived days before it (each settle run stores every retained day's graded predictions under `archive:ledger:{date}`, kept as last graded once the day leaves the window): every graded prediction (each fixture once, each source / market / pick once per match), filtered by exact `sport`, `league`, `market` group and `source` and by slate dates `from`–`to` (`YYYY-MM-DD`; 400 `invalid_date` / `invalid_date_range` / `invalid_filter`). Returns `overall`, `bySource`, `byMarket`, `byLeague`, `bySport` (each: `won`, `lost`, `void`, `n`, `hitRate` with 95 % Wilson `ci`, `staked`, `profit` and `yield` with a 95 % t-interval `yieldCi`, at one unit per pick with a bookmaker or quoted price; `clv`, the mean closing-line value of priced result picks, and of over/under picks on the closing totals line, against the margin-free consensus in the last odds snapshot before kick-off, `beatClose`, the share above zero, and `clvN`), `daily` (profit and running total) `facets` (the values each filter can take) and `history` (`archive`: `ok`, `none` or `unavailable`; `archivedDays`; `windowFrom`, the oldest retained date) |
| `GET /api/source-record?source=` | One source's record: the backtest report over its own graded picks (retained and archived days), plus its latest 20 graded picks with match, price, grade, score and when each was first seen; `chances` compares the percentages the source gave its picks with how often they won. 404 for an id that is not a source of picks |
| `GET /api/posted?fingerprint=` | The fingerprints (SHA-256) of BetPredict's accumulators as posted, newest first, for the last 31 days; with `fingerprint`, that one, however old (`entries` is empty when unknown; 400 when malformed). Each has its place in the chain `n`, `date`, `kind` (daily, combos, mixed with `batch`), `version`, `recordedAt`, `firstKickOff`, `hash` and the `previous` hash |
| `GET /api/posted-file?fingerprint=` | The file behind a fingerprint, byte for byte, as a download (`scripts/lib/posted-record.mjs`); 404 once it is over 31 days old |
| `GET /api/sports?date=` | Sport list + counts for a date |
| `GET /api/accumulators/history?status=&kind=` | BetPredict accumulators in the retained window, newest first, graded with per-leg results; `status` = won, lost, void or pending (400 otherwise). `kind=mixed`: the mixed tickets instead, each with its `batch` and without its legs; add `date=YYYY-MM-DD&batch=1..6` for one batch with its legs, each with its own `date`. `kind=combos`: the same-match combos, whose `size` is their number of matches |
| `GET /share?date=&size=&ticket=&batch=&view=` | The page behind an accumulator's *Share link* (`/api/share` on Vercel, by rewrite): a title and picture for a chat app's preview, then it opens that ticket in the app; `view=combos` names a same-match combo, `size` being its matches. It names no pick, price or chance, and reads nothing from the database; damaged values lead to `/accumulators` |
| `GET /api/assistant` | Whether the AI assistant is configured, and which model it uses |
| `POST /api/assistant` | `{ messages, date?, focusId?, slip? }` → a reply grounded in that slate; with tool calls the assistant may return a changed `slip` and the `actions` it took (`ASSISTANT_RATE_PER_MIN`, default 10; 64 KB body limit). With `Accept: text/event-stream` the answer is Server-Sent Events: `delta` events (`{ round, text }`) as the model writes, a `step` event (`{ tool, ok }`) for each tool the assistant runs, then `done` (the same body as the JSON reply) or `error` (`{ error }`). Invalid requests still get JSON errors before any streaming |
| `POST /api/assistant/stop` | `{ askId }` (the UUID sent with the question) ends that answer: 204. The app sends it when the assistant is closed |
| `POST /api/auth/register` | `{ email, password }` (password 10–200 characters) → 201 `{ user }` and a session cookie; 400 with `field` on invalid input, 409 `email_taken`, 409 `email_unavailable` while the address's deleted account would still be on a self-exclusion break (the answer names no break or date). A `role` in the body is ignored |
| `POST /api/auth/terms` | Signed in: `{ acceptTerms }`, the version of the terms shown → `{ user }`. Records the version and the time. 400 without a version, 409 `terms_changed` when it is not the current one, 409 `terms_not_published` until the legal pages are published. Until then sign-up needs no `acceptTerms` either; afterwards it does, with the same answers, and `user.termsDue` is `first` or `changed` while an account has to accept |
| `POST /api/auth/login` | `{ email, password, code? }` → `{ user }` and a session cookie. With two-step sign-in on, a right password without `code` is 401 `mfa_required` (no cookie); a wrong or reused code, or a spent recovery code, is 401 `invalid_code`; 401 `invalid_credentials` (the same answer, after the same scrypt work, for a wrong password and an unknown email); 429 after 10 attempts per IP and email in 15 minutes |
| `POST /api/auth/logout` | Revokes the session and clears the cookie (204) |
| `GET /api/auth/me` | `{ user }` (`id`, `email`, `role`, `mfaEnabled`, `createdAt`; never the hash or a second-factor secret) or 401 |
| `POST /api/auth/password` | Signed in: `{ currentPassword, newPassword }` → `{ user }`. Every session ends and this browser gets a new cookie. 401 `invalid_credentials` (`field: currentPassword`), 400 with `field: newPassword`, 429 after 10 attempts per account and IP in 15 minutes |
| `POST /api/auth/email` | Signed in: `{ email, password, code? }` → `{ user }` with the new address (`code`, a current or recovery code, with two-step sign-in on). Every session ends and this browser gets a new cookie. The address is not verified. 401 `invalid_credentials`, 400 with `field: email` or `code`, 409 `email_taken`, 409 `email_unavailable` for an address kept by a self-exclusion break, 429 as above. Open during a break, which it does not end |
| `POST /api/auth/spend-limit` | Signed in: the person's own monthly limit for the bet tracker. `{ amount, currency }` sets it, `{ reviewed: true }` keeps it for another 30 days, `{ remove: true }` removes it → `{ user }` with `spendLimit`. 400 with `field`. It blocks nothing |
| `POST /api/auth/self-exclusion` | Signed in: `{ period, confirm: true }` with `period` one of `24h`, `7d`, `30d`, `6m`, `1y` → `{ user }` with `excludedUntil`. Starts a break, or lengthens a running one (never shortens it). While it runs every other `/api` route except `/api/auth/*`, `/api/health`, `/api/live` and `/api/metrics` answers this account 403 `self_excluded` with `until` (administrators keep `/api/admin`). It also sets the `bp_break` cookie (HttpOnly, until the break ends), which sign-out leaves, so the same routes stay closed on this browser while signed out. 400 with `field: period` or `field: confirm`; 429 after 30 in 15 minutes, counted apart from the other account routes |
| `POST /api/auth/mfa/setup` | Signed in: `{ password }` → `{ secret, uri }` (base32 secret and `otpauth://` URI for an authenticator app; the only response that carries the secret). 503 `mfa_unavailable` without `MFA_KEY`; 409 `mfa_enabled` |
| `POST /api/auth/mfa/enable` | Signed in: `{ code }` (the first code from the app) → `{ recoveryCodes }` (8 single-use codes, shown once). 400 `invalid_code`; 409 `mfa_not_set_up` |
| `POST /api/auth/mfa/disable` | Signed in: `{ password, code }` (a current code or a recovery code) → `{ user }`. 401 for a wrong password, 400 `invalid_code`, 409 `mfa_not_enabled` |
| `POST /api/auth/mfa/recovery` | Signed in, two-step on: `{ password, code }` (a current code or a recovery code, which is spent) → `{ recoveryCodes, user }`: 8 new recovery codes, shown once, and every old one stops working (B-41). `user.mfaRecoveryLeft` (also on `/me` and `/session`) counts the codes left. 401 for a wrong password, 400 `invalid_code`, 409 `mfa_not_enabled` |
| `POST /api/auth/export` | Signed in: `{ password }` → a JSON file of what is stored about the account: account, sessions (times only), saved accumulators with their audit trail, conversations, admin actions about it, and `leftOut`, the list of what is not in it (secrets, short-lived counters, logs and backups). Open during a break; same throttle as the other account changes |
| `DELETE /api/auth/me` | Signed in: `{ password }` → 204, cookie cleared. The account, its sessions, saved accumulators and conversations are removed in one transaction, and the email can register again. 409 `last_admin` for the only active administrator |
| `GET /api/auth/session` | `{ user }`, or `{ user: null }` when signed out (200 either way): the app's session check, so a visitor's console shows no failed request. Adds `breakUntil` when this browser carries a self-exclusion break (`bp_break`) that the signed-in account, if any, does not |
| `/api/admin/*` | Administrators only (401 signed out, 403 for members, 403 `admin_mfa_required` for an admin without two-step sign-in when `ADMIN_REQUIRE_MFA=1`; changes need the CSRF header). `GET /sources`, `PUT /sources/:id {enabled}` (next fetch run); `GET /jobs?failures=1`, `GET /jobs/:id`; `GET` / `POST /refresh` (runs the fetch as a child process: one at a time, 409 while running, 3 per 10 minutes per admin); `GET /quality` (slate age, unpriced matches, matches without probabilities or predictions, unlisted matches, earlier days' matches without a result, sources with problems); `GET /users`, `PATCH /users/:id {role?, disabled?}` (disabling signs the user out everywhere and blocks sign-in; an admin cannot change their own account); `GET` / `PUT /settings` (`assistant.enabled`, `assistant.model`, `assistant.ratePerMin`, `assistant.maxToolRounds`; validated as a batch, used from the assistant's next request); `GET /usage` (tool-usage counters); `GET /audit?limit=` (the admin audit trail, newest first, 1–200, default 50: who changed which user, source or setting, or started a refresh, with the values before and after; the newest 1000 entries are kept) |
| `GET /api/accumulators?category=` | Signed in: your saved accumulators, newest first, each with a server-computed `summary` (combined odds, returns, chance, band), leg `grades`, `status`, `returns` / `profit` when placed with a stake, and `categories`: `low-leg` (≤ 3 legs), `medium` (4–6), `high-variance` (≥ 7), `daily` (one date), `weekend` (every leg on a Saturday or Sunday), `custom` or `betpredict` |
| `POST /api/accumulators` | Save `{ name, legs, stake, currency, placedAt?, source? }` → 201. Legs are sanitised; client totals (combined odds, returns, results) are ignored. At most 200 per user (409 `limit`) |
| `GET` / `PUT` / `DELETE /api/accumulators/:id` | Read, edit (name, legs, stake, `totalOdds`: one price for the whole bet, currency, placedAt, cashOut) or delete one. Another user's id is a 404, never a 403. Each record has `rev` (+1 per edit) and an `audit` trail of stake, total odds, cash-out, currency and placement changes. `PUT` with `ifRev` applies only if the record is still at that revision; otherwise 409 `conflict` with `current`, and nothing is written. The app always sends it |
| `POST /api/accumulators/:id/duplicate` | A copy with a new id, not placed, no results |
| `GET /api/push/key` | Signed in: `{ key }`, the public key a browser subscribes to notices with. 503 `push_off` with `PUSH_NOTICES=0` |
| `PUT` / `DELETE /api/push/device` | Signed in: turn notices to this device on or change them (`{ subscription, matches, tickets, ticketsSeen, matchesSeen, follow, timeZone }`), or off (`{ endpoint }`) → 204. Only the addresses of the browsers' own push services are taken; at most 10 devices an account, each until its sign-in ends |
| `GET` / `POST` / `DELETE /api/calls` | Signed in: your own calls with their results, add or change one (`{ call }`; 409 `started` once the match has started), or delete all. Each answers `{ calls }`, the whole list: at most 500, the newest |
| `POST /api/calls/import` | Signed in: add the calls a browser kept (`{ calls }`); a game already called stays as it is |
| `DELETE /api/calls/:date/:sport/:matchId` | Signed in: delete one |
| `GET /api/conversations` | Signed in: your assistant conversations, most recently active first (`id`, `title`, `messageCount`, `updatedAt`; no message bodies) |
| `GET` / `PATCH` / `DELETE /api/conversations/:id` | Read one (messages and the slip it ended with), rename it (`{ title }`) or delete it. Another user's id is a 404 |
| `POST /api/accumulators/import` | `{ items }` (≤ 50) from this browser: each item's id is imported once, so a repeated import adds nothing |

Every `/api` error is an RFC 7807 problem document (`application/problem+json`, see
`docs/API.md#errors`): the code is in `type` and the message in `detail` (the legacy `error` and
`message` members were dropped in iteration 77). Unknown routes are 404 `not_found`, failures
500 `internal_error`; they are logged as JSON lines. Built files: `/assets/*` (content-hashed) are cached for a year as immutable, `index.html` is revalidated (`no-cache`) so a deploy shows at once, and a missing asset is a 404, never the page. Middleware: helmet, gzip, CORS (GET only; `CORS_ORIGIN` to restrict),
rate limiting (`RATE_LIMIT_PER_MIN`, default 120), request timeouts, graceful shutdown that
closes Redis. The Redis client shares one connection, fails fast while disconnected and backs
off reconnects.

In dev, Vite proxies `/api` → `:3001`, so the same relative paths work in dev and prod.

### Age gate and responsible gambling

- On a first visit an **18+ gate** blocks the app until the visitor confirms they are 18 or older
  (remembered in this browser, `bp.age18`); "I am under 18" keeps it blocked and points to help.
- **Responsible gambling** (`/responsible-gambling`, in the sidebar and linked from the footer of
  every page, the sidebar and the gate) explains what BetPredict is and is not, how to stay in
  control, warning signs, and free support: Gambling Therapy and Gamblers Anonymous (anywhere),
  plus South Africa, the UK, the US and Australia. It is reachable without confirming age;
  navigating on from it shows the gate again.
- An 18+ notice with a link to that page appears on the dashboard, Predictions, Accumulators, the
  builder and the assistant.
- **Take a break** (self-exclusion, `shared/self-exclusion.mjs`): in account settings a signed-in
  user closes predictions, statistics, accumulators and the assistant to their account for 24 hours,
  7 or 30 days, 6 months or a year, after confirming it cannot be ended early. The server enforces it
  (403 `self_excluded`); every page but the responsible-gambling page shows a break screen with
  the end date and support links. A new choice can only lengthen a running break; it ends by itself.
  Saved accumulators and conversations are kept. The break also holds on each browser the account
  uses during it (signing in there, or starting the break), signed out too (owner decision,
  2026-12-20): an HttpOnly `bp_break` cookie that sign-out leaves and that expires with the break.
  While it holds, that browser shows the break screen to anyone, signed in or not. Deleting the
  account during a break does not free its email: a hash of the address is kept until the break
  ends, and sign-up with it is refused until then. Another browser or cleared cookies show the
  public site; the screen points to bookmaker and national
  self-exclusion schemes for a break from betting itself.

### Accounts and security

Browsing, the builder and the assistant work without an account. Accounts (`server/auth.mjs`):

- **Passwords** are hashed with Node's `crypto.scrypt` (N 2^15, r 8, p 1, 16-byte salt, 64-byte
  key) and compared in constant time.
- **Sessions** are random 32-byte tokens in an `HttpOnly; SameSite=Lax` cookie (`Secure` when
  `NODE_ENV=production` or `SECURE_COOKIES=1`), valid 30 days. Redis stores only the token's
  SHA-256, so a database copy holds no usable session.
- **CSRF:** every state-changing `/api` request must send `X-Requested-With: BetPredict`; a
  cross-site form cannot, and CORS allows only GET/HEAD/OPTIONS. Missing header → 403 `csrf`.
- **Roles:** `user` and `admin`. Sign-up always creates a `user`. Create or promote an
  administrator with `npm run create-admin -- <email>` (password from `ADMIN_PASSWORD`, or a
  random one printed once; an existing account keeps its password).
- Logs never contain passwords, cookies, tokens or hashes (tested by capturing the logger);
  API responses and the built bundle never contain the configured API keys (tested).
- The top bar shows **Sign in** (a dialog to sign in or create an account) or the account menu
  with **Account settings** and **Sign out**. It is hidden when the account service cannot be reached.
- **Account settings:** change the password (needs the current one; other devices are signed out)
  or delete the account and everything saved to it (needs the password and a confirmation).
- **Two-step sign-in** (optional, any account; recommended for administrators; needs `MFA_KEY`):
  in Account settings, give the password, add the key shown to an authenticator app (or open the
  link on a phone), and enter its first code. Eight recovery codes are shown once; each signs in
  once without the phone. Sign-in then asks for a code after the password. Turning it off needs
  the password and a code. The admin users table shows who has it on.
- **Required for administrators** when `ADMIN_REQUIRE_MFA=1` (off for now; to be switched on
  once the app is fully developed). An admin without it then gets 403 `admin_mfa_required` from
  `/api/admin/*`, and the Admin page asks them to turn it on in Account settings; the account
  (`/api/auth/me`, `/api/auth/session`) carries `adminMfaRequired: true` until they do.
  There is no email-based password reset yet: the app sends no email (BACKLOG B-12).

### Admin console (`/admin`)

Listed in the sidebar for administrators only; anyone else who opens `/admin` sees
"Administrators only", and the API refuses them anyway (401 / 403). The page does not need the
slate, so it still works when today's data failed to load. One panel per area, each loading on
its own (one failing endpoint never blanks the page):

- **Refresh:** runs the daily fetch now (one at a time, 3 per 10 minutes); the panel checks every
  5 seconds while it runs, then reloads the run list and data quality.
- **Data quality:** slate age, matches without a price, probabilities or prediction, matches only
  from expert sources, past matches without a result, and sources reporting problems.
- **Sources:** an on/off switch per source (applies from the next run), and its last run.
- **Fetch runs:** the recorded runs, with a "Failures only" filter; open a fetch run for its
  per-source report (items, retries, time, error), or a `settle` run for what it graded, its
  final scores by source and its results validation (scores refused, disagreements between
  sources, the first five reasons).
- **Users:** change a role, disable or re-enable an account. Your own row has no controls.
- **Assistant settings:** on/off, model, questions per minute and action rounds per answer
  (blank = the server's default); invalid values are refused with the reason.
- **Assistant tool usage:** calls and failures per action.

## Deploying to production

One Node process serves both the API and the built site; Redis holds the data.

```bash
npm ci
npm run build                  # dist/ (served by the API server)
cp .env.example .env           # set OPENROUTER_API_KEY etc.; see the table below
npm run redis                  # or point REDIS_URL at a managed Redis
npm run migrate                # bring the Redis key schema up to date (safe to repeat)
npm run create-admin -- you@example.com   # the first administrator (see below)
npm run update                 # first slate, then schedule it: bash scripts/setup-cron.sh
NODE_ENV=production npm start  # http://<host>:3001 — run under systemd, pm2 or a container
```

**The first administrator.** Sign-up only ever creates ordinary users, so the admin console
(`/admin`) needs `npm run create-admin -- <email>` on the server. For a new email it creates the
account with `ADMIN_PASSWORD` if set, otherwise a random password printed once (store it and
change it). For an existing account it only promotes it; its password is unchanged. Run it again
for each administrator; a second run on an admin changes nothing. Further admins can also be
promoted from the console's **Users** panel.

| Setting | Default | Notes |
|---|---|---|
| `PORT` | 3001 | |
| `REDIS_URL` | `redis://127.0.0.1:6379` | |
| `DEMO_REDIS_URL` | `redis://127.0.0.1:6379/9` | The sample app's own database (`npm run demo`); only a numbered one on this machine is accepted |
| `TRUST_PROXY` | off | Set to `1` behind one reverse proxy or load balancer (2 for two, or `loopback` / a list of CIDRs). Leave it off when clients connect directly: trusting `X-Forwarded-For` then lets anyone choose their own IP and bypass the rate limits. Left off behind a proxy, every client looks like the proxy and they share one rate limit |
| `RATE_LIMIT_PER_MIN` | 120 | All `/api` routes, per client IP |
| `BOT_GUARD` | block | Bot protection on the public prediction reads (`/api/slate`, `/api/dates`, `/api/sports`, `/api/stats`, `/api/backtest`, `/api/source-record`, `/api/accumulators/history`): `block` refuses HTTP automation libraries and requests without a User-Agent (403 `automated_client`) and bursts (429); `log` only logs `bot_refused` and counts `bp_bot_refusals_total`; `off` turns it off |
| `BOT_BURST_LIMIT` | 40 | Public prediction reads per client IP per 10 s (5–10000) |
| `LOG_LEVEL` | info | Lowest level written: `debug`, `info`, `warn` or `error` (structured logger, `shared/logger.mjs`) |
| `LOG_FORMAT` | json (pretty on a terminal) | `json` (one object per line, secrets redacted) or `pretty` (readable). Unset, a process whose output is a terminal (a script run by hand) prints `pretty` and everything else JSON; the Docker image sets `json` |
| `ASSISTANT_RATE_PER_MIN` | 10 | `POST /api/assistant`, per client IP; protects the OpenRouter quota |
| `ACCA_AI_MAX` | 11 | How many of the day's accumulator tickets get an AI summary (ticket 1 of each size first); 0 turns them off |
| `ACCA_MIXED_AI_MAX` | 4 | How many tickets of each mixed batch get an AI summary (ticket 1 of the smallest sizes first); 0 turns them off |
| `MFA_KEY` | — | 32 bytes (`openssl rand -base64 32`) that encrypt two-step sign-in secrets. Unset, nobody can turn two-step sign-in on. Keep it with your other secrets and do not change it: accounts that use two-step sign-in would need their recovery codes |
| `PUSH_NOTICES` | 1 | Notices to a phone or computer while the site is closed (iteration 151). Each person has to turn them on; `0` stops all of them. Other values are a start-up error. The key pair they are signed with is made on first use and kept in Redis |
| `ADMIN_REQUIRE_MFA` | 0 | `1`: administrators must have two-step sign-in on to use the admin pages and `/api/admin/*` (403 `admin_mfa_required` until they turn it on). Needs `MFA_KEY` (start-up error otherwise). Off for now |
| `METRICS_TOKEN` | — | Enables `GET /api/metrics` (Prometheus text) for scrapers sending `Authorization: Bearer <token>`; at least 24 characters. Unset, the route does not exist |
| `CRON_SECRET` | — | Enables the scheduled endpoints `POST /api/cron/fetch`, `/settle` and `/accounts` for a scheduler sending `Authorization: Bearer <secret>`; at least 16 characters, no spaces. Unset, they answer 503 |
| `CORS_ORIGIN` | `*` in development, none in production | Comma-separated origins (e.g. `https://partner.example`) allowed to read the API from other sites (GET only). The site itself is same-origin and needs none. An explicit `*` in production is logged as a warning |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `APP_URL` | — | The assistant is off without a key; the key never reaches the browser |
| `THE_ODDS_API_KEY`, `FOOTBALL_DATA_API_KEY`, `THESPORTSDB_KEY` | — | Pipeline providers (optional); `FOOTBALL_DATA_API_KEY` also gives football final scores for settlement |
| `REFRESH_LOCK_WAIT_MIN` | `20` | `scripts/daily-update.sh` runs fetch and settle under the shared refresh lock (`scripts/with-refresh-lock.mjs`); minutes it waits while another refresh holds the lock, then skips with exit code 75 |
| `SOURCE_TERMS` | `enforce` | `enforce`: sources whose terms forbid how BetPredict uses them (bettingexpert fixtures and tipsters, SoccerVital, SportsMole) are not fetched, by the slate build or by settlement. `personal`: they run, the owner's choice for a private site (go-live review, 2026-12-22) |
| `SOURCES_PERMITTED` | empty | Restricted source ids the owner has written permission for, comma-separated (e.g. `bettingexpert,bet`); they run under `enforce` |
| `STATAREA_RESULTS` | off | `1` lets settlement take league scores from Statarea date pages once the day is over (I-24). Off by default: the page states no match status |
| `AUTO_UPDATE_MINUTES` | `60` | API's automatic fetch/settle interval; `0` = off |
| `SLATE_TZ` | `Africa/Johannesburg` | Time zone of the slate date |
| `ODDS_API_FOOTBALL_LEAGUES` | the top five European leagues | Football leagues The Odds API prices (comma-separated sport keys, or `none`); each costs 2 credits per fetch |
| `NODE_ENV` | — | `production` marks session cookies `Secure` (HTTPS only) |
| `BLOB_READ_WRITE_TOKEN` | — | Vercel only: token of the private Blob store `betpredict-backups`, set by connecting the store. `POST /api/cron/backup` writes the daily Redis backup there; `npm run redis:backup-fetch` downloads the newest |
| `VERCEL` | — | Set to `1` by Vercel itself, never by hand. There, an unset `REDIS_URL` is a configuration error (every API call answers 503 `config_invalid`), because the `127.0.0.1` default can never work |
| `SECURE_COOKIES` | off | `1` marks session cookies `Secure` without `NODE_ENV=production` |
| `ADMIN_PASSWORD` | random, printed once | Password `npm run create-admin` gives a new administrator |
| `HTTP_BACKOFF_MS` | 800 | Wait before the first retry of a failed provider request; doubles each retry |

**Startup checks** (`server/config.mjs`). The API checks every setting above before it listens. A
malformed value (`PORT=30O1`, `RATE_LIMIT_PER_MIN=0`, an unknown `SLATE_TZ`, a `CORS_ORIGIN` with a
path) is logged as `config_invalid` naming the setting, and the process exits with code 1 rather
than running on a default nobody chose. Risky but valid choices are logged as `config_warning`.

Behind a reverse proxy (nginx, Caddy, a load balancer): terminate TLS there, set
`TRUST_PROXY=1`, and make sure the proxy does not buffer `text/event-stream` responses (the
server already sends `X-Accel-Buffering: no` for nginx), or the assistant's answer arrives all
at once. `GET /api/health` is the readiness check: 200 when Redis answers, 503 otherwise. `GET /api/live` is the liveness check: 200 whenever the process answers, whatever Redis is doing, so an orchestrator restarts the API only when the API itself is stuck (`HEAD` on a
page answers 200 for simple uptime checks). Logs are JSON lines on stdout/stderr, one `request` line per API call (method, path without its query string, route template, status, ms, request id, user id when signed in; health checks and scrapes are not logged); `SIGTERM` drains connections and
closes Redis. After a deploy, browsers fetch the new `index.html` straight away and old
bundles stay cached until they are no longer referenced.

**Before going live:** [docs/GO_LIVE.md](docs/GO_LIVE.md), the ordered checklist.

**Backups, restore and rollback:** [docs/BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md); monitoring and incidents: [docs/OPERATIONS.md](docs/OPERATIONS.md); containers: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). `npm run
redis:backup` copies a snapshot off the Docker volume, and `npm run redis:restore` restores one into a new
container. Both were rehearsed on 2026-12-09. Take a backup before every deploy. For a managed Redis
(the Vercel deployment's database, Redis Cloud since 2026-12-17, which has no snapshot file), `npm run redis:dump` makes a
logical copy and `npm run redis:dump-restore` restores it (`scripts/redis-dump.mjs`, [docs/VERCEL_DATABASE.md](docs/VERCEL_DATABASE.md)).
After any restore, `npm run redis:keep-breaks` sets the self-exclusion breaks started since the backup again.

## Development

```bash
npm run dev        # http://localhost:5173
npm test           # Vitest: node project (pipeline, API, shared) + jsdom project (React)
npm run coverage   # coverage report; fails below 85% statements/branches/functions/lines
npm run lint       # ESLint (flat config, React hooks rules)
npm run build      # production build to dist/
npm run verify     # lint, types, coverage, build, budget, third-party (what CI runs)
npm run e2e        # Playwright end-to-end journeys and the per-page LCP/CLS ceilings (not part of verify)
npm run smoke:prod # read-only smoke test of production (SMOKE_URL to point it elsewhere)
npm run budget     # main JS and CSS against config/budgets.json (verify runs it after the build)
npm run third-party # fails if the built site loads anything from another site or has analytics
```

External providers are mocked in tests with URL-routed fetch stubs; Redis is mocked in unit
tests. `server/index.mjs` and `src/main.jsx` (process bootstraps) are excluded from coverage.

`tests/server/golden-conversation.test.mjs` is the assistant's end-to-end check (TEST.md §4): it
drives `POST /api/assistant` through the real tool loop with a scripted model that only reads tool
results (build 5 legs, remove one, recover from a bad id, add Over 1.5, set a stake, explain,
save, and an impossible odds window), signed in and signed out, and asserts server state, never
the model's wording.

### End-to-end tests (Playwright)

`npm run e2e` builds the site and starts `e2e/server.mjs`: the real Express app serving the
production build, with an in-memory database (one seeded administrator and one finished fetch
run), a slate dated today, and a scripted model that streams like OpenRouter. No Redis, network
or API key is used. The specs (`e2e/*.spec.mjs`, TEST.md §5) cover the 18+ gate and dashboard,
filtering predictions and adding a selection, building a three-leg slip with hand-computed odds
and return, registering and importing a browser slip, an assistant-built accumulator opened in
the builder, the admin page (source switch, fetch runs, a normal user refused), and phone widths
(375 px journeys; every page at 320 px without sideways scrolling, 44 px top-bar targets).
Chromium must be installed once: `npx playwright install chromium`. Failures keep a trace and
screenshot in `e2e/.results/` (ignored by git). A different port: `E2E_PORT=4400 npm run e2e`.

### Agent skills (Claude Code)

The project's own skills (`betpredict-*`, `release-audit`, `maintain-skills`) are listed in
`.claude/skills/README.md`; `tests/scripts/skills.test.mjs` fails when one names a file or command that is gone.

The repo ships seven agent skills: agent-browser, ai-research-reproduction, brainstorming,
claude-handoff, find-skills, frontend-design and research. They exist in two copies:

- `.agents/skills/` holds the unmodified upstream copies, installed with `npx skills` and pinned in
  `skills-lock.json` (source repo and hash).
- `.claude/skills/` holds the copies Claude Code loads. These have project additions: checks
  before installing tools, what to do when nobody can answer during an autonomous loop, a summary
  shape for handoffs, where earlier research lives (`docs/research/`, `research_notes/`), and
  how to extend the existing design system.

**Do not run `npx skills update` on the project.** It replaces `.claude/skills/*` with symlinks to
`.agents/skills/` and drops every project addition. To take an upstream change, update
`.agents/skills/` and the lock file, then merge the diff into `.claude/skills/` by hand. The
copies were checked against upstream on 2026-12-07 and were current.

## Stack

- React 18 + Vite 6, hand-written CSS (`src/styles.css`), Lucide icons, self-hosted Barlow fonts
- Node 20.12+ (built-in `fetch`, `process.loadEnvFile`) — no scraping libraries
- Express 5 API, Redis 7 (Docker) via the `redis` client
- Vitest 4 + Testing Library + supertest; ESLint 9
