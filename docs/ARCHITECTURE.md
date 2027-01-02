# Architecture

BetPredict is a **prediction aggregator and personal bet tracker**. It collects each day's
fixtures and expert previews from public sources, adds bookmaker odds and a transparent model
where configured, builds its own accumulator tickets, grades everything against final scores,
and publishes the track record. Users can build accumulators and record bets they placed
elsewhere. **It holds no balances, takes no deposits and places no bets.**

## System view

```
                 ┌───────────────────────────── one Node 22 process ──────────────────────────────┐
 browser ──HTTPS─┤ proxy/TLS ─► Express 5 API (server/app.mjs)                                    │
  React SPA      │               ├─ /api/* routes: slates, stats, auth, accumulators, assistant,  │
  (src/)         │               │   conversations, admin                                          │
                 │               ├─ static: dist/ (built SPA), /data (public/data snapshots)      │
                 │               └─ auto-update (server/auto-update.mjs) ──spawn──► scripts/      │
                 │                    hourly + 00:01 local                         fetch, settle  │
                 └──────────┬────────────────────────────────────────────────────────┬────────────┘
                            │ node-redis                                             │ HTTPS
                       ┌────▼─────┐                                   providers: The Odds API,
                       │ Redis 7  │  slates, users, sessions,         football-data.org, TheSportsDB,
                       │ (AOF)    │  accumulators, conversations,     preview sites (scraped),
                       └──────────┘  jobs, settings, locks            OpenRouter (assistant)
```

## Layers and where the code lives

| Layer | Path | Responsibility |
|---|---|---|
| Shared domain logic | `shared/` | Pure functions used by server **and** browser: odds and de-margining (`odds.mjs`), money in integer minor units (`money.mjs`), slips and settlement maths (`slip.mjs`, checks and cleaning in `slip-fields.mjs`), the selections on offer (`selections.mjs`), accumulator construction (`accumulators.mjs`, `mixed.mjs`), forecast scoring and statistics (`metrics.mjs`, `calibration.mjs`), ratings (`ratings/`), score models (`models/`), fixture identity (`identity.mjs`), dates and time zones (`dates.mjs`) |
| Pipeline | `scripts/`, `scripts/lib/` | Fetching and parsing sources (`providers.mjs`, `odds-api.mjs`, `match-stats.mjs`), slate assembly (`slate.mjs`), settlement (`settlement.mjs`, `results.mjs`), statistics (`stats.mjs`), the data layer (`db.mjs`, `store.mjs`), operations CLIs (`migrate.mjs`, `create-admin.mjs`, `rebuild-accas.mjs`) |
| API | `server/` | HTTP: config checks (`config.mjs`), routes (`app.mjs`, `auth.mjs`, `accumulators.mjs`, `conversations.mjs`, `admin.mjs`), the assistant and its tools (`assistant.mjs`, `slip-tools.mjs`), scheduled refresh (`auto-update.mjs`, `refresh.mjs`), metrics (`metrics.mjs`) |
| UI | `src/` | React 18 SPA: pages (`src/pages`), components, hooks for data, auth, slip and routing; falls back to static snapshots when the API is unreachable |

The backend is authoritative for everything that matters: grading, statistics, stored money
figures (normalised to whole cents on write), ownership and roles. The browser uses the same
`shared/` functions for instant previews, so the numbers match by construction, not by duplication.

## Key flows

1. **Fetch** (`scripts/fetch-predictions.mjs`): providers → fixtures and tips → one match, one
   identity (`shared/identity.mjs`) → consensus and model probabilities → tickets → `slate:{date}`
   (+ the next two days' slates) → `public/data/predictions.json` snapshot. Each provider is
   isolated: a failing source is reported in the slate's `ingest.providers` and the rest continue.
2. **Settle** (`scripts/settle.mjs`): final scores from the APIs and SoccerVital → grade the
   headline tip and every tip → write back to Redis → snapshots (`history/`, `dates.json`,
   `stats.json`). Idempotent; a settled grade is never flipped by a later conflicting score.
3. **Read** (`GET /api/slate`, `/api/stats`, …): Redis → normalisation → 15 s in-process cache → JSON.
4. **Track a bet**: the browser builds a slip → `POST /api/accumulators` (CSRF header, session) →
   sanitised, money normalised, record and index written in one transaction → graded on read
   from the retained slates' results.

## Cross-cutting decisions

| Decision | Why |
|---|---|
| Redis as the only store | Small data (≈100 keys for a month of slates), TTL-based retention, atomic `MULTI` and compare-and-set are enough. No relational queries are needed. Re-evaluate if user data grows past what fits in memory, or if reporting needs joins |
| One process for API and scheduler | One thing to deploy; a Redis lock stops several replicas fetching at once; fetch and settle run as child processes, so a crash there never takes the API down |
| Plain JavaScript checked by `tsc --checkJs` | No build step for the server; types where they catch bugs (B-06, B-19) |
| Exact money arithmetic | Integer minor units and BigInt odds scaling; floats only for display of probabilities (B-01) |
| No bet placement; no payments yet | Bet placement is out of scope and out of licence: see Responsible gambling in the README and SECURITY.md. Paid Free vs Pro plans are planned as the final phase, once the app is fully operational (`ENTERPRISE_PROGRESS.md`, "Final phase") |

## Scaling boundaries (today)

- Stateless API apart from the 15 s in-process cache. Rate limits are counted in Redis (`server/rate-store.mjs`, B-29).
- One Redis instance; no replica or failover.
- The pipeline is bounded by provider quotas (The Odds API credits, football-data.org's 10
  requests a minute), not by CPU.
