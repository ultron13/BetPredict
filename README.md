# BetPredict — Multi-Sport Prediction Intelligence

A React dashboard that aggregates daily betting predictions across **9 sports**, compares
expert verdicts against bookmaker markets and a transparent model, **settles predictions
against real final scores**, and reports provider accuracy over a rolling **31-day history**
kept in **Redis**.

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
| **Results & history** | Daily won/lost chart across the retained window, per-day settled table with scores and settlement times |
| **Performance** | Hit rate by provider / sport / market at **match level** (one headline pick per match) or **individual-prediction level**, plus a 7-day rolling trend. Every rate shows its sample size; small samples are flagged |
| **Data sources** | Each provider's role, access method, supported sports, the latest run's integration status / errors, items on the slate, and whether data came live from Redis or from the static snapshot |
| **System health** | API, Redis, data freshness, statistics and retention checks |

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
- `scripts/lib/` — HTTP (timeouts/retries/pool), providers (parsers + scrapers), slate assembly,
  Odds API client, results collection, settlement, stats, Redis store.
- `server/app.mjs` — the Express API (`server/index.mjs` is the process entry).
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
