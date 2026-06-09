# ⚽🏀🎾 BetPredict — Multi-Sport Betting Predictions

A React dashboard that aggregates daily betting predictions across **9 sports**,
styled after [bettingexpert.com](https://www.bettingexpert.com/). The slate is
scraped/fetched live and **regenerated automatically every day**, predictions are
**settled against real final scores**, and **winning picks are tracked** with a
rolling **31-day history** kept in **Redis**.

> ⚠️ **Gambling involves financial risk.** "BetPredict Model" picks are a transparent
> algorithm — opinions, not guarantees. 18+. Bet responsibly —
> [BeGambleAware.org](https://www.begambleaware.org).

## What it shows

Across **Football, Basketball, Tennis, Ice Hockey, Baseball, American Football,
Cricket, Handball and Volleyball**:

- ~270 real matches per day with team names, kickoff times and a deep link to each
  match's live tips on bettingexpert
- A **win-probability bar** (home / draw / away) per match
- A **consensus "Top tip"** with star confidence and decimal odds
- Expandable per-match breakdown of every prediction with colour-coded source badges
- Sport tabs, market filters (Settled / Match Result / Expert tips) and team search
- **Result badges** (✓ Won / ✗ Lost / ⏳ Pending) on every settled match
- An **accuracy panel** — overall hit rate + per-source accuracy over the last 31 days
- A **date strip** to browse the past month of predictions and their results

## How the pipeline works

```
scripts/fetch-predictions.mjs  ──▶  Redis (slate:DATE, 31-day TTL)  ──▶  scripts/settle.mjs
   │  bettingexpert fixtures (9 sports)                                    │  grades pending
   │  SportsMole / Sportskeeda football verdicts                          │  matches vs real
   │  the-odds-api odds (basketball + cricket)                            │  final scores
   │  transparent model pick per match                                     │
   └──────────────────────────────────────────────┐                       ▼
                                                   │   public/data/{predictions,dates,stats}.json
   React app  ◀── fetches static JSON snapshots ◀──┘   public/data/history/<date>.json
```

Redis is the **source of truth** (durable store + settlement ledger, 31-day retention);
the daily job materialises static JSON snapshots so the frontend needs **no live server**.

### Sources (honest accounting)

- **Fixtures, kickoff times, deep links** — scraped **live** from
  [bettingexpert.com](https://www.bettingexpert.com/) each run. ✅ real
- **The Odds API** ([the-odds-api.com](https://the-odds-api.com/)) — **real bookmaker
  odds** for basketball & cricket: consensus h2h across bookmakers → moneyline/match-result
  pick + implied win-probability bar. Also supplies **final scores** for settlement.
  Needs `THE_ODDS_API_KEY` (free tier = 500 req/month); skipped cleanly if unset. ✅ real
- **SportsMole** ([sportsmole.co.uk](https://www.sportsmole.co.uk/)) — each football
  preview ends with a `We say: Home X-Y Away` scoreline verdict, scraped live. We
  derive Match Result, Correct Score, Total Goals and BTTS from that scoreline. ✅ real
- **Sportskeeda** ([sportskeeda.com](https://www.sportskeeda.com/)) — scraped live for:
  - **Football** — `Prediction: Home X-Y Away` scoreline + explicit `Tip 1/2/3` lines.
  - **Basketball & Cricket** — `Team-vs-Team … prediction/preview/betting-tips`
    articles; we extract the **moneyline** (American odds → decimal, with implied
    win probabilities for the bar), explicit tips, or a stated favourite.
    Yield depends on what Sportskeeda has published that day (sparse in the NBA/
    cricket off-season — the pipeline simply picks up more when they post more). ✅ real
- **bettingexpert tip verdicts** — community-generated and rendered client-side, so
  they are **not** in the static HTML. Each card deep-links (`bettingexpert ↗`) to
  that match's live community tips instead.
- **BetPredict Model** — a deterministic heuristic (seeded per matchup + date) that
  produces a pick for every match. It is an **opinion, not a guarantee**.
- **Expert football tips** — also curated from FootballWhispers, DailySports & JohnnyBet.

SportsMole / Sportskeeda / odds-api matches that bettingexpert doesn't list are **added
as their own fixtures**, so those sources' predictions always appear. Football matches
with any real human verdict get a **★ Expert tips** badge.

## Results tracking & history (Redis)

Each daily slate is stored in Redis (`slate:<date>`) with a **31-day TTL** — that's the
retention window. `scripts/settle.mjs` then grades each match's **headline tip** against
the real final score and writes a `result` (`won` / `lost` / `void`) back to Redis:

- **Scores** come from The Odds API `/scores` (basketball, cricket) and TheSportsDB
  (football, best-effort name match).
- **Manual backfill** — drop a `public/data/results-override.json` like
  `{ "Home Team|Away Team": "2-1" }` to settle anything the APIs miss.
- The frontend shows ✓/✗ badges, an accuracy panel (overall + per source), and a date
  strip to browse the retained month.

## Setup & daily automation

```bash
npm install
npm run redis                  # start the Redis container (Docker, persistent volume)
cp .env.example .env           # then paste your THE_ODDS_API_KEY (optional but recommended)

npm run update                 # one full cycle: fetch → settle → materialise
# or individually:
npm run fetch                  # generate today's slate (→ Redis + predictions.json)
npm run settle                 # settle finished matches + rebuild history/stats
```

Schedule it to run every morning at 06:00:

```bash
bash scripts/setup-cron.sh           # install (default 06:00)
bash scripts/setup-cron.sh 07:30     # custom time
bash scripts/setup-cron.sh --remove  # uninstall
```

The cron runs `scripts/daily-update.sh` (ensures Redis is up → fetch → settle → sync to
`dist/`). Logs go to `logs/cron.log`.

## API server (live from Redis)

A Node/Express API serves slates, history and stats **live from Redis** (the frontend
reads it; static JSON remains a fallback). Production middleware: helmet, gzip, CORS,
rate limiting (120 req/min), graceful shutdown.

```bash
npm run server   # http://localhost:3001  (also serves the built SPA from dist/)
```

| Endpoint            | Description                                   |
|---------------------|-----------------------------------------------|
| `GET /api/health`   | Liveness + Redis connectivity (503 if down)   |
| `GET /api/slate?date=` | Slate for a date (defaults to most recent) |
| `GET /api/dates`    | Retained dates with W/L counts                |
| `GET /api/stats`    | Accuracy — overall / per-source / per-sport   |
| `GET /api/sports?date=` | Sport list + counts for a date            |

In dev, Vite proxies `/api` → `:3001` (see `vite.config.js`), so the same relative
`/api` paths work in dev and prod. Run it under a supervisor in production
(`pm2 start server/index.mjs --name betpredict-api`, a systemd unit, or a container).

## Run the app

```bash
npm run dev      # http://localhost:5173  (proxies /api to the server on :3001)
```

```bash
npm run build    # production build to dist/
npm run preview  # preview the production build
```

## Stack

- React 18 + Vite 6 — zero UI dependencies, hand-written CSS (`src/styles.css`)
- Node 21+ (built-in `fetch` + `process.loadEnvFile`) for the scrapers — no scraping libs
- Redis 7 (Docker) via the `redis` client — durable store + 31-day retention
- The Odds API for real odds & scores (basketball/cricket)
