# BetPredict — Multi-Sport Prediction Intelligence

BetPredict is a trustworthy, global-first sports-prediction product. It aggregates daily
predictions across **9 sports**, compares expert verdicts against bookmaker markets and a
transparent model, **settles predictions against real final scores**, and reports provider
accuracy over a rolling **31-day history** kept in **Redis**.

> ⚠️ **Gambling involves financial risk.** "BetPredict Model" picks are a transparent
> algorithm — opinions, not guarantees. Past accuracy does not predict future results.
> 18+. Bet responsibly — [BeGambleAware.org](https://www.begambleaware.org).

## Quick start (run locally)

Requires Node 20.12+ and Docker.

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

Optional `.env` (copy `.env.example`): `THE_ODDS_API_KEY` enables bookmaker odds and
basketball/cricket scores; `THESPORTSDB_KEY` upgrades football scores; `REDIS_URL`, `PORT`,
`CORS_ORIGIN`, `RATE_LIMIT_PER_MIN` tune the API.

## Sections

| Section | What it shows |
|---|---|
| **Overview** | Slate KPIs (matches, predictions, external predictions, upcoming / awaiting / settled / pending), 31-day hit rate with sample size, accuracy by source and sport, provider sync status, expert-covered matches, recently settled results |
| **Predictions** | Dense match ledger: kick-off & status, teams, home/draw/away probability strip (labelled *market-implied* or *model estimate*), top pick, expert agreement, sources. Each row expands into the full per-provider breakdown. Filters: sport, team search, status, source, prediction type, market, top-pick outcome, agreement, odds availability — all in the URL, so views can be bookmarked or shared |
| **Sports** | Per-sport coverage and settled record |
| **Expert insights** | Matches with an external match-result verdict; expert vote vs bookmaker market vs model, disagreements first |
| **Accumulators** | BetPredict's own 6–30 selection accumulators built from the slate's expert and model predictions, with an AI summary, per-leg grades and a 31-day track record per size |
| **Accumulator builder** | The user's own accumulator: add selections (from the picker, any match's prediction breakdown, a BetPredict accumulator or the assistant), change a leg's market, enter your bookmaker's price and a stake, see combined odds, returns and estimated chance, save / reopen / duplicate / delete, graded when matches settle |
| **Results & history** | Daily won/lost chart across the retained window, per-day settled table with scores and settlement times |
| **Performance** | Hit rate by provider / sport / market at **match level** (one headline pick per match) or **individual-prediction level**, plus a 7-day rolling trend. Every rate shows its sample size; small samples are flagged |
| **Data sources** | Each provider's role, access method, supported sports, the latest run's integration status / errors, items on the slate, and whether data came live from Redis or from the static snapshot |
| **System health** | API, Redis, data freshness, statistics and retention checks |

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
| **Accumulators** | Browse BetPredict's own multi-leg ideas, built from the day's predictions. | Leg count, estimated chance, fair odds, risk label, event start times, which sources back each leg and a full selection breakdown. |
| **Insights** | Understand agreement and disagreement. | Expert, market and model evidence shown side by side; source links and uncertainty. |
| **Track record** | Decide whether a source deserves attention. | Settled results, sample size, hit rate, voids and historical context—not a single headline percentage. |
| **More** | Keep advanced and operational views available without clutter. | Results history, data sources, performance detail and system health. |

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
risk label (for example, “High variance · every leg must win”), the number of selections, the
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

## BetPredict accumulators

BetPredict builds its **own** accumulators from the day's slate. It does not use bookmaker
booking codes or partner feeds. The daily fetch (`scripts/fetch-predictions.mjs`) builds one
accumulator per size, **6, 8, 10, 13, 16, 20, 25 and 30 selections**, and stores them on the slate
as `accumulators`. The *Accumulators* page (`/accumulators?size=N`) shows them.

**Leg selection is deterministic** (`shared/accumulators.mjs`). The AI never picks legs.

- Every leg is a real tip on the slate, together with the providers that back it.
- At most one leg per match, because legs from the same match are correlated. Settled matches
  are excluded.
- Only picks a final score can grade: no correct scores, team goals or totals without a line.
- Each leg is estimated at **50% or better**. Result markets use the match's probability strip
  (market-implied when priced, otherwise the model). Other markets use the BetPredict Model's own
  `prob`, or its complement for the opposite side of a two-way market.
- Legs are ranked **expert + model agree > expert only > model only**, then by probability.
- No market group (Result, Both teams to score, Totals…) may take more than half the legs, so
  every accumulator mixes markets.
- If the slate cannot fill a size, that accumulator is stored as `insufficient` with the number
  of qualifying matches, and its button on the page is disabled.

Each built accumulator records its combined probability (the leg probabilities multiplied, which
assumes the legs are independent), the fair odds implied by that probability (these are not
bookmaker prices), its market mix, and how many legs are expert-backed or backed by expert and
model together.

**AI summary** (`scripts/lib/acca-ai.mjs`): when `OPENROUTER_API_KEY` is set, OpenRouter writes a
2–3 sentence neutral summary of each built accumulator. The summary covers agreement, market mix
and the weakest legs. The summaries are requested one at a time to stay within free-tier rate
limits. The prompt forbids "certain/safe/banker" language and staking advice. If a request fails,
that accumulator simply has no summary. `accumulatorsMeta.ai` reports `ok`, `partial`, `error`
or `skipped`.

**Grading** reuses the settlement ledger. Each leg takes the grade that `scripts/settle.mjs`
already gave that tip. An accumulator is lost if any leg lost, and won when no leg is pending,
none lost and at least one won. `GET /api/stats` includes `accumulators`, the 31-day record for
each size at both accumulator and leg level, which the page shows as its track record.

The page offers **Copy selections**, which puts a plain-text list of the legs on the clipboard,
and always shows the 18+ and responsible-gambling notice. It never offers a stake, a booking
code or an outbound bet action.

## Accumulator builder and the assistant's tools

The **Accumulator builder** (`/builder`, with a selection counter in the top bar) is the user's own
accumulator, or "slip". There are no accounts: the slip and saved accumulators are kept in the
browser's `localStorage`. The only time the slip leaves the device is when the user asks the
assistant a question, and it is sent along so the assistant can change it.

**Selections** (`shared/slip.mjs`):

- Each prediction on an open match is offered once per market and pick, whichever providers back
  it and however they capitalise it, together with Double Chance (1X, X2, 12). Double Chance is
  derived from the match's probability strip and labelled *estimate*. Correct scores and totals
  without a line are not offered.
- Every price says where it came from: a bookmaker average, a price quoted by the source, the
  model's fair price, or an estimate (1 ÷ estimated chance). Today almost every slate price is a
  model price, because no bookmaker feed is configured. Users can therefore enter **their
  bookmaker's price** for each leg, and that price is used instead.
- Combined odds = the product of the leg prices. Potential return = stake × combined odds,
  rounded to 2 decimal places. Estimated chance = the product of the leg probabilities. The page
  warns about same-match legs (they are linked, so the product overstates the price), legs with
  no price, and model or estimated prices.
- Legs are graded from the settlement ledger's final score: result, totals, BTTS and Double Chance.
  Saved accumulators fetch older slates when needed to grade their legs.

**The assistant can build and edit the slip from chat.** It does this through OpenRouter tool
calling (function calling), which `nvidia/nemotron-3.5-super-vl:free` supports. The model chooses
a tool and its arguments; the server runs the tool against the real slate, so every selection, price
and return comes from the data, never from the model.

| Tool | What it does |
|---|---|
| `find_selections` | Search open selections by sport, market (result / double chance / BTTS / totals), team, minimum chance and agreement (expert-backed, or expert and model agree). |
| `get_match_options` | Every selection for one team's match. |
| `build_accumulator` | Replace the slip by fixed rules: one leg per match, a risk level (conservative ≥65%, balanced ≥55%, bold ≥45% estimated chance), mixed markets unless a market is requested, and an optional combined-odds window. If the slate cannot meet the request, it says why and how many matches qualify. |
| `add_selection` / `remove_selection` / `replace_selection` | Edit legs by id or position; `remove_selection` can drop the weakest leg. |
| `set_stake` | The stake (and currency) the user gave. The assistant never suggests one. |
| `get_accumulator` / `clear_accumulator` | Read or empty the slip. |

Each answer allows up to 5 rounds of tool calls before a text answer is forced. A changed slip
comes back to the browser, which applies it with **Undo** and shows an accumulator card in the
chat with **Open builder**. Example requests: "Build a conservative 5-leg football accumulator",
"Make one with odds between 5 and 10", "Remove the weakest selection", "Add Under 2.5 for
Leeds", "Set a R500 stake", "Why these legs?".

Not built (no data or infrastructure for them): user accounts and server-side saved slips, an
admin console, new scraped sources, team form, injury or head-to-head data, Asian handicaps, and
streaming replies.

## How the pipeline works

```
scripts/fetch-predictions.mjs  ──▶  Redis (slate:DATE, 31-day TTL)  ──▶  scripts/settle.mjs
   │  bettingexpert fixtures (9 sports)                                    │  grades pending matches
   │  SportsMole / Sportskeeda verdicts                                    │  (headline + every tip)
   │  The Odds API bookmaker odds                                          │  against final scores
   │  transparent model pick per match                                     │
   │  integration report per provider (ingest.providers)                   ▼
   └───────────────────────────────────────────────▶  public/data/{predictions,dates,stats}.json
                                                       public/data/history/<date>.json
   React app ◀── live API (Redis) ◀── or static JSON snapshots when the API is unreachable
```

Redis is the **source of truth** (durable store + settlement ledger). The daily job
materialises static JSON snapshots as a fallback, so the frontend works without a live server.

Code layout:

- `shared/predictions.mjs` — the single implementation of headline selection, outcome mapping,
  grading, provenance normalisation and consensus, used by the pipeline, API and UI alike.
- `shared/accumulators.mjs` — accumulator leg selection and grading (pipeline, stats and UI).
- `scripts/lib/` — HTTP (timeouts/retries/pool), providers (parsers + scrapers), slate assembly,
  Odds API client, results collection, settlement, stats, Redis store, OpenRouter client and
  accumulator AI summaries.
- `server/app.mjs` — the Express API (`server/index.mjs` is the process entry).
- `server/assistant.mjs` — the grounded OpenRouter assistant behind `/api/assistant`, with a tool loop.
- `server/slip-tools.mjs` — the assistant's tools (search selections, build / edit the accumulator, stake).
- `shared/slip.mjs` — the accumulator builder's selections, odds, returns, grading and rule-based auto-build.
- `src/` — React app: `lib/` (pure derivations), `hooks/` (data + routing), `components/`, `pages/`.

### Sources and provenance (honest accounting)

- **bettingexpert** — fixtures, kick-off times and deep links, scraped live. Its community tip
  verdicts render client-side, so each match links to them instead.
- **SportsMole** — `We say: Home X-Y Away` scoreline verdicts → Match Result, Correct Score,
  Total Goals and BTTS.
- **Sportskeeda** — football scorelines + stated `Tip N` lines; basketball/cricket quoted
  moneylines (→ market-implied probabilities), stated tips or a stated favourite.
- **The Odds API** — bookmaker consensus prices for basketball & cricket (and final scores for
  settlement). Needs `THE_ODDS_API_KEY`; reported as *Not configured* when unset.
- **FootballWhispers / DailySports / JohnnyBet** — a static, hand-curated set for 2026-06-09
  only; it is never attached to later meetings of the same teams.
- **BetPredict Model** — a deterministic heuristic (seeded per matchup + date). An opinion.

Provenance rules (slate schema v2):

- Only numbers a source actually published are shown. Each price carries `oddsKind`:
  `bookmaker` (averaged across bookmakers), `quoted` (stated in the source article) or
  `model-fair` (the model's own price, shown as "fair"). Scraped verdicts without a quoted
  price show no odds. Confidence is shown only for the model, where it is calculated.
- `probsSource` says whether the probability strip is **market-implied** (margin removed) or a
  **model estimate**. Bookmaker probabilities are never presented as expert opinion.
- **Expert consensus** counts one vote per provider on the match-result market; tips that cannot
  be mapped to an outcome are ignored, never guessed. The market and the model are shown beside
  the vote, not inside it.
- Slates written before v2 are normalised on read: placeholder odds/confidence are dropped and
  reversed correct-score orientation is repaired.

## Results tracking & history (Redis)

Each daily slate is stored as `slate:<date>` with a **31-day TTL** (the retention window).
`scripts/settle.mjs` grades each pending match's **headline tip** (`result.status`) and **every
individual tip** (`result.tipResults`, aligned with `tips`) against the final score, then writes
the result back to the same Redis slate. Settled headlines are never re-graded; older results
missing per-tip grades are backfilled from their stored score.

- Accuracy = won ÷ (won + lost). Void grades (markets a scoreline can't settle, pushes on whole
  lines) and pending matches are excluded and reported separately.
- Match-level and prediction-level accuracy are reported separately; identical repeated tips
  count once.
- **Scores**: The Odds API `/scores` (basketball, cricket) and TheSportsDB (football, free test
  key `123` by default — the old public key `3` was disabled upstream; set `THESPORTSDB_KEY` for
  a premium key).
- **Manual backfill**: `public/data/results-override.json` like `{ "Home Team|Away Team": "2-1" }`.

## Setup & daily automation

```bash
npm install
npm run redis                  # start the Redis container (Docker, persistent volume)
cp .env.example .env           # THE_ODDS_API_KEY, THESPORTSDB_KEY, REDIS_URL (all optional)

npm run update                 # one full cycle: fetch → settle → materialise
npm run fetch                  # today's slate (→ Redis + predictions.json)
npm run settle                 # settle finished matches + rebuild history/stats
```

Schedule it daily (default 06:00):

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
| `GET /api/health` | Liveness + Redis connectivity (503 if Redis is down or slow; 2 s timeout) |
| `GET /api/slate?date=YYYY-MM-DD` | Slate for a date (defaults to the most recent). 400 on a malformed date |
| `GET /api/dates` | Retained dates with won / lost / void / pending counts |
| `GET /api/stats` | Accuracy: `overall`, `bySource`, `bySport`, `byMarket`, `daily` (match level) and `predictions.*` (individual tips) |
| `GET /api/sports?date=` | Sport list + counts for a date |
| `GET /api/assistant` | Whether the AI assistant is configured, and which model it uses |
| `POST /api/assistant` | `{ messages, date?, focusId?, slip? }` → a reply grounded in that slate; with tool calls the assistant may return a changed `slip` and the `actions` it took (`ASSISTANT_RATE_PER_MIN`, default 10; 64 KB body limit) |

Unknown `/api/*` routes return JSON 404; failures return `500 {"error":"internal_error"}` and
are logged as JSON lines. Middleware: helmet, gzip, CORS (GET only; `CORS_ORIGIN` to restrict),
rate limiting (`RATE_LIMIT_PER_MIN`, default 120), request timeouts, graceful shutdown that
closes Redis. The Redis client shares one connection, fails fast while disconnected and backs
off reconnects.

In dev, Vite proxies `/api` → `:3001`, so the same relative paths work in dev and prod.

## Development

```bash
npm run dev        # http://localhost:5173
npm test           # Vitest: node project (pipeline, API, shared) + jsdom project (React)
npm run coverage   # coverage report; fails below 85% statements/branches/functions/lines
npm run lint       # ESLint (flat config, React hooks rules)
npm run build      # production build to dist/
npm run verify     # lint + coverage + build (what CI runs)
```

External providers are mocked in tests with URL-routed fetch stubs; Redis is mocked in unit
tests. `server/index.mjs` and `src/main.jsx` (process bootstraps) are excluded from coverage.

## Stack

- React 18 + Vite 6, hand-written CSS (`src/styles.css`), Lucide icons, self-hosted Barlow fonts
- Node 20.12+ (built-in `fetch`, `process.loadEnvFile`) — no scraping libraries
- Express 5 API, Redis 7 (Docker) via the `redis` client
- Vitest 4 + Testing Library + supertest; ESLint 9
