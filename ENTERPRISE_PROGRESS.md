# Enterprise upgrade progress

State file for the enterprise-upgrade loop. Each iteration reads this file, picks the
highest-priority open item, implements it completely, passes `npm run verify` (lint, type
check, tests with coverage, build, bundle budget), commits, and records the result here.
Never repeat an item marked `[x]`.

Stack as found (2026-12-18): Express 5 API (`server/`), React 18 + Vite SPA (`src/`), shared
domain logic (`shared/`), pipeline scripts (`scripts/`), Redis store, Vitest (2,000+ tests),
Playwright e2e, Vercel Function entry (`api/`). JavaScript checked by `tsc` (`checkJs`, not
strict) at the start; strict everywhere since iterations 14–59 (app, tests and config files).

Legend: `[x]` done (this loop) · `[~]` already present before the loop (audited, not redone) ·
`[ ]` open · `[>]` deferred to the final phase (owner decision).

**Order (owner decision, 2026-12-18):** Phases 1–5 first. Free vs Pro tiers are built **last**,
in the final phase below, once the app is fully operational. Pick them only when every Phase 1–5
item and backlog entry that the owner wants is done; `ENTERPRISE_READY` is signalled after the
final phase, not before.

## Open items: the single register

Every item still open anywhere in the project, checked against the code on 2026-12-22
(iteration 75). This is the one place that tracks status. Add a new open item here, and record
decisions, budget changes and test runs in the iteration's entry further down.

The older status files are kept unchanged as history, and because code comments and commits
cite their IDs (B-39, S-13, M-34, I-24, ...). They no longer track status:

| File | What it is now |
|---|---|
| `BUILD_STATUS.md` | the product loops' log, 2026-12-05 to 2026-12-18 |
| `docs/ralph/BACKLOG.md`, `PROGRESS.md`, `REPORT.md` | the hardening loop's backlog (B-01 to B-44), log and report, to 2026-12-14 |
| `docs/TECHNICAL_DEBT.md`, `docs/ENTERPRISE_ROADMAP.md`, `docs/ENTERPRISE_AUDIT.md` | the 2026-12-09 snapshot of what remained, and its scorecard |
| `ROADMAP.md` | the go-live strategy (2026-12-07); its open items are below |
| `CHANGELOG.md` | user-facing changes; still kept current |

### From the full review of 2026-12-28 (iteration 166; fix these first)

Four reviews in `docs/research/2026-12-28-*.md`: code (G1 to G13), UX and accessibility (U1 to U23), product
features (13 ideas), go-live compliance (C1 to C19). "Confirmed" means checked again after the review, by running
it or reading the code; the rest is as reported. Nothing let one account read another's data, and no path around
a running break was found.

Orders 1 to 7 (G1 to G5, G11, U1, U2, U4 to U13, C1's warning, C10) were fixed in iterations 167 to 171. Left:

| Order | Item | State |
|---|---|---|
| 9 | Table cards on phones set `display` on table rows, which can hide the table structure from some screen readers (the automated review of PR 393 named VoiceOver on Safari) | not tested: needs an iPhone |
| 11 | Left from iteration 183: a break started from the terms, privacy or cookies page closes the dialog without a message, as those pages stay open during a break. Only once they are published (drafts show the break screen); fix with GO_LIVE 4.3 | read |

**For the owner (compliance, not legal advice):** close sign-ups until the privacy notice is published (C3); keep the
assistant off, or on a model that keeps nothing (C1); ask Vercel and Redis for a written data agreement (C2);
for the lawyer, whether the accumulators notice is direct marketing (C4, C5) and whether a break is health information
(C6). Also the owner's: a delay before a raised monthly limit applies (U21), a break without an account (U23).
Most law and terms outside POPIA were read only as search extracts.

### From the full review of 2026-12-22

Four reviews in `docs/research/2026-12-22-*.md` (code, UX and accessibility, product features,
go-live compliance). Items here were checked against the code; the files hold the rest (51 UX
findings, 15 code findings, a 15-item feature backlog, 15 compliance code tasks).

**P1, wrong grades or money:** all four fixed (F1 to F4, iterations 85 to 88).

**P1, misleading on screen (UX_REVIEW):** all three fixed (O-1/T-1, P-7, A-1, iteration 89).

**P2, reliability:** all fixed (F5 to F9, iterations 80 and 82–84, 91).

**P2, clarity (UX_REVIEW):** the hit-rate baseline and accuracy bars are fixed
(iteration 90), and so are the outage notice, the model row on Data sources, the margin on fair
prices, the help table (iteration 96), the Builder's fair prices and totals (iteration 97), the
focus ring and page titles (iteration 98), the track record per source (iteration 99), the
status page (iteration 100), the tracker's accumulator history (iteration 101), the
Overview's top picks (iteration 102), and the menu's sections and the phone "Snapshot" label
(iteration 103), the single date picker on Predictions (iteration 104), the
accumulator sizes (iteration 105), and the backtest's profit chart (iteration 106) and
tables (iteration 107), the source names on the Overview (iteration 108), and the
ticket's place on phones (iteration 114). P3s fixed
too: two on gambling help (iteration 109), two on Accumulators (110), two on the Overview (111), two on forms (112), two counts on Predictions (113), Results' first day
and the assistant's disclaimer (115), two wordings (116), the filters and percentages (117), the top bar and
Overview grid (118), admin warnings and the bar beside the assistant (119), and
badges and kick-off times on Predictions (120). The review's other P2 and P3 findings are in the file.

**Go-live blockers for the owner (GO_LIVE_COMPLIANCE):** (iteration 79 switched the three sources
off by default, `SOURCE_TERMS=enforce`; what remains is the owner's: written permission, or
replacement fixture and tip sources) bettingexpert (§12 forbids all
scraping), SoccerVital and SportsMole terms forbid this use without written permission; showing
non-South-African-licensed bookmakers may count as promotion under the National Gambling Act
s15; POPIA registration, privacy notice and PAIA manual. The data export and
the football-data.org credit are built (iteration 121). The draft privacy, terms and cookies pages
(iteration 134) and the draft PAIA manual (iteration 137) are built and need the 18 details in
`shared/legal.mjs` and a lawyer's approval. The time limit for unused accounts is
built (iteration 138) and starts when the owner sets `UNUSED_ACCOUNT_MONTHS` (24 suggested). Blocked accounts are never
deleted, and an administrator has no way to delete one; whether that should change is a question for the lawyer.
(People can change their email address since iteration 135.)
(The check that keeps third-party scripts out is built, iteration 133.)

**Product (PRODUCT_FEATURES, top of its backlog):** the per-source record page (iteration 131) and
the mixed tickets' history (iteration 132) are built.

**Test debt (iteration 133, PR 360):** one CI run failed after all 2,606 tests passed: Vitest was
closing the worker of `tests/server/assistant-tools.test.mjs` while a console line was still on its
way ("Closing rpc while onUserConsoleLog was pending"). The other run and a re-run passed; what
wrote the line is not known.

**What to do before launch, in order: [docs/GO_LIVE.md](docs/GO_LIVE.md)** (iteration 153). Tick a step there and close its row here in the
same commit. Found while writing it, and not in this register before: Vercel's Hobby plan is for personal or non-commercial
use (3.1); production's Redis keeps nothing across a restart, breaks included (3.2, OA-11; the owner chose on 2026-12-27 to wait until the app is fully built, so do not propose it before then); a data-leak procedure is not written (5.3).

### Decisions for the owner

| Item | From | Needs |
|---|---|---|
| Free vs Pro tiers (plan model, entitlements, billing, gated routes): see the final phase below | owner, 2026-12-18 | go-live; built last |
| Email: password reset, email verification, a sign-up that does not reveal registered addresses | B-12 | a transactional email provider (paid; holds user addresses) |
| Where BetPredict is offered: age verification beyond the self-declared 18+ gate, geo-restriction, licensing and affiliate rules | B-10, ROADMAP §0 | the jurisdictions, and a legal review |
| Legal pages: terms of use, privacy notice and retention statement (POPIA, GDPR), cookie consent, affiliate disclosure, data-subject requests | ROADMAP §0, ENTERPRISE_ROADMAP P1 | a legal review |
| Terms of use of the scraped sources: bettingexpert's fixture lists and tipster pages (`bet`) have not been reviewed; confirm the other scraped sources' terms too | this file | a review before relying on them in production |
| A weekly stake budget for tracked bets (self-exclusion breaks are done: iterations 10, 62, 64) | B-11 | a product and responsible-gambling decision; advisory, since no bets are placed |
| Require two-step sign-in for administrators in production: `ADMIN_REQUIRE_MFA=1` exists and is off | TECHNICAL_DEBT P1 | a policy decision; turn it on once every admin has enrolled |

### Needs live data, a feed, traffic or the owner's machine

| Item | From | Needs |
|---|---|---|
| Commit the first model file once a division gets a "model" verdict (E0: 150 of the 200 scored matches needed, on data to 2026-12-14; about mid-to-late January 2027) | iteration 62 notes | the owner's weekly refit (`history:load`, `model:fit`; Claude does not fetch football-data.co.uk) |
| Watch the +EV marker on live slates: how many matches a day, and whether marked prices beat the close | Phase 3 | live slates over a few weeks |
| Seed the graded-prediction archive once from the Blob backups (about 30 more days) | Phase 3 | a run against the live Redis |
| Closing-line value for handicaps, other totals lines and other markets, and totals outside football | Phase 3 | closing prices for those markets from a feed |
| A proof-of-work or managed challenge (Vercel BotID, Turnstile) for clients that copy a browser User-Agent | Phase 3 | traffic and `bp_bot_refusals_total` showing the need |
| Lower the LCP ceiling from 4 s towards 3 s | iteration 69 | once CI's spread is clear: 1.3–1.9 s so far |

### Needs a deployment decision (go-live infrastructure)

| Item | From |
|---|---|
| Logs go to stdout only (Vercel's own retention): choose a log store, and set up the alerts in `docs/OPERATIONS.md` (`slo.status = breach`, `request_failed`, `client_error`, `bp_client_errors_total`) | TECHNICAL_DEBT P2, ENTERPRISE_ROADMAP P1 |
| One Redis, no replica: managed Redis with replication (the daily Blob backup bounds the loss) | TECHNICAL_DEBT P1 |
| The Docker path (`docker-compose.yml`) has not run behind real TLS with real traffic; production runs on Vercel | TECHNICAL_DEBT P1 |
| Metrics are per process and in memory, with no tracing; error tracking (e.g. Sentry) is not set up | TECHNICAL_DEBT P2, ROADMAP §3 |
| Release versioning: no release pipeline or tagged releases | TECHNICAL_DEBT P2 |
| No SAST engine (CodeQL depends on the GitHub plan) | TECHNICAL_DEBT P3 |

### Code and test debt

| Item | From |
|---|---|
| The 8 Dec history lists 9 Dec games without a date (counted once by the dedupe); it leaves the 31-day window on 8 Jan 2027 | B-14 |
| A manual screen-reader pass has not been done (the automated axe, reflow and target-size checks pass) | TECHNICAL_DEBT P2 |

### Product ideas, not started (ROADMAP §5–7, ENTERPRISE_ROADMAP P3)

Notices by email (in-app: done, iteration 146; to a phone: done, iteration 151; never urgency or
loss-chasing prompts); per-source calibration reports (done where a source states a chance, iteration 147); i18n; a PWA with an offline last slate (done, iteration 148); SEO pages for predictions;
an OpenAPI contract with `/api/v1`. Not recommended (ENTERPRISE_ROADMAP): placing bets or
holding funds, and microservices or a message broker at this scale.

### Accepted, not open

The web-font swap shift (iteration 71, decision 2026-12-22: keep `font-display: swap`); the
operator scripts' plain `console` output (terminal-only tools, iteration 74); odds and
probabilities rounded with floats for display only (money is exact, B-01).

### Closed since the older files were written

Checked in the code on 2026-12-22, so they are not carried over: type checking is strict
everywhere (TECHNICAL_DEBT P2, ENTERPRISE_ROADMAP P2); recovery codes can be renewed (B-41,
`POST /api/auth/mfa/recovery`); admin two-step sign-in can be required (`ADMIN_REQUIRE_MFA`);
bundle and API p95 budgets are enforced (B-39, `config/budgets.json`) and Web Vitals ceilings
run in CI (iteration 69); off-host daily backups exist (`cron:backup`, Blob) with two restore
drills recorded (`docs/BACKUP_AND_RECOVERY.md`); the track record reaches past 31 days through
the graded-prediction archive (Phase 3); the in-process cache is bounded (B-38); touch targets
(B-35); AI summaries for mixed tickets (B-13, iteration 76); the legacy `error`/`message` members of API errors
(iteration 77); the Builder's LCP waiting for the slate (iteration 78); structured logging, health checks and SLOs (Phases 1 and 5).

## Phase 1: Foundation, type safety and reliability

- [x] **RFC 7807 API errors** (iteration 1, 2026-12-18). `server/problem.mjs`: one middleware,
  mounted right after the request-id middleware, turns every 4xx/5xx JSON body that carries an
  `error` code into `application/problem+json` with `type` (`urn:betpredict:problem:<code>`),
  `title`, `status`, `detail`, `instance` (path, no query) and `requestId` (correlation id).
  The legacy `error` / `message` / route-specific members stay as extension members, so the web
  client and scripts keep working; standard members can never be overwritten by an extension.
  Health 503 status reports are deliberately left as plain JSON. The Vercel config-invalid
  fallback and cron failures (`cron_step_failed`) are problems too. Tests:
  `tests/server/problem.test.mjs`; docs: `docs/API.md#errors`.
- [~] Centralised environment validation, failing fast: `server/config.mjs` (every bad value
  reported together, exit 1; Vercel answers 503 `config_invalid`). Hand-written, not Zod.
- [~] Structured JSON logging with request correlation ids (`X-Request-Id`, `server/app.mjs`,
  `defaultLog` in `server/build.mjs`).
- [~] UI error boundary: `src/components/ErrorBoundary.jsx`.
- [x] **One structured logger, no raw console calls** (iteration 2, 2026-12-18).
  `shared/logger.mjs` (no Node imports, so the browser bundle uses it too): JSON lines
  `{ level, msg, time, ...fields }`, `LOG_LEVEL` threshold, `LOG_FORMAT=pretty` for terminals,
  `child()` bindings, Errors flattened (stack outside production only), cycles/depth cut, and
  secret-looking field names (`password`, `*Token`, `authorization`, `cookie`, `apiKey`, ...)
  redacted at any depth; the envelope cannot be forged by a field. The server's `defaultLog`
  and `createApp`'s default are now this logger; `server/index.mjs` startup/shutdown,
  the source scrapers (`source_fetched` / `source_failed` with counts), the odds API
  (`odds_api_quota` / `odds_api_failed`), Redis client errors, the football model loader and
  the UI `ErrorBoundary` all log structured events. `LOG_LEVEL` / `LOG_FORMAT` are validated
  at startup (`server/config.mjs`) and documented (README table, `.env.example`). ESLint
  `no-console: error` for `server/`, `shared/`, `api/`, `scripts/lib/` and `src/` (CLI entry
  scripts keep their human-readable output). Tests: `tests/shared/logger.test.mjs`, config.
- [x] **Strict type-check ratchet, prediction math core strict** (iteration 3, 2026-12-18).
  `tsconfig.strict.json` extends the base config with `strict` + `noImplicitAny` for a growing
  file list, and `npm run typecheck` now runs both configs. The import-closed money / odds /
  EV / model / ratings core is in it with zero errors and zero explicit `any`: `money`, `odds`
  (typed `Demargined`, exhaustive `demargin`), `acca-math`, `dates`, `sources`, `logger`,
  `models/{dc-file,evalue,implied-goals,margin,score-matrix}` (typed `ScoreMatrix`,
  `MarketSpec`, `Settler`; the model-file validator now narrows `unknown` JSON instead of
  reading untyped properties) and `ratings/*` (222 errors fixed, no behaviour change).
  `tests/scripts/strict-types.test.mjs` guards the ratchet: the floor list can't shrink,
  every entry exists, no explicit `any` in a strict file, and typecheck runs the strict config.
- [x] **Strict ratchet: fixture identity, scoring and calibration** (iteration 12, 2026-12-18).
  `shared/identity.mjs` (team keys, fixture matching, cross-slate dedupe), `shared/models/
  fduk-names.mjs` (league and team mapping for the fitted model), `shared/metrics.mjs` (proper
  scores, intervals, special functions, Diebold–Mariano) and `shared/calibration.mjs` (Platt,
  beta, isotonic, reliability, walk-forward) joined `tsconfig.strict.json` and the test's floor:
  248 errors fixed, zero explicit `any`. Shared slate typedefs (`Slate`, `SlateMatch`,
  `Occurrence`, `Cluster`), a typed result union for `resolveFixture`, an assertion signature
  on `checkForecast`. Two code changes, behaviour unchanged: `betaShrink` rejects a missing
  `kappa` explicitly (it already threw), and walk-forward calibration falls back to Platt if an
  isotonic fit is ever unavailable (it never is once 'isotonic' is chosen). `dedupeSlates` is
  generic over the caller's slate type, so loosely typed callers keep their field types.
- [x] **Strict ratchet: headline picks, grading and consensus** (iteration 13, 2026-12-18).
  `shared/predictions.mjs` (headline tip, pick → outcome, `settleTip`, slate normalisation,
  expert consensus and its probability) and the modules it imports, `shared/aggregate.mjs`
  (opinion pools, naive Bayes, κ, source dependence) and `shared/legPack.mjs` (packed ticket
  legs), plus `shared/forecasts.mjs` (frozen forecasts), joined the strict check: 126 errors
  fixed, and `confusionPosterior`'s explicit `any` is gone (`slip.mjs` still has three).
  Typedefs `Tip`, `PredMatch`, `Vote`, `Outcome`, `ProbVector`, `Confusion`, `Forecasts`.
  `normalizeTip`, `normalizeMatch`, `normalizeSlate`, `questionTip`, `packLegs` and
  `unpackLegs` are generic over the caller's object, so callers keep their own field types.
  No behaviour change; `unpackLegs` and the mixed-batch walk now skip a non-object entry
  instead of throwing on it.
- [x] **Strict ratchet: all of `shared/`** (iteration 14, 2026-12-18). The last five shared
  modules joined: `coverage` (result-source marks), `accumulators` (daily tickets and leg
  grading), `slip` (the builder, auto-build, slip grading and the bet tracker), `compare`
  (comparing accumulators) and `mixed` (multi-day batches): 372 errors fixed, and the last
  three explicit `any` in `shared/` (`autoBuild`, `sanitizeSlip`) are gone. `tsconfig.strict.json`
  now includes `shared/*.mjs`, `shared/models/*.mjs` and `shared/ratings/*.mjs`, so a new
  shared module is strict from its first commit, and the ratchet test checks every module in
  `shared/` is covered. Typedefs for slip legs (`SlipLeg`, loose: it is what storage and the
  assistant send), selections, tickets, tracked bets and batches. Team-name and market
  parameters in `predictions` and `accumulators` now accept `null`, which they already
  handled. Behaviour unchanged, apart from one edge case that threw before and now doesn't:
  settling a slip with fewer legs than grades (the missing leg counts as unpriced).
- [x] **Strict ratchet: typed Express requests and the first server modules** (iteration 15,
  2026-12-18). Added `@types/express` (dev only) and `server/express-request.d.ts`, which
  declares the two fields the app adds to a request: `req.id` (correlation id) and `req.user`
  (the signed-in `AppUser`, or null). Both type checks now see Express's real types, which
  turned up 14 untyped uses of `req.id` and `req.user` in the base check. Seven server modules
  joined the strict check: `problem` (RFC 7807 bodies), `security-headers`, `mfa` (TOTP and
  recovery codes), `rate-store` (Redis rate-limit counts), `slo` (pipeline objectives),
  `metrics` (Prometheus text) and `conversations` (the conversations router). The rate store's
  explicit `any` types are gone: the Redis client it needs is a small typed interface
  (`RateRedis`). Typedefs `Conversation`, `ConversationDb`, `Gauge`, `JobRecord`. No behaviour
  change.
- [x] **Strict ratchet: the database and the slate store** (iteration 16, 2026-12-18).
  `scripts/lib/db.mjs` (users, sessions, saved accumulators, conversations, jobs, settings,
  audit trail) and `scripts/lib/store.mjs` (slates, summaries, locks, the shared Redis client)
  joined the strict check: 206 errors fixed, no explicit `any`. A typed key-value interface
  (`Kv`) that both adapters implement, a typed transaction write (`BatchOp`), and record
  typedefs `DbUser`, `DbSession`, `DbJob` and `Settings` (so `getSettings()` gives each
  setting its own type). Dynamic dispatch on command names (`kv[op](...)`) became explicit
  branches. `server/idempotency.mjs`'s Redis interface now matches node-redis's real `SET`
  options. No behaviour change, apart from the in-memory test double: it now rejects a batch
  op named after an inherited property (such as `toString`), which it used to try to run.
- [x] **Strict ratchet: sign-in and sessions** (iteration 17, 2026-12-18). `server/auth.mjs`
  (password hashing, session cookies, CSRF guard, sign-in throttling, the second factor,
  self-exclusion and the account routes) joined the strict check: 76 errors fixed. The
  signed-in account on `req.user` is now the database's own `DbUser` type everywhere on the
  server (`server/express-request.d.ts`), and `req.sessionToken` is declared. Routes that run
  after `requireUser` read the account through one helper, and `createAuth`'s options are
  typed, including the shared rate-limit store. One edge case no longer crashes: if an account
  is deleted while its break is being set, the log line is written without the end date
  instead of throwing.
- [x] **Strict ratchet: accumulator and admin routes** (iteration 18, 2026-12-18).
  `server/accumulators.mjs` (saved accumulators: list, save, import, edit with a revision
  check, duplicate, delete) and `server/admin.mjs` (sources, jobs, refresh, data quality,
  users, settings, audit trail, tool usage) joined the strict check: 96 errors fixed. Typedefs
  `StoredAcca`, `QualitySlate`, `Refresher`; both routers' options are typed. The admin
  settings check now treats a missing bound as open instead of comparing with `undefined`
  (every setting has its bounds, so nothing changes in practice). One latent crash fixed: if
  an accumulator was deleted while it was being graded, the request failed with a 500; it is
  now shown as read. That race isn't covered by a test.
- [x] **Strict ratchet: the assistant's slip tools** (iteration 19, 2026-12-18).
  `server/slip-tools.mjs` (the tool schemas, argument validation, and the tools that read the
  slate and change the user's accumulator) joined the strict check: 96 errors fixed. Typedefs
  for the tool state (`ToolState`, `ToolSlip`, `ToolSlate`, `ToolMatch`, `MatchStats`),
  schema properties and validated arguments (`ToolArgs`). The repeated `if (needDay())
  return needDay()` checks now return the same error once and narrow the slate. Behaviour is
  unchanged for valid input; two malformed inputs that threw now get an answer: a leg
  without a backers list is shown as derived from the probability strip (covered by a new
  assertion), and a schema property without an item schema reports an error instead of
  crashing.
- [x] **Strict ratchet: the assistant, its OpenRouter client and the statistics**
  (iteration 20, 2026-12-18). `server/assistant.mjs` (grounding context, conversation checks,
  the tool loop), `scripts/lib/openrouter.mjs` (chat and streaming chat) and
  `scripts/lib/stats.mjs` (track record, accumulator record, forecast scores; the assistant
  imports it) joined the strict check: 188 errors fixed, and the last explicit `any` in
  `stats.mjs` is gone. Typedefs `ChatMessage`, `ChatResult`, `ChatOptions`, `ToolCall`,
  `AssistantSlate`, `AssistantStats`, `StatsSlate`, `StatsMatch`, `Ticket`, `Tally`.
  `OpenRouterError` declares `status` and `finish`. Two shared type fixes found on the way:
  `AccMatch.postponed` was typed as a boolean but the results sources store an object
  (`{ source, competition, abandoned?, rescheduledTo?, checkedAt }`), and `FORECASTERS` /
  `CONSENSUS_KEYS` now have literal element types. No behaviour change.
- [x] **Strict ratchet: server settings and the Redis backup** (iteration 21, 2026-12-18).
  `server/config.mjs` (settings validation), `server/backup.mjs` (daily off-site backup) and
  `scripts/redis-dump.mjs` (the dump and restore it uses) joined the strict check. To make
  `config.mjs` a leaf module, `parseTrustProxy` (from `app.mjs`) and `DEFAULT_MINUTES` (from
  `auto-update.mjs`) moved into it; both old modules re-export them, so callers are
  unchanged. Typedefs `DumpRecord`, `DumpValue`, `DumpClient`/`DumpMulti` (method signatures,
  so a real node-redis client fits) and `BlobStore` (the part of `@vercel/blob` the backup
  uses). The explicit `any` in the `LOG_LEVEL` check is gone. One small behaviour change: the
  dump script's `--from-env`, `--match` and `--out` flags now fall back to their defaults
  when given without a value, instead of passing `undefined` on.
- [x] **Strict ratchet: HTTP helper, match exclusions and the track record** (iteration 22,
  2026-12-18). `scripts/lib/http.mjs` (fetch with timeout and retries, the concurrency pool),
  `scripts/lib/exclusions.mjs` (hand-excluded and other-day matches) and
  `scripts/lib/track-record.mjs` (the backtest ledger and report behind `/api/backtest`)
  joined the strict check: 98 errors fixed. `pool` is now generic (`T[]` in, the worker's
  non-null results out); `parseBacktestQuery` returns a union keyed on `error`, so callers
  narrow on it. Typedefs `FetchOpts`, `ExSlate`/`ExSport`/`ExMatch`/`Taken`/`Excluded`,
  `TrSlate`, `LedgerRow`, `BacktestFilters`, `Acc`. `localDate` in `shared/dates.mjs` now
  declares that it takes a Date, ISO string or ms (its default had narrowed it to Date). No
  behaviour change.
- [x] **Strict ratchet: the odds, statistics and OpenLigaDB clients** (iteration 23,
  2026-12-18). `scripts/lib/odds-api.mjs` (The Odds API client and its consensus, per-book
  spread and EV inputs), `scripts/lib/match-stats.mjs` (football-data.org statistics and
  official kick-off times) and `scripts/lib/openligadb.mjs` (the UEFA results source) joined
  the strict check: 116 errors fixed, and the explicit `any` in `openLigaResults`' report
  parameter is gone. Typedefs for the external answers as far as they are read: `OddsEvent`,
  `OddsBookmaker`, `OddsMarket`, `OddsOutcome`; `FdMatch`, `FdTeam`, `FdStandings`,
  `FdTableRow`, `FdBody`; `OlMatch`, `OlFinal`, `OlFixture`. `validateOddsEvent`
  (feed-validation) now returns an `OddsEvent`, since it has checked the teams, start time
  and every outcome. `StatsError` declares `status`; the stats client's cache and fetch are
  typed as interfaces (`StatsCache`, `StatsFetch`), so the database cache and test fakes fit.
  One defensive change: a finished head-to-head meeting without a score no longer throws
  (it would have dropped the statistics for every match in the run).
- [x] **Strict ratchet: the football model** (iteration 24, 2026-12-18). The whole model
  chain joined the strict check: `scripts/lib/backtest.mjs` (the walk-forward harness),
  `models/dixon-coles.mjs` (the fit), `models/dc-walkforward.mjs` (tuning, verdicts, the
  model–market pool), `models/dc-dynamic.mjs` (the dynamic-strength challenger),
  `models/football-model.mjs` (loading and gating the published model) and
  `models/model-monitor.mjs` (the live e-process): 158 errors fixed, and the two explicit
  `any`s in `backtestDivision` and `compareDynamic` options are gone. `walkForwardBacktest`
  is generic over the caller's game type. Typedefs `DcMatch`, `DcParams`, `DcFit`,
  `BtGame`, `BtForecast`, `WfGame`, `FdukRow`, `Forecaster`, `DcForecasterOptions`,
  `FootballModel` (the validated model file), `ModelDivision`, `ModelVerdict`,
  `MonitorEntry`, `MonSlate`. No behaviour change: a missing log-loss skill already compared
  as "not above 0", which the code now says explicitly.
- [x] **Strict ratchet: the tip sources and two results readers** (iteration 25, 2026-12-18).
  `scripts/lib/providers.mjs` (the bettingexpert fixtures and the SportsMole, Statarea,
  SoccerVital and Sportskeeda scrapers), `scripts/lib/statarea-results.mjs` and
  `scripts/lib/soccervital-results.mjs` joined the strict check: 125 errors fixed. Typedefs
  `ProviderEntry` (one source's verdict on a match), `ScrapedTip`, `ProviderReport`,
  `Fixture`, `SportDef`, `ArticleLink`, and for the readers `SrSlate`, `SrMatch`,
  `Postponement`, `SrFinal`, `StatareaFinal`. Every scraper's map is now
  `Map<string, ProviderEntry>`. One defensive change: when a date cannot be converted to the
  Statarea page's zone, no page is requested for it, instead of a request for `/date/null`.
- [x] **Strict ratchet: results, settlement and accumulator summaries** (iteration 26,
  2026-12-18). `scripts/lib/results.mjs` (collecting final scores from every source, the
  trust order, the static snapshots), `scripts/lib/settlement.mjs` (grading tips, settling
  matches and fixture twins) and `scripts/lib/acca-ai.mjs` (the AI-written ticket
  summaries) joined the strict check: 90 errors fixed, and the explicit `any` in
  `footballDataResults`' report parameter is gone. Typedefs `ResultScore`, `ResultRow`,
  `ResultsCheck`, `PutResult`, `ResultFixture`, `MatchResult`, `SetMatch`, `SetSlate`,
  `AiAcca`, `AiLeg`, `ChatImpl`. No behaviour change.
- [x] **Strict ratchet: slate building and the settle script** (iteration 27, 2026-12-18).
  `scripts/lib/slate.mjs` and `scripts/settle.mjs` join `tsconfig.strict.json` and the
  ratchet floor. `slate.mjs` declares the slate it builds (`SlSlate`, `SlSport`, `SlMatch`,
  `SlTip`, `SlMarket`, `SlTicket`) and what it is fed (`Fixture`, `Extra`, `SportDef`); the
  explicit `any`s in `buildSlate`'s parameters are gone, and a match's `result` and
  `resultSource` reuse the accumulator and coverage types so the two cannot drift.
  `settle.mjs`'s competition-naming step is typed. `exclusions.mjs` accepts tips without a
  source (they were never counted). No behaviour change.
- [x] **Docker image build fixed** (2026-12-18). Since iteration 11 `vite.config.js` imports
  `scripts/lib/route-preload.mjs`, which the Dockerfile's build stage did not copy, so CI's
  `image` job failed. The stage now copies it, and `tests/server/dockerfile.test.mjs` follows
  every local import of `vite.config.js` and fails if the build stage misses one.
- [x] **Strict ratchet: the main fetch script** (iteration 28, 2026-12-18).
  `scripts/fetch-predictions.mjs` joins `tsconfig.strict.json` and the ratchet floor. It
  declares the run's integration report (`SourceReport`), the published tickets and their
  metadata (`Ticket`, `AccMeta`) and the slate it saves (`FetchSlate`); each scraper's result
  is checked by a typed `checked()` call instead of an index into a list of ids. `todayISO`
  now promises a string (the current time always has a local date). Two shared types were
  widened to match the data: a SoccerVital tip's `sourceUrl` may be `null`, and a stored
  mixed batch's `id` is optional. No behaviour change.
- [x] **Strict ratchet: the scheduled-update modules** (iteration 29, 2026-12-18).
  `server/refresh.mjs`, `server/cron.mjs` and `server/auto-update.mjs` join
  `tsconfig.strict.json` and the ratchet floor. The refresher declares its steps, a step's
  outcome, the run in progress and the last run (`Step`, `StepOutcome`, `CurrentRun`,
  `LastRun`) and the small part of a child process it uses, so test fakes still fit. The
  scheduled-job router's store and job record are declared shapes instead of `Function` and
  `Promise<any>` (its last explicit `any`). `createAutoUpdater` now requires its refresher and
  store in its type, as every caller already passed them. The fetch script's `out` and the
  settle script's `dataDir` accept `null` in their types, which Vercel already passes. No
  behaviour change.
- [x] **Strict ratchet: the main app and its wiring** (iteration 30, 2026-12-18).
  `server/app.mjs` and `server/build.mjs` join `tsconfig.strict.json` and the ratchet floor,
  so every file in `server/` and `api/` now passes strict + noImplicitAny. `createApp` has a
  declared options type (`AppOptions`); its store is a subset of the Redis store module, so
  slates still come back as parsed JSON (see below). The in-process cache, the stored-summary
  helper and `withTimeout` are generic, and route handlers get Express's request and response
  types through a typed `route()` wrapper. The last explicit `any` (the rate-limit store) is
  now `express-rate-limit`'s `Store`; `@types/cors` and `@types/compression` were added as dev
  dependencies. Every module that takes a logger now uses the shared `LogFn` type. Two shared
  types were widened to match the data: a job record's `finishedAt` may be `null`, and the
  favourite's hit rate in the stats may be `null` before any match settles (the consensus
  estimate already returned nothing then; its guard now says so). No behaviour change.
- [x] **Strict ratchet: the frontend helpers** (iteration 31, 2026-12-18). Every file in
  `src/lib/` (17 modules, about 200 errors) passes the strict check; `@types/react` added.
  - The API client: `loadWithFallback` is generic over its `accept` check, which is now a type
    guard, so a response has the shape that was checked instead of an untyped value; the hooks'
    checks declare the pipeline's slate, statistics and dates types. Aborts are recognised on
    any thrown object (jsdom's DOMException is not an `Error`).
  - Saved accumulators from the server pass `sanitizeSlip`, the check local storage already
    used, and keep only text grades; before, the server's legs were taken as sent.
  - `matches.js` declares the slate it reads (`ViewSlate`) and the view match it builds; its
    `@param {any}` is gone. `lazyPage` returns a typed lazy page with `preload`.
  - The explicit-`any` test ignores quoted text (the filter label "Settled (any)").
- [x] **Strict ratchet: the React hooks** (iteration 32, 2026-12-18). All 11 files in
  `src/hooks/` (about 150 errors) pass the strict check; `src/lib/` and `src/hooks/` are on the
  ratchet's floor.
  - The slip, auth and assistant contexts are typed (`SlipState`, `AuthState`, chat messages and
    stored conversations); the slip's saved accumulators, history and server queues declare
    their shapes. Thrown API errors are read through one guarded helper instead of `e.code`.
  - Saved accumulators from the server now also check `placedAt` and `cashOut` (a cash-out
    that is not a valid amount is dropped) before the tracker shows them.
  - Smaller fixes: the theme is checked with a type guard, the router's params are typed, and
    the focus trap keeps SVG links focusable while typing its elements.
- [x] **JSX pages and components in the type check** (iteration 33, 2026-12-18). All 41 `.jsx`
  files under `src/` join the base check (`tsconfig.json`: `jsx: react-jsx`, lib ES2023 for
  `findLastIndex`); 225 errors fixed. A test keeps them in it.
  - The shared UI primitives (`Panel`, `Figure`, `EmptyState`, `IconButton`, `TableScroll`,
    `ResultBadge`, `RgLink`/`RgNotice`, the chart plot, the command palette) declare their props,
    so optional props are optional; most errors were calls leaving one out.
  - The slate context is typed (`SlateCtx`: sources, track records, dependence, consensus
    model), `lazyPage` is generic over a page's props, and the router hands pages one typed
    props bag. Overview and Results declare their props with the view types.
  - Real gaps found in shared types: the dates index is `summariseSlates`' rows (with
    `duplicateIds`, which Overview and Results read), a match result may name its `source`, and
    the slate KPIs declare `won`/`lost`/`void`. A tip's `pick` is printed as text.
- [x] **Shared components in the strict check** (iteration 37, 2026-12-19). 16 components, a
  group closed under imports, join `tsconfig.strict.json` and the ratchet's floor: `ui`, `rg`,
  `AgeGate`, `ErrorBoundary`, `SyncNotice`, `StaleSlateNotice`, `TicketsPosted`, `MissingSlate`,
  `SettledBanner`, `SelfExclusion`, `MatchStats`, `ProviderStatus`, `CommandPalette`,
  `CompareAccumulators`, `scores` and `value`; 132 errors fixed, no behaviour change.
  - Every prop is declared; thrown values are read through `instanceof Error`, not `err.message`.
  - Local typedefs describe what each reads: the probability scores and the model-vs-market
    comparison (`scores.jsx`), the match statistics, a source's run report, a tracked bet.
  - `SelfExclusion` renders nothing outside the auth provider instead of reading a null context.
- [x] **The match list in the strict check** (iteration 38, 2026-12-19). `predictions.jsx`
  (badges, probability bar, consensus, signal comparison, prediction breakdown), `MatchRow.jsx`
  and `filters.jsx` join the strict check and the floor; 116 errors fixed.
  - Props use the view types (`ViewMatch` and its consensus); the model provenance, filter
    options and day rows have typedefs. The assistant focus context is typed (`FocusMatch`).
  - Shared types widened to the data: a tip may carry a `note`, and an EV match (`ValueMatch`)
    may lack team names; `tipValue` returns null for an outcome with no probability.
  - Small fixes: a probability bar with a missing outcome draws it as 0 and a missing team
    as "Home"/"Away" instead of "undefined"; the day arrows do nothing without a day.
- [x] **Account and assistant components in the strict check** (iteration 39, 2026-12-19).
  `AccountDialogs.jsx` (sign-in, account settings, two-step sign-in), `AccountMenu.jsx`,
  `AssistantPanel.jsx` and `ConversationHistory.jsx` join the strict check and the floor; 151
  errors fixed.
  - A failed request is read through one helper (`failure`: code, field, message) instead of
    reading fields off an unknown value; the two-step stages and form errors have types.
  - The lazily loaded dialogs share one props type; the panel's slip card, fixture cards and
    the stored-conversation list declare what they read.
  - The dialogs render nothing outside the auth provider instead of reading a null context, and
    `signIn`'s optional code is typed as optional.
- [x] **Every component in the strict check** (iteration 40, 2026-12-19). `charts.jsx`,
  `backtest.jsx` and `dashboard.jsx` join the strict check (134 errors fixed), so all of
  `src/components/` is strict; a ratchet test now fails if a new component is left out.
  - Charts declare their rows and points; the reliability diagram takes the stats module's
    `calibrationReport` type and falls back to its "too few forecasts" note unless the bins, the
    ECE and the Murphy split are all there.
  - The Backtest panel reads the API's report as `backtestReport`'s return type; the dashboard
    panels take the stored slate (`SlSlate`, as the app passes it; Overview's prop type corrected)
    and read the featured ticket as a built ticket.
  - Shared types: a tracked bet's `placedAt` may be null; `hasModelOn` accepts any match object.
- [x] **The smaller pages in the strict check** (iteration 41, 2026-12-19). Overview, Results,
  Predictions, Insights, Sports, Analytics, Sources and Health join the strict check and the
  floor; 95 errors fixed.
  - `slateKpis` declares every count it returns (`KpiCounts`) with `settled`, `pending` and
    `accuracy` always present, instead of optional fields added after the fact.
  - Each page declares its props with the view and stats types; Health declares the health
    report and the SLO objectives it reads; Analytics reads the calibration reports through
    the charts' `CalibrationReport` type.
  - Settled rows read the result with optional chaining; a slate without `generatedAt` no longer
    gives Health a NaN age.
- [x] **The Accumulators page in the strict check; the App shell typed** (iteration 42,
  2026-12-19). Accumulators joins the strict check and the floor (41 errors fixed): it declares
  its ticket, mixed batch and slate types, and reads optional fields (riskBand, ticketsBuilt, the
  AI note) safely. App.jsx's own 27 strict errors are fixed (assistant status and features
  state, the focused match, router callbacks, the break screen's lazy props), but App can only
  join the strict list once every page it imports does.
  - `main.jsx` needs `@types/react-dom` (not installed) before it can join.
- [x] **The Bet tracker page in the strict check** (iteration 43, 2026-12-19). Tracker joins the
  strict check and the floor (80 errors fixed).
  - It declares a tracked bet as `useTrackedBets` returns it, the accumulator history API's rows,
    the sortable columns and the filter counts; the backup, stake and cash-out forms type their
    events, and a failed restore reads the error safely.
  - It imports `fmtMoney` from `shared/slip.mjs` instead of re-exported from the Builder page,
    so it no longer pulls Builder into the strict check.
  - Shared types: `betsInPeriod` accepts a null placed date; a profit chart point may have no id
    or name.
- [x] **The Accumulator builder page in the strict check** (iteration 44, 2026-12-19). Builder
  joins the strict check and the floor (68 errors fixed).
  - It declares its props with the slip state (`SlipState`), the stored slate and the slates by
    date; a leg row reads its key and sport once, and the later-slate link keeps only days with
    a date.
  - Swapping a leg's selection replaces it only when the chosen option is found, and the compare
    list skips a saved slip that is gone, instead of passing `undefined` on.
- [x] **All of `src/` in the strict check** (iteration 45, 2026-12-19). The Admin page (106 errors
  fixed), the App shell, the entry file and the Responsible gambling page join the strict check
  and the floor; a new ratchet test fails if any file under `src/` is left out.
  - `src/lib/admin.js` declares what each admin endpoint answers (sources, runs, refresh state,
    data quality and objectives, users, assistant settings, tool usage, audit entries), and
    `useLoad` is generic over it.
  - Admin reads errors safely; a source or run with no status shows as unreported, as before.
  - `@types/react-dom` (dev) added for the entry file, which now says why if `#root` is missing.
  - `server/index.mjs`, `server/vercel.mjs`, `api/index.mjs` and `scripts/repack-slates.mjs` join
    too; the Vercel handler's two explicit `any`s became Node's request and response types.
- [x] **The historical-data and model scripts in the strict check** (iteration 46, 2026-12-19).
  The football-data.co.uk loader and the `history:load`, `backtest`, `model:names` and `model:fit`
  scripts join the strict check and the floor (111 errors fixed).
  - The loader declares a parsed row (`FdukRow`) and the fetch it uses; `listFiles` returns its
    files by division; the name report and the model file's division entry have declared types.
  - Each script reads a thrown value safely, and `--sparse` is checked as `prior | abstain`.
  - A backtest log line prints "—" for a missing season or score instead of `undefined` or a
    crash (only possible for a test season with no scored match, which those lines skip).
- [x] **Every remaining script in the strict check: all application code is strict** (iteration
  47, 2026-12-19). `rebuild-accas`, `check-budgets`, `unsettle`, `route-preload`, `rollback-drill`,
  `loop-ship`, `create-admin`, `loop-branch`, `migrate`, `backup-fetch` and `drop-static-data` join
  the strict check and the floor (about 100 errors fixed). A new ratchet test fails if any module
  under `server/`, `scripts/` or `api/` is left out; with the `shared/` and `src/` tests, every
  file the app, API and pipeline run is strict with no explicit `any`.
  - `check-budgets` declares `config/budgets.json`; `route-preload` is typed as a Vite plugin;
    `migrate` declares the key-value calls a migration needs; `unsettle` and `rebuild-accas`
    declare the stored-slate parts they read and change.
  - `rebuild-accas` hands the stored slate to the ticket builder and `materialise` through one
    named cast each (stored JSON: see the item below).
  - Thrown values are read safely everywhere; `create-admin` prints the email it was given if
    the database returns no user.
- [x] **Stored slates are read as the slate model** (iteration 49, 2026-12-19). `getSlate` and
  `getSlates` return the checked slate as `SlSlate` (`scripts/lib/slate.mjs`) instead of parsed
  JSON, so settle, the app, the fetch and the model scripts type-check what they read. The model
  was widened to what the pipeline stores: a match result is the settlement `MatchResult`
  (quarter-line grades, `null` for an ungraded tip), tickets carry `size` and typed legs, mixed
  batches carry their tickets, `modelInfo` has its division and fit date. Matching consumer types
  (`AccMatch`, `StatsResult`, the frontend `MatchResult`, coverage tips, mixed `Batch`) accept
  those values. `server/app.mjs` filters slates with a typed guard. Ratchet test added.
  No behaviour change.
- [x] **Typed `rebuild-accas` and stored summaries** (iteration 54, 2026-12-19).
  `rebuild-accas` now reads the store's checked slate type (`SlSlate`, plus the source names the
  AI summaries print) instead of its own `RSlate`, and its casts to the ticket builder's and the
  stats' slate types are gone: both accept it as it is. The AI summary's leg type makes `backers`
  optional (placeholder tickets have none; only built tickets, which always have them, are
  summarised). The fallback snapshot (`public/data/predictions.json`) is now checked like a
  stored slate, and an unusable one is refused with its problems before anything is written.
  `getSummary` returns a typed `StoredSummary` (`{ rev, at, value }`) and reads anything else as
  none, logged as `stored_summary_invalid`, so the server computes it afresh. Tests in
  `rebuild-accas.test.mjs` and `store.test.mjs`.
- [x] **Config files in the strict check** (iteration 55, 2026-12-19). `vite.config.js`,
  `eslint.config.js`, `playwright.config.mjs` and `playwright.smoke.config.mjs` join
  `tsconfig.strict.json`. The Vite config's 404-page plugin is typed as a Vite `Plugin`, and a
  type-only reference to `vitest/config` lets `defineConfig` accept the `test` block (no runtime
  change). The ratchet test fails if a root `*.config.js|mjs` file is left out.
- [x] **The tests are type-checked** (iteration 56, 2026-12-19). `tsconfig.tests.json` (the
  loose base settings) checks every file in `tests/` and `e2e/` except an `exclude` list of files
  that still have errors, and `npm run typecheck` runs it. A new test file is checked from its
  first commit; the ratchet test fails if the list grows past `MAX_EXCLUDED` (now 87 of 206
  files) or names a file that no longer exists. Fixes on the way, from about 1,260 errors to 725:
  - `@testing-library/user-event` is imported by name (`{ userEvent }`): its default import
    resolved without methods under NodeNext (about 290 errors).
  - `AppStore` (`server/app.mjs`) no longer requires the lock calls: only the cron routes use
    them, and `createApp` now refuses at start-up to mount cron with a store that lacks them.
  - The fixtures (`tests/fixtures.mjs`) declare the fields code adds later (a match's `result`
    and `closing`, a slate's tickets, `mixed` and `ingest`) with the app's own types; UI tests
    get complete React context values from `tests/ui/contexts.js`.
  - The base config adds `DOM.Iterable` (browsers can spread a `NodeList`); the budget type names
    `api.samples`; deliberate bad-input tests say so with `@ts-expect-error`.
- [x] **21 more test files type-checked** (iteration 57, 2026-12-19): 140 of 206 now, 66
  excluded (`MAX_EXCLUDED`), 686 errors left in those. Two app types were incomplete and are
  fixed: `nextDaySlate` (`scripts/lib/exclusions.mjs`) now says it returns today's other fields
  too, and the UI's `Paired` scores type (`src/components/scores.jsx`) has the paired `model` and
  `market` means that `scripts/lib/stats.mjs` sends. Test-side: typed stand-in `fetch` mocks
  (`tests/scripts/net.mjs` and the UI tests), test data in the real shapes (a result with a
  grade and score, tickets with a size, matches with an id; `tests/shared/tracker.test.mjs` no
  longer uses the status `'settled'`, which is not a grade), and `@ts-expect-error` on
  deliberate bad input.
- [x] **26 more test files type-checked** (iteration 58, 2026-12-19): 166 of 206 now, 40
  excluded (`MAX_EXCLUDED`), 585 errors left in those. App types completed on the way (no
  behaviour change): `ProviderReport` (`scripts/lib/providers.mjs`) names the `listed` count and
  `note` that SoccerVital reports, and football-data.org's `FdMatch`
  (`scripts/lib/match-stats.mjs`) has its `id`. Test-side: `partial()` in `tests/fixtures.mjs`
  types deliberately partial test data as whatever the call expects; typed `fetch`, clipboard
  and blob stand-ins; results in the real shape (a grade and a score, not home/away goals). Two
  test-data bugs the check found: a Sports Mole entry was built with `tipsFromProvider` missing
  the team names (its pick would have read "undefined to win"), and a settle test's store had no
  `saveLedgerDay`, so its archive write failed quietly; both fixed.
- [x] **Every test file type-checked** (iteration 59, 2026-12-19): the last 40 files (585
  errors) now pass, so `tsconfig.tests.json` has no `exclude` list and the ratchet test
  (`tests/scripts/strict-types.test.mjs`) fails if one comes back. App types made honest on the
  way, none changing behaviour: `selectionView`/`slipView` (`server/slip-tools.mjs`) and
  `describeMatch` (`server/assistant.mjs`) take `sources` as optional, as their code already
  allowed; `useAssistant`'s `send`/`retry` default their options to `{}` (as `run` already did);
  `linkLabel` takes no link; the Builder's `UpcomingDay` has the `tickets` count `upcomingSummary`
  sends; the auto-updater's store may lack `releaseLock` (it only releases a lock it took), while
  the cron router's store type now names `releaseLock`, which it calls. Test-side: typed
  stand-ins (fetch, chat models, refreshers, timers, Blob, Redis), `slateCtx()`/`authState()` for
  context values, `partial()` for deliberately partial data, the settle tests' stores given the
  `olFixtures` and `saveLedgerDay` the code reads.
- [x] Loose types closed (iteration 60). `forecastScores` returns a typed `ForecastScores`
  (per-forecaster `MeanScore`, `paired`, `excluded`, `calibration`), so the Analytics page and the
  settlement-stats tests read it without casts; the UI's `MeanScore` now allows null scores, as the
  stats send. `runTool` returns `ToolResult`, derived from the tool implementations (every field
  any tool can return, each optional), so the assistant tests call it without an `any` alias.
  `settle.mjs`'s `run` takes a typed `SettleStore` with `saveLedgerDay` optional, as the code
  already treats it.
- [x] No explicit `any` left in the tests (iteration 61). The golden-conversation test types its
  conversation state: slip legs are `SlipLeg`s and the scripted model's memory holds `ToolResult`s.
  The last two `any` casts became an `@ts-expect-error` (a duration the app does not offer) and
  `partial()`. A ratchet in `strict-types.test.mjs` now fails on an explicit `any` in any test or
  e2e file, as it already did for strict app files. Its pattern now also catches `any[]`, `any=`
  and `name: any` (raised in review); that found `buildApp`'s return type (`server/build.mjs`)
  still using `any`, now typed, with `server/index.mjs` checking for a missing app.

## Phase 2: Database, caching and data integrity

- [~] In-process compute cache and CDN `stale-while-revalidate` on public reads
  (`PUBLIC_CACHE`, `server/app.mjs`); Redis store with packed slates.
- [~] Idempotent accumulator import (each item id imported once); optimistic concurrency
  (`ifRev`, 409 `conflict`) on saved accumulators.
- [x] **Stored-slate integrity check on save and read** (iteration 48, 2026-12-19).
  `scripts/lib/stored-slate.mjs` (strictly typed) checks the shape every reader relies on: a
  `slateDate` matching the date it is stored under, a `sports` array whose sports have a key and
  a `matches` array, matches with non-empty `id`, `home` and `away`, and array-valued `tips`,
  `accumulators` and `mixed.batches` where present (at most five problems reported).
  - `saveSlate` refuses a slate that fails the check, before anything is written, so a bad
    build can no longer replace a good day.
  - `getSlate` and `getSlates` treat a stored slate that can't be unpacked or fails the check as
    missing, and log `stored_slate_unreadable` or `stored_slate_invalid` with the date and the
    problems, so one corrupt day no longer breaks the window-wide pages.
  - Tests: `tests/scripts/stored-slate.test.mjs` (including every snapshot in `public/data`)
    and new cases in `tests/scripts/store.test.mjs`.
- [x] **Redis key layout and index audit** (iteration 36, 2026-12-19). Every key family the
  code writes (25) is in a registry in `docs/DATABASE.md` with its type, lifetime and writer;
  the README's table now points to it. `tests/scripts/redis-keys.test.mjs` scans the writers
  (`db.mjs`, `store.mjs`, `migrate.mjs`, the rate-limit prefix, idempotency) and fails on a key
  family the registry lacks or a listed one no code uses.
  - Lookups: matches, odds and predictions are fields of the day's slate document; every read
    goes through the date (legs store theirs), and window-wide figures come from one `MGET` of
    the 31 retained slates, cached in the process and as `summary:*`. No lookup scans keys, so
    no secondary index is missing; one by team or match id across dates would need history
    beyond 31 days or a per-team page first.
  - Defect fixed: `user:{id}:sessions` kept every expired session's hash until sign-out, so an
    account that never signed out grew the set forever. Each new session now drops the expired
    entries (`zRemByScore`, `ZREMRANGEBYSCORE` on Redis). Tests: `db.test.mjs` and the real-Redis
    integration test (run here against Redis 7: 20/20).
- [x] **`Idempotency-Key` for state-changing requests** (iteration 5, 2026-12-18).
  `server/idempotency.mjs` (strictly typed, no Express types needed), after the IETF draft:
  optional header on POST/PATCH under `/api/accumulators`, `/api/conversations` and
  `/api/admin`, mounted after each router's body parser. Records are scoped by user (or client
  IP), method and path, fingerprinted by a SHA-256 of the body, and kept 24 h: a repeat replays
  the stored status and body (`Idempotent-Replayed: true`) without running the handler; a
  different body is 422 `idempotency_key_reused`; an in-flight duplicate is 409
  `idempotency_in_progress` + `Retry-After`; a 5xx or a client that disconnects frees the key.
  Claiming is atomic (`SET NX PX` in Redis, shared across instances, with a memory fallback
  and one warning; a fully failed store serves the request without idempotency). The web client
  (`src/lib/http.js`) sends a key when given one and then retries once on a network failure;
  creating a saved accumulator is keyed by its local id, so a lost answer can't create a
  duplicate. Documented in `docs/API.md#idempotency-keys`. Tests: server, middleware, both
  stores, client retry.
- [x] **Results-feed validation and an explicit precedence rule** (iteration 6, 2026-12-18).
  Every final score, from all seven sources (The Odds API scores, manual overrides,
  football-data.org, TheSportsDB, OpenLigaDB, SoccerVital and Statarea pages), passes through
  `addResult` (`scripts/lib/results.mjs`), which now validates it with `finalScoreProblems`
  (`scripts/lib/feed-validation.mjs`): whole numbers 0–999 (numeric strings accepted), usable
  and distinct team names, a real `YYYY-MM-DD` date. A malformed score is refused, counted and
  logged (`result_rejected`) and never grades a tip. Before this, a later source silently
  overwrote an earlier one (a scraped page could override football-data.org, or even the
  owner's manual override). Now the first source in collection order stands (APIs before
  scraped pages), a manual override replaces any source and is never replaced, and every
  disagreement is counted and logged (`result_conflict` with both scores). `collectResults`
  returns `report.validation`; `settle.mjs` reports the totals and returns them. Documented in
  the README ("Where final scores come from"). Tests: `tests/scripts/results-validation.test.mjs`,
  a corrupt-feed case through `collectResults`.
- [x] **Ingestion validation for every external feed** (iteration 4, 2026-12-18).
  `scripts/lib/feed-validation.mjs` (in the strict type-check) sits between each source's
  parser and the slate merge in `scripts/fetch-predictions.mjs`. Entries with an unusable
  identity are quarantined: team names that are empty, over 80 characters, or contain markup
  or control characters, the same team twice, a kick-off that isn't an ISO instant or is more
  than 400 days from the slate's day, a bad `HH:MM`/`TBD` clock or match date, an impossible
  score, a non-https link or one off the source's own host. Malformed tips (odds outside
  (1, 1000], confidence outside 0–100) and non-probability vectors are pruned from entries that
  are kept, without mutating the parser's objects. The Odds API's raw events are checked
  before `eventToEntry`: impossible bookmaker prices are removed so they can't skew the
  consensus average, and events with unusable teams or start are rejected. Each source's
  report gains `rejected`, `pruned` and `rejectReasons` (first 5), its `count` becomes what
  was accepted, and a source whose every entry failed is an `error`. Every rejection logs a
  structured `feed_entry_rejected` / `feed_entry_pruned` line. The Data sources page adds a
  "N malformed entries left out by validation" note. Kick-off windows are anchored to the
  slate's date, not the wall clock, so back-fills and tests don't expire. Tests:
  `tests/scripts/feed-validation.test.mjs`, a pipeline quarantine case, a provider-row note.

## Phase 3: Prediction engine and domain features

- [~] Model probabilities vs implied odds, EV (`shared/models/evalue.mjs`), calibration
  (`shared/calibration.mjs`), backtesting CLI (`scripts/backtest.mjs`), accuracy analytics page.
- [~] Rate limiting on all `/api` routes, stricter limits on auth and the assistant, shared
  store across instances (`server/rate-store.mjs`).
- [x] **Confidence intervals and clearer +EV (iteration 7).** `shared/value.mjs` (strict-typed):
  implied probability, fair odds, edge, EV, a Student-t mean interval and `valueAt`, which maps
  a probability interval onto an EV interval with a verdict (+EV only when the whole interval
  is above zero). The Odds API ingestion (`eventToEntry`) now publishes `market.intervals`
  (95 % interval across each complete bookmaker's margin-free probabilities),
  `market.intervalBooks` and `market.best` (best price and bookmaker per outcome); slate
  assembly flips both for reversed listings, and frozen forecasts are unchanged. The match
  details gain an EV column (bookmaker and quoted result picks only, never the model's fair
  price) and a best-price table in the market panel: implied vs estimated probability with
  its range, fair odds and EV with a verdict badge. Tests: `tests/shared/value.test.mjs`,
  odds-api and slate-orientation cases, and a breakdown UI test.
- [x] **Confidence intervals on model probabilities** (iteration 53, 2026-12-19). `model:fit`
  now refits each division 100 times on matches resampled with replacement (case resampling,
  seed 1, so a refit is reproducible) and stores each refit's parameters in the model file as
  `bootstrap` (`scripts/lib/models/dc-bootstrap.mjs`; the dynamic challenger is refitted the same
  way when it is adopted). `shared/models/dc-file.mjs` validates it. A forecast's 95 % range per
  outcome is the 2.5th–97.5th percentile over the refits (blended with the market like the point
  value when the model is pooled); fewer than 20 usable refits, or a team missing from them,
  gives no range. `tipValue` uses it for model probabilities, so model EV now gets a range and a
  verdict like market EV, and the match details say how many refits it came from and that it
  measures sampling uncertainty only, not team changes since. `formatModelFile` writes one refit
  per line. Real-data check (E0, 1,290 matches, 2026-12-19): 8.6 s to fit, model file 49.6 KB
  (141 KB without the one-line format), e.g. Arsenal v Chelsea home 0.629 with range
  0.548–0.710; E0's verdict there was `too_few` (150 scored matches of 200 needed), so it would
  not publish yet. Tests: `tests/scripts/dc-bootstrap.test.mjs`, `model-fit.test.mjs`.
  - Decided (2026-12-20, owner asked Claude to choose): the model is the static Dixon–Coles
    fit (`football-dc.json`). In this fit the dynamic challenger was "not adopted" and the 50/50
    blend's verdict was `too_few`. No file is committed yet. A refit on 2026-12-20 (E0 only,
    1,130 matches to 2026-12-14) still says `too_few`: 150 scored matches against the closing
    market, 200 needed. So a committed file would publish nothing, but it would start the
    14-day staleness check in `/api/health` and the ops table. The gate's 200 is not lowered.
    Ship the file when a weekly owner refit (OPERATIONS.md "Weekly model refit": owner runs
    `history:load` on their machine; Claude does not fetch football-data.co.uk) gives any
    division a `model` verdict. Rough timing: E0's held-out season adds about 10 scored
    matches a round, so about five more rounds, around mid-to-late January 2027. Loading the
    other default divisions (E1, SP1, D1, I1, F1 …) could qualify one sooner.
  - [x] Debt closed (iteration 66): the dynamic challenger's bootstrap resampled matches that a
    sequential filter reads one by one, so repeated or missing matches became repeated or
    missing updates. Where the dynamic fit is adopted, its refits now use a parametric
    bootstrap (`simulateScores`, `scripts/lib/models/dc-dynamic.mjs`). Every fitted fixture is
    kept once, in kickoff order, and its score is drawn as independent Poisson goals from the
    fitted globals and the strengths filtered on the scores drawn so far. Then the dynamic fit
    is refitted. The file's `bootstrap.method` names which kind it is. `bootstrapFits` takes
    a `resample` function, with case resampling the default for the static fit.
    - Limit: the draw leaves out the low-score correction (ρ), so simulated 0-0, 1-0, 0-1 and
      1-1 scores follow plain Poisson; its effect on the ranges is not measured.
  - [x] Debt closed (iteration 65): the `model:fit` tests took about 12 s (6.6 s before the
    refits). `run` takes `draws` (default `BOOTSTRAP_DRAWS`, 100), so tests that do not check
    the bootstrap pass 0 and the one that does uses 25, with the default asserted. Now about
    8 s; the rest is the backtest itself.
- [x] **+EV on the match list and an EV filter** (iteration 35, 2026-12-18). `bestValue`
  (`shared/value.mjs`) gives a match's highest-EV outcome that is +EV across its whole 95 %
  interval at the best bookmaker price, against the margin-free market consensus; a model
  probability or a range spanning zero gives none. `enrichSlate` stores it as `match.value`;
  the row shows a +EV badge naming the outcome, price, bookmaker and EV (in words for screen
  readers), and the filter `value=positive` ("Expected value: +EV at the best price") keeps only
  those matches, from the address too. The main JS gzip budget went 117,000 -> 118,500 B for it
  (BUILD_STATUS.md). Tests: `tests/shared/value.test.mjs`, `tests/ui/lib.test.js`,
  `tests/ui/components.test.jsx`.
- [ ] Watch the +EV marker on live slates: how many matches it marks a day, and whether marked
  prices beat the closing line (needs the closing-line item below).
- [x] **Backtesting dashboard (iteration 8).** Audit: the Analytics page had 7/14/31-day
  periods and hit rates by provider, sport and market, but no league, market, provider or
  date-range filter and no yield. `scripts/lib/track-record.mjs` flattens the retained slates
  into a ledger of graded predictions (counted like the prediction-level stats: each fixture
  once, each source / market / pick once per match, retired picks never) and reports hit rate
  (Wilson 95 %) and flat-stake yield (one unit per pick with a bookmaker or quoted price; a
  95 % Student-t interval over the per-pick returns) overall, by provider, market, league and
  sport, with a running profit per day. `GET /api/backtest` serves it with validated filters
  (RFC 7807 400s), the ledger and each filter combination cached in the bounded in-process
  cache. The Analytics page gains a Backtest panel: sport, league, market, provider and
  from/to filters kept in the URL (`bt_*`), headline figures, a running-profit line with an
  accessible data table, and breakdown tables. Tests: ledger and report, query validation,
  the route, and the dashboard.
- [x] **Graded-prediction archive: a track record beyond 31 days** (iteration 50, 2026-12-19).
  Each settle run (`scripts/settle.mjs` `archiveLedger`, also in the in-process refresh) writes
  every loaded day's ledger rows to `archive:ledger:{date}` (Brotli-packed, no TTL) with an
  index `archive:ledger:dates` (`store.mjs` `saveLedgerDay` / `getLedgerArchive`); a day with no
  graded rows is cleared, a listed day whose slate has expired is left alone, and a failure is
  logged without failing settlement. While a day is retained it is rewritten; after, it stays
  as last graded. Ledger rows now carry the fixture's identity (`shared/identity.mjs`), and
  `withArchive` adds archived days before the oldest retained date to the window's rows,
  skipping a fixture already counted on an archived day and any row that fails `isLedgerRow`.
  `/api/backtest` reports `history` (`archive` ok / none / unavailable, `archivedDays`,
  `windowFrom`); an unreadable archive leaves the window alone. The dashboard states the span.
  Size: 421 graded predictions (10 Dec 2026 snapshot) pack to about 4.5 KB, roughly 2 MB a
  year. Key registry in `docs/DATABASE.md`. Tests: ledger, store, settle, route and dashboard.
- [ ] The archive starts with the first settle run after deploy: days that left the window
  before then are not in Redis. The Blob backups keep 30 daily dumps (`server/backup.mjs`), so
  the oldest holds slates up to about 60 days back: seeding the archive from it once would add
  about 30 days. Not yet run against the live Redis.
- [x] **Closing-line value in the backtest** (iteration 51, 2026-12-19). `shared/closing.mjs`
  (strict): every fetch keeps on each match, as `closing`, the latest market snapshot whose
  time is before the stated kick-off (margin-free probabilities and best prices; never odds
  taken after the start, never model probabilities). `carryForward` keeps it across runs and
  `stampClosing` moves it to a newer pre-kick-off snapshot. CLV of a priced result pick
  (bookmaker or quoted price) = price × closing probability of its outcome − 1. Ledger rows
  carry `clv` (rows archived before this have none and still count); the report gives `clvN`,
  mean `clv` and `beatClose` overall and per group, and the dashboard shows a Closing line
  figure and column. Tests: `tests/shared/closing.test.mjs`, ledger, report and dashboard.
- [x] **Closing-line value for over/under picks** (iteration 52, 2026-12-19). The closing
  snapshot also keeps the match's totals line with its margin-free over/under probabilities
  (`closing.totals`, football: the odds feed's Over/Under market). An over/under pick on the
  match total (`totalsPick`, read as `settleTip` reads it; a team's own total and BTTS are
  not) gets CLV when its line equals the closing line; another line gets none. Tests in
  `tests/shared/closing.test.mjs`.
- [ ] Closing-line value covers result picks and over/under picks on the closing totals line;
  handicaps, other totals lines and other markets need their own closing prices, and totals
  are read for football only. Matches settled before iteration 51 have no
  closing snapshot. The cut-off is the odds API's `commence_time`: a delayed start only drops
  some late pre-match odds, but a match that starts before its listed time could let a few
  minutes of in-play odds count as the close.
- [x] **Bot protection (iteration 9).** Audit: only a per-minute limit per IP (120) guarded
  the public reads, enough for a scraper to take the whole retained history in a few bursts.
  `server/bot-guard.mjs` (strict-typed) adds, on the public prediction reads only (`/api/slate`,
  `/api/dates`, `/api/sports`, `/api/stats`, `/api/backtest`, `/api/accumulators/history`):
  a client-shape check (no User-Agent, or an HTTP automation library or CLI tool: 403
  `automated_client` problem) and a 10-second burst limit per IP (`BOT_BURST_LIMIT`, default
  40; 429, counted in the shared Redis rate-limit store). Browsers, headless ones included,
  pass; health, liveness, metrics, cron, auth and signed-in routes are never checked.
  `BOT_GUARD=block|log|off` (production default `block`, a warning when off); refusals are
  logged (`bot_refused`, no IP) and counted (`bp_bot_refusals_total{reason}`).
- [ ] Bot protection beyond self-identified clients: a client that copies a browser
  User-Agent only meets the burst limit. A proof-of-work or managed challenge (e.g. Vercel
  BotID / Turnstile) on the public reads, if `bp_bot_refusals_total` and traffic show the need.

- [x] **bettingexpert tipsters as an expert source (`bet`), user request 2026-12-18.**
  `scripts/lib/bettingexpert-tips.mjs` (strict-typed): the fixture lists already read give each
  match's tip count; the match pages of listed fixtures with tips (up to 40 a run, busiest
  first, 4 at a time) give the community tips. Each tip's market is written in the app's
  vocabulary (result, totals by sport unit, BTTS, Asian handicap "<team> <line>", European
  handicap, draw no bet, double chance), any other market is kept as "Other (<code>)"; one pick
  per market (majority, a tie keeps none) at the median quoted price, the note naming the
  tipsters and their yield. Entries pass feed validation and join their fixture's extras beside
  the other sources. Registered in `shared/sources.mjs`, the slate's source list and the Data
  Sources page; reported per run as `bet`. Live check 2026-12-18: 9 of 10 pages gave picks
  across 7 markets.

- [x] **Grading handicap, draw-no-bet and double-chance tips (user request 2026-12-18).**
  `gradeTip` (`shared/predictions.mjs`) grades every tip for the ledger: `settleTip`'s markets,
  plus Asian handicap (any line up to ±100, split notation, loose team names; quarter lines via
  the score-matrix settler give `half-won` / `half-lost`), European handicap (three-way), draw no
  bet, double chance (names or 1X/X2/12) and quarter-line totals. `gradeTips` uses it, so new
  settlements store half grades in `tipResults`. The backtest prices half grades exactly
  (± half the stake) and counts them by side in the hit rate; the prediction statistics count
  them as won / lost; a ticket leg on a quarter line is still graded whole from the score.
  Handicaps are their own market groups. Matches settled earlier keep their grades.

## Phase 4: Security, auth and compliance

- [~] Sessions with secure cookies, CSRF header guard, admin role, optional/required admin MFA.
- [~] Security headers via helmet (CSP, HSTS, frame-ancestors) + Permissions-Policy; CORS
  restricted to GET with configurable origins.
- [~] Age gate (`AgeGate.jsx`), responsible-gambling page with help lines and self-exclusion
  schemes.
- [>] **Tiered RBAC (Free vs Pro): deferred to the final phase** (owner decision, 2026-12-18).
  Until then the roles stay user and admin, enforced server-side. See "Final phase" below.
- [x] **Self-exclusion (iteration 10).** `shared/self-exclusion.mjs` (strict-typed): periods
  24 h, 7 d, 30 d, 6 m, 1 y; a new choice can only lengthen a running break. `POST
  /api/auth/self-exclusion` (`{ period, confirm: true }`, account rate limit, logged as
  `self_exclusion_set`) stores `excludedUntil` / `excludedAt` on the user (validated in
  `db.updateUser`). Enforcement is server-side in `server/app.mjs`: while the break runs every
  `/api` route except `/api/auth/*`, health, liveness and metrics answers the account 403
  `self_excluded` (`no-store`), and administrators keep `/api/admin` so the service can still
  be run. The account view carries `excludedUntil`; the app shows a break screen (end date,
  support links, sign out) on every page but the responsible-gambling page, hides the
  assistant, and account settings gain a "Take a break" form with a confirmation. Tests: the
  period logic, the route and enforcement, the database field, and the UI.
  Bundle: the main chunk had reached its 117 kB gzip budget, so the break screen and the form
  load on demand, and the iteration-7 EV figures moved to `src/components/value.jsx`, loaded
  with the first opened match details.
- [x] **A break holds on the browser after sign-out** (iteration 62; owner decision
  2026-12-20). `server/auth.mjs` sets `bp_break` (HttpOnly, SameSite=Lax, Secure in production,
  expiring with the break) when an account starts a break, signs in during one, or is seen on a
  browser without it; sign-out and account deletion leave it. `deviceExclusion` reads it,
  ignoring an ended, unreadable or over-a-year value. The enforcement in `server/app.mjs` checks
  the account's break, then the browser's, so signed out the same routes answer 403
  `self_excluded`. `/api/auth/session` adds `breakUntil`, and the app shows the break screen
  signed out ("closed on this browser"), with no sign-out button. Signing out during a break
  keeps the screen. Tests: server cookie life cycle and enforcement, `deviceExclusion`, and the
  UI signed in, after sign-out and signed out.
  - Limits, by design: the cookie binds one browser, so another browser, a private window or
    cleared cookies show the public site. Another account signed in on that browser is also
    refused until the break ends. (The static `/data/*.json` files are no longer deployed to
    Vercel, V-7; the API answers its CDN caches are covered since iteration 164.)
  - [x] Sign-up with the same email during a break is refused (iteration 64; owner decision
    2026-12-20). Deleting an account (or changing its email) during a break keeps
    `exclusion:email:{sha256}` with the break's end, expiring with it (`scripts/lib/db.mjs`
    `exclusionKey` / `emailExclusion`, written in the same transaction as the deletion).
    `createUser` refuses the address, and `/api/auth/register` answers 409
    `email_unavailable`, naming no break or date. Only the hash is stored; it is guessable for a
    known address, so it is kept no longer than the break (docs/SECURITY.md). Tests: the route,
    the hashed key and its expiry, no record without a break, and a change of email.
  - [x] Debt closed (iteration 63): the main chunk was within a few bytes of its 118,500 B
    gzip budget (this change first went 18 B over and was trimmed). Iteration 63 split it, see
    below.
- [x] **Main chunk split** (iteration 63). The main chunk went from 118,48x B to 115,48x B gzip
  (356.4 to 347.8 kB raw), about 3 kB under the budget, which is unchanged.
  - `assistantStatus`, the only part of `src/lib/assistant.js` the app needs at start-up, moved to
    `src/lib/assistantStatus.js`, so the assistant client (about 2.2 kB gzip) loads with its panel.
    `assistant.js` re-exports it for existing imports.
  - The command palette (1.6 kB gzip) loads the first time it opens, through `lazyPage`. It is
    preloaded when the browser is idle, so the first Ctrl/⌘ K does not wait. The shortcut hook
    stays in the main chunk.
  - Tests wait for the palette dialog. The e2e accessibility spec (29 tests, palette included)
    passes against a real browser.
  - Next candidates if room is needed again: `src/components/charts.jsx` (22.5 kB raw), drawn on
    the overview at first paint, so splitting it needs a placeholder of the same size.
- [x] **Admin view of self-excluded accounts** (iteration 34, 2026-12-18). The admin user list
  (`GET /api/admin/users`) gives each account's `excludedUntil`: the end of its running break,
  else `null` (an ended break reads as none; when and why it was set are not sent). The Users
  panel shows "On a break until …" in the status column and counts the accounts on a break.
  Nothing lifts a break: `PATCH /api/admin/users/:id` ignores `excludedUntil`, and a patch
  naming only it is refused. Tests: `tests/server/admin.test.mjs` (ADM-06b) and the admin UI test.

## Phase 5: Performance, testing and observability

- [~] Unit tests for odds, EV and settlement math; supertest integration tests for API routes;
  Playwright e2e and a11y; coverage gate in `npm run verify`.
- [~] Lazy-loaded pages (`src/lib/lazyPage.js`), skeleton states, bundle budget
  (`scripts/check-budgets.mjs`).
- [~] `/api/health` (Redis + SLOs), `/api/live`, Prometheus `/api/metrics`, CI workflow.
- [x] **Core Web Vitals audit (iteration 11, 2026-12-18).** Measured every page from the
  production build with Playwright (Pixel 7, CPU slowed 4×, ~1.6 Mbps / 150 ms network).
  Before: layout shift (CLS) up to 0.18 on Predictions, 0.11–0.16 on Sports, 0.12 on Health,
  0.06–0.14 on the Overview; lazily loaded pages painted their largest element (LCP) at
  2.2–2.55 s. Causes and fixes:
  - *Web-font swap* reflowed text: metric-matched fallback faces (`Barlow Fallback`,
    `Barlow Semi Condensed Fallback`: Arial with `size-adjust` and ascent/descent overrides)
    so the swap barely moves text. A font preload was tried and dropped: it delayed first
    paint by ~350 ms.
  - *Lazy page chunks* started downloading only after the main script ran:
    `scripts/lib/route-preload.mjs`, a Vite plugin that emits a small same-origin script
    adding `<link rel=modulepreload>` for the opened page's chunk and its imports.
  - *Content that appeared late*: the Predictions day switch wrapped at ~412 px (fixed height
    and fixed-width counts); the assistant tile is held hidden until the feature flag is known;
    page-level skeletons take the full viewport height; the Results chart and its note keep
    their size while statistics load; Health holds the Settlement and Backup rows ("Checking…")
    during the first check; the main area is at least one viewport tall so the footer never
    starts on screen.
  After: CLS ≤ 0.04 on every page (Overview 0.004, Predictions 0.007, Sports 0.018, Health
  0.019, Analytics 0.015–0.036); LCP Overview ~1.5 s, Analytics ~1.9 s, Results ~1.6 s, the
  others ≤ 1.6 s except Builder (2.4 s, still "good"). FCP ~1.3 s. Main bundle unchanged
  within its budget. Tests: `tests/scripts/route-preload.test.mjs`, placeholder cases in the
  dashboard, Health and Results UI tests.

## Final phase: Free vs Pro tiers (after the app is fully operational)

Deferred by the owner on 2026-12-18: build this last, once Phases 1–5 are done and the app is
running fully in production. Not out of scope; not to be started early.

- [ ] Plan model and entitlements: a `plan` (free / pro) on the user, separate from the
  `role` (user / admin), checked server-side on every gated route (403 with an
  `upgrade_required` problem type), never only in the UI.
- [ ] Decide what Pro unlocks (candidates from `ROADMAP.md` §6: advanced stats, model
  confidence intervals, longer track record, backtest exports, API access). Free keeps the
  responsible-gambling features and the honest track record.
- [ ] Billing via a payment provider (subscriptions, webhooks with signature checks and
  idempotency, plan changes and cancellation, tax), after legal review
  (`docs/ENTERPRISE_ROADMAP.md`, P3 "Subscription tier").
- [ ] Responsible gambling and paid plans: self-exclusion also pauses billing or blocks
  upgrades; no upsell to an excluded account; no urgency or loss-chasing prompts.
- [ ] Tests for each gated route on both plans, the webhook flow, and the UI states.

## Technical debt found

- CLI entry scripts (`scripts/*.mjs`) still print free text with `console.*` (allowed by the
  lint rule on purpose); when they run in-process on Vercel their library calls are already
  structured, but their own summary lines are not.
- [x] Done (iteration 74, 2026-12-22) for the two steps that run inside the API on Vercel,
  `scripts/fetch-predictions.mjs` and `scripts/settle.mjs`: their lines go through
  `scripts/lib/step-log.mjs` `stepLog(step)`, which keeps the console-like `log`/`warn`/`error`
  calls (text first) and writes one shared-logger line each: `msg` is the text without its
  "[step] " tag, `step` the step (a line tagged "[model]" or "[acca-ai]" keeps that tag), plus
  fields on the summary lines (fetch: date, sports, matches, tips, tomorrowMatches, per-sport
  fixtures, statistics coverage, tickets, job status, save errors; settle: settled, backfilled,
  days, finals, scores per result source, rejected, conflicts, sourceErrors, job status).
  `shared/logger.mjs` `logFormat`: an unset LOG_FORMAT is `pretty` when stdout is a TTY (a
  script run by hand) and JSON everywhere else; the Docker image pins `LOG_FORMAT=json`. The
  fatal line of each CLI entry stays `console.error` (the process is exiting). The operator
  scripts (create-admin, redis-dump, loop-*, rollback-drill, ...) run only in a terminal and
  keep plain `console` output.
- The settle cron job record (`cron:settle`) doesn't carry the validation totals yet; they
  are in the logs and the run's return value. Add them to the job meta for the admin console.
- [x] Done (iteration 72, 2026-12-22): every settle run records its own `settle` job, as a
  fetch does, so the totals reach the admin console however the run was started (cron, Refresh
  now, the automatic updater, the CLI; spawned or in process on Vercel). `scripts/settle.mjs`
  `run({ db })`: the job opens before the run and closes with `meta` { settled, backfilled,
  days, finals, sources (scores per result source, SoccerVital and Statarea included),
  validation { rejected, conflicts, reasons (first 5) }, sourceErrors, archivedDays }. Status
  `ok`, `partial` when a result source failed (its errors in `error`), `error` when the run
  threw (still rethrown). No database: the run settles unrecorded (logged). `db` defaults to the
  database only with the default store, so a run on a test store opens no connection; the
  in-process step passes it. The console's run detail shows the totals, the scores by source,
  the validation counts and reasons. `cron:settle` is unchanged (the settlement objective reads
  it). Tests: `tests/scripts/settle-job.test.mjs` (on a real `createDb`) and an admin UI test.
- [x] Done (iteration 68, 2026-12-20): browser crashes reach the server log.
  `POST /api/client-errors` (`server/client-errors.mjs`): 10 a minute per client, 16 kB, the CSRF
  header, known fields only, cut to size, URLs without query strings or fragments and `page` as
  a path. Each report is one `client_error` line (a warning for `chunk`, a page's code missing
  after a deploy) and `bp_client_errors_total{kind}`; open during a self-exclusion break. The
  app (`src/lib/clientErrors.js`) reports what the error boundary catches (`render` / `chunk`,
  with the component stack) and uncaught errors and rejections (`error` / `rejection`, from
  `main.jsx`). Each distinct error goes once, at most 5 a page load, never retried or thrown;
  `release` is the main script's file name, so a report names its deploy.
  - Follow-up: an alert on `bp_client_errors_total` once production shows its normal rate.
- `ENTERPRISE_PROGRESS.md` overlaps older state files (`BUILD_STATUS.md`, `ROADMAP.md`,
  `docs/ralph/BACKLOG.md`); consolidate when the loop finishes.
- [x] Done (iteration 75, 2026-12-22): "Open items: the single register" at the top of this
  file lists every open item from `BUILD_STATUS.md`, `ROADMAP.md`, `docs/ralph/*`,
  `docs/TECHNICAL_DEBT.md`, `docs/ENTERPRISE_ROADMAP.md` and this file, each checked against
  the code; items found already done are listed as closed rather than carried over. The older
  files keep their content (history, and the IDs code comments cite) under a header that says
  what they are now and points here. Instructions that said to record status in
  `BUILD_STATUS.md` (TEST.md, `config/budgets.json`, the earlier loop prompts) point here.
- [x] **AI summaries for mixed tickets (B-13, iteration 76, 2026-12-22).** Mixed tickets (I-21)
  got none, so they read as unfinished beside the day's. `scripts/fetch-predictions.mjs`
  `summariseMixed` summarises a batch when it is posted (on Vercel its tickets are marked
  pending), and fills in a batch whose run failed or was left pending on a later run that may
  call the AI. `fillSummaries` now works over groups: the day's tickets first, then each open
  batch, within one time budget; the allowance and spent-tries checks cover every group. Each
  batch keeps its own record (`batch.ai`), so the page's pending note reads the batch's. Limit:
  ticket 1 of the `ACCA_MIXED_AI_MAX` smallest sizes (default 4, `MIXED_AI_MAX`): up to 6
  batches a day makes at most 24 requests beside the day's 11, inside the free model's 50 a day
  that the assistant shares. The prompt (`accaPrompt`) gives each leg its day and says the
  ticket spans them. Batches posted before have no record and are left alone; the page says
  they were posted before mixed summaries. Tests: `tests/scripts/mixed-summaries.test.mjs`
  and the Accumulators page.
  - Debt: the 24-a-day ceiling assumes every batch is summarised in full; if the assistant's
    use grows, the day's tickets and the batches compete for the same 50. The summaries step
    does the day's first, so those keep priority.
- [x] **The API's legacy error members dropped (iteration 77, 2026-12-22).** `server/problem.mjs`
  `toProblem` no longer repeats the route's code as `error` and its text as `message`; they are
  only in `type` and `detail`. Other extension members (`field`, `current`, `until`, ...) stay.
  A check before the change found one reader iteration 73 had missed: `src/lib/auth.js` read
  `data.error` and `data.message` directly, so every sign-in and account error would have shown
  the generic text. It now uses `readProblem`. No script, e2e test or smoke check read them.
  The client keeps the fallback to `error`/`message` (a proxy or a cached body). The server
  tests that read `body.error` or `body.message` assert on `type` (`problemType(code)`) and
  `detail` instead, including three `.not.toBe` checks that would otherwise have passed
  whatever the server sent. `docs/API.md` says what changed for a client that reads `error`.
  Test: `tests/ui/auth-errors.test.js` (fails on the old `auth.js`).
- [x] **The Builder draws before the slate arrives (iteration 78, 2026-12-22).** Measured first
  on the vitals profile (375 px, 4x CPU, 150 ms latency, 1.6 Mbps): the Builder's chunk is
  already preloaded and its heading (the app shell) paints at about 1.43 s, but its largest
  paint, the slip's notice, came at about 1.85 s. The App showed a skeleton instead of the page
  until the whole slate had downloaded and parsed, although only the picker needs it. A route
  flag `slateLater` (src/App.jsx) renders such a page with `slate: null` while the slate loads;
  the Builder draws the slip, its notice and the saved list at once and holds the picker's place
  with a skeleton. With no slate yet it asks `useSlates` for no dates, so today's slate is not
  fetched twice. The notice now paints at about 1.56 s (three runs), and the Builder's CLS stays
  0.007. A slate that fails to load still shows the error state. Tests: the App holds
  `/api/slate` back and finds the slip drawn and the picker waiting; the Builder with no slate
  fetches nothing. Both fail on the old code. The earlier idea of inlining the slate summary in
  the HTML was not needed.
- [x] **Project skills (owner request, 2026-12-22).** `.claude/skills/` gains seven BetPredict
  skills, indexed in `.claude/skills/README.md`: `betpredict-iteration` (the loop),
  `betpredict-ship-pr`, `betpredict-verify` (with the local Playwright wrapper for the
  preinstalled Chromium), `betpredict-web-vitals` (with the LCP probe used in iteration 78),
  `betpredict-settlement`, `betpredict-data-rules` and `betpredict-full-review`. The owner asked
  that skills always be kept current: an iteration that sets up a new repeatable workflow adds
  or updates its skill in the same change (step 6 of `betpredict-iteration`).
- [x] **Full review with research agents (owner request, 2026-12-22).** Four background agents
  wrote `docs/research/2026-12-22-{CODE_REVIEW,UX_REVIEW,PRODUCT_FEATURES,GO_LIVE_COMPLIANCE}.md`;
  the code review's reproduction scripts are kept in `docs/research/2026-12-22-code-review-repro/`
  (all four reproduce). The confirmed findings head the register ("From the full review").
  Network limits: most primary sources (regulators, product sites, source terms) were refused
  by this environment's proxy, so the compliance and product files mark search-only claims; each
  lists the hosts to allow for a re-check. bettingexpert's terms (§12) were read directly.
- [x] **Restricted sources off by default (iteration 79, 2026-12-22).** Go-live blocker from the
  compliance review: bettingexpert's terms (§12, read) prohibit all scraping, SoccerVital's
  forbid reproducing any portion of the service, SportsMole's allow personal, non-commercial
  use only. `shared/sources.mjs` marks bettingexpert (fixtures), `bet` (its tipsters), `sv` and
  `sm` as `use: 'restricted'` with the terms quoted; `sourceGate` returns `restricted` for them
  unless `termsPolicy(env)` is `personal` (`SOURCE_TERMS=personal`, the owner's earlier
  private-site choice) or `SOURCES_PERMITTED` lists the id after written permission. The
  default is `enforce` everywhere but the test runner, so a deployment that sets nothing keeps
  to the terms. Settlement obeys the same gate: no SoccerVital match pages, no SportsMole
  pages for competition names. The Sources page shows "Off: terms of use". Tests (fail on the
  old code): the registry gate and policy, a fetch run contacting none of the three hosts and
  recording `restricted` (and one permitted source coming back), and settlement reading no
  SoccerVital page. Effect on the live site once deployed: the slate loses bettingexpert's
  fixture lists and tipsters, SoccerVital and SportsMole; with no `THE_ODDS_API_KEY` set in
  production, fixtures then come only from Statarea, Sportskeeda and the curated set. New debt
  (register, decisions): a permitted fixture source to replace bettingexpert.
- [x] **Second-factor guesses limited per account (iteration 80, 2026-12-22).** Code review F8:
  the sign-in limiter counts per address and email, so many addresses could keep guessing one
  account's 6-digit code once its password was known. `scripts/lib/db.mjs` keeps a sliding
  window of wrong codes per account (`user:{id}:mfafail`, removed with the account);
  `useSecondFactor` in `server/auth.mjs` refuses every code, without checking it, once ten
  have failed within an hour (`mfaFailLimit`, `mfaFailWindowMs`), answering 429 `mfa_locked`
  on sign-in, turning two-step off and renewing recovery codes. A right code clears the count.
  Trade-off, in `docs/SECURITY.md`: someone with the password can keep the owner out for up to
  an hour. Tests (fail on the old code): ten wrong codes from ten addresses lock the account,
  the right code and a recovery code are then refused, the signed-in routes are locked too,
  and an hour later the recovery code works; a right code clears the count and deleting the
  account removes it.
- [x] **A second-factor code is spent once, even at the same moment (iteration 81, 2026-12-22).**
  Code review F12: the TOTP step (`lastStep`) and the recovery list are read, checked and
  written in separate steps, so two sign-ins at once with one code could both pass. `spendSecondFactor`
  in `server/auth.mjs` now claims the code with `db.claimMfaUse` (Redis `SET NX` on
  `mfa:used:{user}:t:{step}` for 3 minutes, longer than a code's 90 s validity, or
  `mfa:used:{user}:r:{hash}` for a day) before writing the record; the loser is refused as a
  wrong code. Test (fails on the old code): two simultaneous sign-ins with the same code, and with
  the same recovery code, give one session each time, and seven recovery codes remain.
- [x] **Fetch time limit covers the whole body, with a size cap (iteration 82, 2026-12-22).**
  Code review F5: `fetchWithRetry` cleared its timer once the headers arrived, so a site that
  dripped its body in byte by byte held a fetch or settle run for as long as it liked, and there
  was no limit on size. `scripts/lib/http.mjs` now reads the body inside the timer
  (`fetchWithRetry(url, opts, read)`; a race on the abort signal covers readers that ignore it)
  and through `readCapped`, which refuses more than `maxBytes` (default `MAX_BODY_BYTES`, 8 MB;
  the largest page read is about 1 MB) by `Content-Length` or while streaming, as a 413 that is
  not retried. A slow body counts as a timeout and is retried like one. `getHtml` and `getJson`
  use it; The Odds API and football-data.org clients already read their bodies inside their
  timers. Tests against a real local server (the first two fail on the old code): a dripping
  body is cut at 300 ms and retried once; an oversized body, declared or chunked, is refused
  without a retry; malformed JSON is not retried.
- [x] **A settle run has a deadline (iteration 83, 2026-12-22).** Code review F6: nothing bounded a
  run, and TheSportsDB alone was asked one retained day at a time (about 30 s a day when slow, 31
  days), so on Vercel the function was killed at 300 s before it saved, archived or closed its
  job, every run while a source was slow. `scripts/settle.mjs` now stops asking sources after
  `SETTLE_DEADLINE_MS` (240 s, room for one more call and the writes): `collectResults` gets an
  `expired()` check and skips football-data.org, the remaining TheSportsDB days and OpenLigaDB
  once it is true, naming them in `report.skipped`; the SoccerVital and SportsMole page loops
  use `deadlineBudget`, a budget that reads as spent after the deadline and records whether
  that cut a loop short (the loops now check the budget only for a match that has a page, so
  this is not reported falsely); Statarea's pages are skipped. The run then grades with what it
  has, saves, archives and closes its job as `partial` ("deadline reached: skipped …",
  `meta.deadlineHit`, `meta.skipped`). TheSportsDB days are fetched four at a time
  (`TSDB_CONCURRENCY`), the answers read in date order. Tests (fail on the old code): a run
  whose clock passes the deadline grades, saves and records a partial job; the budget; four
  requests at a time in date order; no request after the deadline.
- [x] **Every refresh path takes the shared lock (iteration 84, 2026-12-22).** Code review F9:
  only the automatic updater and the cron routes took `lock:refresh`; the admin "Refresh now"
  and `scripts/daily-update.sh` did not, so with two API processes, or the host cron beside the
  API's updater, two runs each saved the same slate whole and the later write dropped the
  other's results or tips. `server/admin.mjs` POST `/refresh` now takes the lock (wired in
  `server/app.mjs` from the store, `REFRESH_LOCK_TTL_MS`, 30 min), answers 409
  `refresh_locked` while another process holds it, and releases it when the run's `done`
  settles. `scripts/with-refresh-lock.mjs` runs a command under the lock, waiting
  `REFRESH_LOCK_WAIT_MIN` minutes (default 20) and then exiting 75 without running;
  `daily-update.sh` runs fetch and settle through it. Tests (the admin one fails on the old
  code): refusal while held, the lock held for the run and released after it; the wrapper's
  run, wait, give-up and release-on-error paths.
- [x] **A score settles only the game it belongs to (iteration 85, 2026-12-23).** Code review F1
  (P1): the results map was keyed by team names alone, so a pending match took any score of
  the same pairing in the window (a cup tie's first leg a week earlier, an NBA playoff game two
  days earlier), even before kick-off, and the grade was permanent. Now: each stored score
  keeps its date (`ResultScore.date`); `lookup` takes an exact-name hit only when its date is
  within a day of the match's day (`matchDay`: kick-off date, else its own date, else the
  slate's), and the dated list is searched over the same three days; `addResult` treats the
  same pairing on dates more than a day apart as another game (its row joins the list, no
  conflict counted); `settleSlate` grades no match that has not kicked off (`notStarted`: a
  future kick-off, or a match day after today when none is stated). Undated manual overrides
  still fit any day. The review's reproduction (`docs/research/2026-12-22-code-review-repro/lookup.mjs`)
  now settles nothing. Tests (`tests/scripts/settle-dates.test.mjs`, all fail on the old code):
  the first-leg scenario, two dates of one pairing, the day-either-side tolerance and
  overrides, the kick-off guard, the match day. Matches settled wrongly before this stay as
  they are (settled headlines are never re-graded); `npm run unsettle` can reopen a known one.
- [x] **A market is graded only when the final score can settle it (iteration 86, 2026-12-23).**
  Code review F2 (P1): grading matched markets by loose words, so "Half Time Result: Draw" was
  lost at 2-1 full time, "1st half goals: Over 0.5" won at 0-1, "Total Corners: Over 9.5" and
  "Total cards" were graded on goals, "Arsenal total goals" as the match total, and "Draw or
  Arsenal" as a draw. Now `unsettleable(tip, home, away)` in `shared/predictions.mjs` names why
  a score cannot settle a tip: 'part' (half, 1st/2nd, quarter, period, inning, minutes, HT),
  'count' (corners, cards, bookings, shots, fouls and other counts), or 'team' (one team's
  total, in the market or before the line in the pick). `gradeTip`, `settleTip` (so tickets and
  tracked slips too) and `isGradable` (slip options, ticket legs) treat those as void. A result
  pick with "or" is graded as a double chance. Sports Mole's `extractTipLines` turns only a bare
  goals market into Total Goals, so "First half goals" and "Arsenal goals" keep their words.
  The stored snapshot (538 tips) has 6 such tips, all already void (Sportskeeda yes/no corners
  and cards). Tests (`tests/shared/market-scope.test.mjs`, 15 of 21 fail on the old code): each
  case of the review's reproduction, the markets still graded, the double chance, the Sports
  Mole lines. Debt: tips settled wrongly before stay as they are (settled headlines are never
  re-graded); per-half and per-team scores are not collected, so these markets stay void rather
  than graded.
- [x] **Slips grade a leg as the ledger grades the same tip (iteration 87, 2026-12-23).** Code
  review F3 (P1): `gradeSlipLeg` (`shared/slip.mjs`) sent every market but double chance, draw
  no bet, Asian handicap and correct score to `settleTip`, which knows no half grades, so "Over
  2.75" at 2-1 paid 19.00 on 10.00 at 1.90 where a bookmaker pays 14.50, and a European
  handicap was void. It now calls `gradeTip`; `legFactor` and `settleSlip` already paid half
  grades. Tests (`tests/shared/slip.test.mjs`, three fail on the old code): quarter totals, the
  14.50 return, European handicaps. Unchanged by design: BetPredict's own tickets pay whole
  legs (`shared/accumulators.mjs`). A tracked bet settled
  before this corrects itself while its slate is kept (`gradeWithStored` prefers the live grade);
  debt: one whose slate has expired keeps the whole-bet figure.
- [x] **Extra-time and shootout goals no longer settle 90-minute markets (iteration 88,
  2026-12-23).** Code review F4 (P1): football-data.org's `fullTime` includes extra time and
  penalties, so a tie 1-1 after 90 minutes and 2-1 after extra time lost a "Draw" tip.
  `ninetyMinuteScore` (`scripts/lib/match-stats.mjs`) takes `regularTime` when `duration` is
  not REGULAR, and gives no score when it is missing. Settlement uses it, as do team form and
  head-to-head, which counted penalties as goals. Tests: `tests/scripts/extra-time.test.mjs`.
  Built from the provider's documented v4 fields, not checked against a live extra-time game.
  Debt: knockout games settled before this keep their grade; `npm run unsettle` can reopen one.
- [x] **Three misleading screens (iteration 89, 2026-12-23).** UX review O-1, T-1, P-7, A-1 (P1).
  The tracker's BetPredict accumulator history opens on every result, not on "Won"; the
  Overview's trophy line with the latest winner is now the record with its losses ("Last 31
  days: 3 of 120 settled accumulators won"), read from the stats the page already has (one
  request fewer; `useLatestWinner` removed). The statistical model's badge is `BP`
  (`MODEL_SHORT`, `shared/predictions.mjs`) with a sigma icon, not "AI" with a robot. A leg only
  the bookmaker market backs has its own tier, `market` ("Bookmaker market only"; `legTier`,
  `shared/accumulators.mjs`), ranked with the model so tickets are built as before, and is no
  longer counted in a ticket's expert-backed legs. Saved slates, tickets and slips show the new
  badge and label too (`shownTier`). Tests: `tests/shared/leg-tier.test.mjs`,
  `tests/ui/model-badge.test.jsx`, and the dashboard and tracker tests.
- [x] **Hit rates say what the prices implied (iteration 90, 2026-12-23).** UX review O-2, AN-1,
  X-1, X-9 (P2). `/api/stats` tallies carry `priced: { n, won, implied }`: graded picks with a
  real price (bookmaker or quoted, never a model's fair odds), how many won, and the sum of
  1 / odds (margin included), so expected and actual cover the same picks; void picks and
  quarter-line half grades are left out. Shown as "Priced picks: 4 of 5 won, odds implied 61%"
  on Overview, Performance (tile and every bar) and Sports. Under 20 picks a headline tile leads
  with "5 of 6", unhighlighted; under 100 picks percentages are whole (`rateValue`, `ratePct`,
  `rateTone`, `pricedText`, `src/lib/analytics.js`). The Performance footnote no longer uses a
  coin flip as the baseline. The bars' fill had 1.0:1 contrast on the dark theme; it is now
  `--link`. Tests: `tests/shared/hit-rate.test.mjs`. Open: the Results day tile has no price
  comparison (it is counted in the browser), and the match-row and Sources records of X-1.
- [x] **A stored summary never carries a newer revision than its slates (iteration 91,
  2026-12-23).** Code review F7 (P2): `/api/stats` and `/api/dates` read `slate:rev`, then
  computed from slates held in memory for up to 15 s, so an instance could store pre-settlement
  figures under the new revision and every instance served them for up to 35 minutes.
  `loadRetained` (`server/app.mjs`) now reads the revision before the slates and keeps it with
  them; `summarised` reads the slates again when its copy is older, and stores the summary under
  the revision of the slates it used. Also found: `saveSlate` moved the revision before listing
  a new day in `slate:index`, so a summary computed in between missed that day; the revision
  now moves last. Tests: `tests/server/stored-summaries.test.mjs`, `tests/scripts/store.test.mjs`.
  Unchanged: other public reads can be up to about 30 s old in one instance (its own caches),
  and are never stored.
- [x] **Imported accumulators are graded by the server (iteration 92, 2026-12-23).** Code review
  F13 (P3): `POST /api/accumulators/import` kept the leg results the browser sent, so a ticket
  could arrive marked won and count in the user's tracker record. The import now stores no
  results, as `POST /` does; the first read grades the legs from the slates. The client no
  longer sends them. The import offer says that games older than 31 days will show as pending,
  as their slates are gone. Tests: `tests/server/accumulators-api.test.mjs`,
  `tests/ui/sync.test.jsx`. Unchanged: results imported before this stay stored (they cannot be
  told from graded ones), and a cash-out amount is the user's own entry.
- [x] **The assistant stops when its panel is closed (iteration 93, 2026-12-23).** Code review F15
  (P3): the panel only hides, so an answer went on for up to minutes of model calls against the
  shared 50 a day, and could still save an accumulator. Closing the panel, starting a new
  conversation and the app's own 60 s limit now cancel the request and send
  `POST /api/assistant/stop` with the question's random id; the server keeps it as a two-minute
  flag and reads it after each model call, before any tool runs. A closed connection ends the
  call in progress where the host reports it, and one answer takes at most 60 s in all. The time
  limit of a model call now covers its body too (it ended at the headers). A stopped question
  stays in the panel with "Try again". Tests: `tests/server/assistant-stop.test.mjs`,
  `tests/ui/assistant.test.jsx`.
  Why a flag: Vercel tells a function its client has gone only with `supportsCancellation`, which
  also ends every other route of that function when its client disconnects; ours holds the cron
  runs and the account writes. So on Vercel the model call in progress when the panel is closed
  still finishes and counts; no further one starts.
- [x] **Conversations lose no message to a concurrent write (iteration 94, 2026-12-23).** Code
  review F14 (P3): `appendMessages` read a conversation and wrote it back whole, so of two
  questions asked at once from two tabs one pair was lost. It now writes only onto the version it
  read (`ver`, `setJsonIfVer`, as saved accumulators do since B-20) and reads again otherwise,
  one at a time per conversation in a process. Two more cases of the same flaw, not in the
  review: a rename could wipe an answer, and an answer could bring a deleted conversation back.
  Tests: `tests/scripts/db.test.mjs`, `tests/scripts/db-redis.integration.test.mjs`. Limit: a
  tab shows the other tab's messages only when the conversation is opened again. With this,
  the code review of 2026-12-22 has F10 and F11 left open (F11: iteration 95; F10: iteration 164).
- [x] **No email address in the sign-in limiter's keys (iteration 95, 2026-12-23).** Code review
  F11 (P3): `rl:login:<ip>|<email>` kept every address typed at sign-in, registered or not, in
  plain text in Redis key names for 15 minutes, and a backup taken then kept it as long as the backup. The
  key is now a hash of the network and the address (`loginLimitKey`, `server/auth.mjs`): an
  HMAC with `MFA_KEY` when it is set, else SHA-256. The limit itself is unchanged; the counts
  start again once at the deploy. Tests: `tests/server/rate-store.test.mjs`. Limits: backups
  made earlier are not rewritten, but go as newer ones replace them (the newest 30 are kept); the other limiters still name the network (IP).
- [x] **Four screens that misled (iteration 96, 2026-12-23).** UX review X-4, S-1, B-1, B-4, RG-1.
  (1) `StaleSlateNotice` takes the slate's `origin`: an old saved copy shown because the API is
  down says the live data cannot be reached, and `ErrorState` links System health. (2) `modelRow`
  (`ProviderStatus.jsx`) fills the model's row from the slate's `modelInfo` (fit date, leagues);
  with no estimates the row claims nothing about fitting, and the run's note gives the reason.
  (3) `slipSummary` counts `bookPriced` legs: the assumed 5% margin applies to those only, and the
  margin and "chance the prices imply" are left out when every price is fair (Builder, comparison,
  assistant). (4) Helpline numbers are `tel:` links that never break across lines; the help table
  uses `data-table` and reads as cards on phones. The forecaster scores table had the same missing
  style. Limit: a saved copy dated today shows no outage notice; Data sources still says how the
  slate was served.
- [x] **Builder: which prices are fair, and totals in view (iteration 97, 2026-12-23).** UX review
  B-2, B-3. Each pick uses `OddsDisplay`, so "fair" and "est." prices are marked as in the slip,
  with a one-line key above the list, and screen readers hear "estimated chance" before the
  percentage. Combined odds, estimated chance, return, stake and Save are one block
  (`.slip-foot`), sticky at the bottom of the slip where it scrolls inside itself (over 1,100 px
  wide, 640 px tall); the slip is shorter so the block is on screen before the page scrolls, and
  `scroll-padding` keeps a focused field clear of it. Tests: `builder.test.jsx`, and
  `features.spec.mjs` (six legs at 1280 x 720). Limit: on phones and with the assistant open below
  1,700 px the slip does not scroll inside itself, so the block sits after the legs as before.
- [x] **Page titles and the menu's focus ring (iteration 98, 2026-12-23).** UX review X-5, X-6.
  Where the workspace is up to 660 px wide the title has its own row under the buttons, with the
  date beside it where both fit (the bar is about 25 px taller; `scroll-padding-top` is 104 px
  everywhere). Wider, the "Updated" note and
  then the search button's words give way to the title, by the workspace's width. In the dark theme
  the current menu item's green edge no longer replaces the focus ring. Tests: `mobile.spec.mjs`
  (eight pages at twelve widths, 320 to 1,241 px), `features.spec.mjs` (ring in both themes).
  Limit: the "Updated" note is hidden on more laptop widths; System health still has it.
  - Debt: the main stylesheet is at its 14,000 B gzipped budget (duplicate rules were merged to
    fit). New page-only styles go in a page stylesheet, as `src/pages/tracker.css` does.
- [x] **Track record per provider on Data sources (iteration 99, 2026-12-23).** UX review S-2. A
  "Picks won" column beside the provider's name (`TrackRecord`): every graded tip in the window
  (`stats.predictions.bySource`, as in the match rows), as "5 of 6 · Small sample" under 20 picks
  or a rate with its sample and 95% interval, beside what the odds implied. The curated row adds
  its three sites up (`sumRates`). A fixtures or statistics source says it gives no picks. A note
  says the figures do not rank providers and links Performance's match-result comparison. Access
  and sports moved under "Supplies", which the new column had squeezed. Tests: `coverage.test.jsx`,
  `journeys.spec.mjs`. Limit: records cover the stored window (31 days), not a provider's history.
- [x] **Service status for visitors (iteration 100, 2026-12-23).** UX review H-1. `/health` left the
  menu for the footer and is now "Service status": one sentence and three checks (service,
  predictions, results) in plain words, from `visitorStatus`. The eight technical rows
  (`ServiceChecks`: Redis, backup, HTTP status and so on) render below them for administrators
  only. Tests: `health.test.jsx`, `app.test.jsx`, `features.spec.mjs`. Limit: this tidies the page,
  it is not access control: `GET /api/health` still answers anyone with the objectives, the backup
  one included, because the uptime alert and the production smoke check read it without signing in.
- [x] **Readable accumulator history (iteration 101, 2026-12-23).** UX review T-2. The Bet tracker
  listed the whole 31-day window (700 or more rows) in one table that wrapped and scrolled
  sideways on phones. It now lists 50 at a time (`HISTORY_PAGE`, "Show more", reset by a new
  filter), and below 600 px each accumulator is a card. The CSV still exports every row of the
  filter; print has only the rows listed. The styles are in `src/pages/tracker.css`, the first
  page-level stylesheet, loaded with the page so the main one stays in budget. Tests:
  `tracker.test.jsx`, `mobile.spec.mjs`. Limit: the browser still downloads the whole history.
- [x] **Today's top picks first (iteration 102, 2026-12-23).** UX review O-3. The Overview opened
  with six counters. It now opens with up to five picks still to start (`TopPicksPanel`,
  `strongestPicks` in `shared/accumulators.mjs`): the accumulators' strength order, one a game,
  none backed only by the bookmaker market, "No estimate" where the chance is unknown. The six
  tiles fold into one line (`details`). `AccuracyBars` has its own file, so the other charts left
  the main script (119,160 to about 116,400 B gzipped). Tests: `dashboard.test.jsx`,
  `journeys.spec.mjs`. Limit: the order puts agreement before chance, and nobody has measured how
  often these five win as a group.
- [x] **Menu sections and the Snapshot label (iteration 103, 2026-12-23).** UX review X-3 and X-2.
  Each route names its `group` (Today, Your bets, Track record, Administration); the sections
  scroll on a short screen (the drawer could not scroll before) and Responsible gambling is pinned
  below them. Below 420 px only the live chip shrinks to a dot; "Snapshot" keeps its word. The
  assistant history's styles moved to `src/components/conversation-history.css`, which made room
  in the main stylesheet (13,840 of 14,000 B). Tests: `app.test.jsx`, `theme.test.jsx`,
  `mobile.spec.mjs`.
- [x] **One date picker on Predictions (iteration 104, 2026-12-23).** UX review P-1. The "Today /
  Tomorrow" switch and the strip of past days both chose the day. `DateNavigator` takes `ahead`
  and runs from the past days through today to the next two; a day with no previews is disabled
  and the arrows skip it. The strip was newest first while its arrows ran oldest first: it is now
  in date order on Predictions, Insights and Results, and centres the chosen day without moving
  the page, and a day reached with Tab, which could stay cut off at the strip's edge. Accumulators keeps `DaySwitch`, which also holds the mixed-days view. Tests:
  `date-navigator-names.test.jsx`, `mobile.spec.mjs`, `features.spec.mjs`.
- [x] **Accumulator sizes with their chances (iteration 105, 2026-12-24).** UX review A-2. Sizes 2
  to 30 were equal buttons with no unit. `SizePicker` labels them "Legs", shows ticket 1's
  estimated chance under each ("1 in 9.2", or a dash where a leg has no estimate), and puts 10 or
  more under "Long shots" with "One losing leg loses the whole ticket". Styles in
  `src/pages/accumulators.css`. Tests: `accumulators.test.jsx`, `mobile.spec.mjs`,
  `features.spec.mjs`. Limit: the chance is ticket 1's; the other tickets of a size differ.
- [x] **The backtest's profit chart (iteration 106, 2026-12-24).** UX review AN-2. With no priced
  picks it drew a flat green line that read as breaking even. `ProfitLine` in `backtest.jsx` now
  plots only days with a priced pick, says why when there are fewer than two, and uses the shared
  `Plot` from `charts.jsx` for a scale in units (zero, highest, lowest). Tests: `backtest.test.jsx`.
  Limit: days are evenly spaced, so a gap between priced days does not show.
- [x] **The backtest's tables fit (iteration 107, 2026-12-24).** UX review AN-3. At 1280 px two
  tables shared a row 470 px each, so "Yield" was cut and "Closing line" out of view. Each now
  takes at least 680 px, so they stack until two fit. `pctRange` (`src/lib/analytics.js`) writes
  ranges of rates one way, "44–97%"; signed ones (yield, EV) keep "to", because a dash beside a
  minus sign misreads. Tests: `features.spec.mjs` (1280, 1440, 1920 px), `backtest.test.jsx`.
  Limits: on a phone the tables still scroll sideways. "Unknown league" stays: those picks came
  without a league.
- [x] **Source names and the tracker's empty text (iteration 108, 2026-12-24).** UX review O-4 and
  T-3. In "Recently updated sources" the name and status shared a line, so names broke mid-word;
  a status that does not fit now goes under the name (`.sync-who`). The empty Bet tracker named a
  button that had changed; it now says "Save & track as placed" and "Track as placed". Tests:
  `mobile.spec.mjs` (320 to 1280 px, long statuses), `tracker.test.jsx`.
- [x] **BetPredict's own break on the support page (iteration 109, 2026-12-24).** UX review RG-2
  and A-6. The page named only the bookmakers' tools; it now explains the account break and opens
  the form on its own (`TakeABreakDialog`), or sign-in first. The footnotes on Accumulators, the
  builder and the tracker link to our support page, which lists the South African helpline, not
  to BeGambleAware (UK). Tests: `self-exclusion.test.jsx`, `accumulators.test.jsx`. Limit: a break
  needs an account.
- [x] **Two messages on Accumulators (iteration 110, 2026-12-24).** UX review A-4 and A-5. A ticket
  without an AI summary filled a callout to say so; it is now one line (`noSummaryText`), and the
  box is for real summaries. "Mixed" was disabled with its reason only in a tooltip; it now opens
  the existing "No mixed tickets yet" message. Tests: `accumulators.test.jsx`.
- [x] **Two messages on the Overview (iteration 111, 2026-12-24).** UX review O-5 and O-6. The
  "Upcoming" tile said "0 tipped matches have kicked off"; it now says "Not started yet" unless
  some have. A source with items but no run record read "Not reported · not run" beside its count;
  the new `unrecorded` status reads "Run not recorded". The review proposed "From an earlier run",
  but the slate does not say which run it was. Tests: `dashboard.test.jsx`, `components.test.jsx`.
- [x] **Show password, and the currency picker (iteration 112, 2026-12-24).** UX review AC-1 and
  B-5. `PasswordField` in `AccountDialogs.jsx` serves all seven password boxes: a "Show"/"Hide"
  button named after its box, and sending the form hides the password again so browsers do not
  keep it as ordinary text. The builder's currency picker has a visible label, and "No symbol" is
  now "None" there and in the tracker. Tests: `account.test.jsx`, `builder.test.jsx`.
- [x] **Two counts say what they count (iteration 113, 2026-12-24).** UX review P-2 and P-4 (in
  part). A past day on the strip read "1–0": now "1 won · 0 lost", or "1W · 0L" up to 720 px. The
  expert count read "2/2 Arsenal": now "2 of 2 experts: Arsenal", also on the Overview. Tests:
  `date-navigator-names.test.jsx`, `components.test.jsx`, `dashboard.test.jsx`. Left from P-4: the
  model's badge sits among the experts' badges.
- [x] **The ticket comes sooner on phones (iteration 114, 2026-12-24).** UX review A-3. At 375 px
  the ticket began at 596 px; now at 424 px. The day switch and the ticket picker take one row
  each (dates under the day names, tickets as numbers beside "Ticket"), and the "tickets posted"
  note follows the ticket, except for provisional tickets, which still change. The review's two
  dropdowns were not used: they would hide each size's chance and the long-shot warning. Phone
  styles moved to `src/pages/accumulators.css`. Test: `mobile.spec.mjs` (375 and 320 px). Limit:
  the day switch no longer shows match counts on phones.
- [x] **Results opens on a day with results, and no model ID for visitors (iteration 115,
  2026-12-24).** UX review R-1 and AS-1 (in part). With no date in the address, Results shows the
  newest day with a graded pick (`lastSettledDay` in `useAppData.js`). The day stays out of the
  address, so it does not follow the visitor to Predictions; today is written out only on Results.
  The assistant's disclaimer drops the model ID; the admin settings name the server's default.
  Tests: `app.test.jsx`, `admin.test.jsx`, E2E-09. `preload-slate.js` asks
  for the list of days on Results, not today's slate, and the page draws its chart and days
  before the day's slate is in. Limit: `/api/assistant` still returns the model ID. Left from AS-1: the page title
  hidden beside the open panel.
- [x] **One name for Performance, and an English OpenLigaDB credit (iteration 116, 2026-12-24).**
  UX review AN-4 and S-3. The Overview's links said "Full analysis" and "Past record"; the menu
  and the page say "Performance", so the links do too ("Track record" is the menu group's name
  since iteration 103). The German credit stays, as the source's licence page words it, marked
  `lang="de"`, after an English line. The address stays `/analytics`. Tests: `app.test.jsx`,
  `coverage.test.jsx`.
- [x] **Fewer filters at once, and one way to write a percentage (iteration 117, 2026-12-24).** UX
  review P-6 and X-7. From 861 px, Predictions shows match status, source and market, and keeps
  five filters behind "More filters", with a count of the active ones; phones keep all eight
  behind "Filters". No space before "%" anywhere (chance bands, expected value, intervals), and
  the backtest's rows round hit rates like the rest of the app: whole percent under 100 picks.
  Tests: `components.test.jsx`, `features.spec.mjs` and the band and EV tests. Limit: tipster
  notes already stored keep the old "5.2 %" until their day is fetched again or expires.
- [x] **A steady top bar and a full Overview grid (iteration 118, 2026-12-24).** UX review X-8 and
  O-7. On a phone the sign-in and assistant buttons arrived after the page and pushed the others
  86 px left; their room is now kept while they load. The live dot is the leftmost item and moves
  nothing, so it has no placeholder. On the Overview, "Where experts weigh in" sits beside
  "Strongest source agreement", and two short panels are stacked beside the tall list of sources,
  so no cell is empty at two or three columns. Tests: `mobile.spec.mjs`, `features.spec.mjs`.
  Limit: the room kept is the "Sign in" button's; for a signed-in user on a wide screen the bar
  still moves a little when the smaller account icon replaces it.
- [x] **Admin warnings stand out, and the bar fits beside the assistant (iteration 119,
  2026-12-24).** UX review AD-1 and the rest of AS-1. The "warn" figure style was used but never
  defined, so "Without a price" and "Tipped, no result source" were not highlighted either; it now
  exists, and the pipeline objectives use it for "Off" and "Missed (look soon)". AS-1's hidden
  title was already gone (measured at 900 to 1720 px), but at 1024 px the bar ran 11 px under the
  open panel: below 480 px of page width its gaps shrink and "Sign in" becomes its icon. Tests:
  `admin.test.jsx`, `features.spec.mjs`.
- [x] **Badges by kind, and unzoned kick-offs marked (iteration 120, 2026-12-24).** UX review P-5
  and the rest of P-4. A match row lists the experts' badges first, then "Model" and "Market"
  with theirs, so "2 of 2 experts" is no longer followed by three like badges. A kick-off with no
  UTC instant says "source time" in the list, not only in the open row. Tests:
  `match-stats.test.jsx`. Limit: the Overview's top picks do not carry the mark.
- [x] **Download my data, and the football-data.org credit (iteration 121, 2026-12-24).** Two
  code items from GO_LIVE_COMPLIANCE (Phase 4). `POST /api/auth/export` (password, account
  throttle) streams one JSON document: account, sign-in times, accumulators with their audit
  trail, conversations, admin actions about the account, and what is left out. Conversations have
  no limit on their number, so they are read ten at a time and never cut off; a failure part-way
  ends the connection, and the app then saves nothing. It works during a self-exclusion break.
  Data sources credits football-data.org (its terms, 7.1). Tests: `account-export.test.mjs`,
  `account.test.jsx`, `app.test.jsx`, `journeys.spec.mjs`. Limits: logs and backups are named but
  not included; a request without sign-in still needs the owner's contact address.
- [x] **"How we grade" page, and when each pick was first seen (iteration 122, 2026-12-25).** Top
  of PRODUCT_FEATURES. `/how-we-grade` states the publishing, settlement and record rules; its
  examples are graded by `gradeTip` itself. An opened match shows each tip's first-seen time
  (marked when after kick-off) and its `tipHistory`. Tests: `how-we-grade.test.jsx`.
  - Debt found: picks were not locked at kick-off (done, iteration 123).
- [x] **Picks locked at kick-off (iteration 123, 2026-12-25).** Until a match settled, a fetch
  could replace a tip, its price included, or add one after the start, and it was graded. Now
  `carryForward` keeps a started match's tips as they were, and a tip first seen at or after
  `kickoffUtc` moves to `tipHistory` (`lateAt`); `settleMatch` applies the same rule before it
  grades. Shown on the match as "Picks that are not graded". Tests: `pick-lock.test.mjs`.
  Limits: a match with no stated start cannot be locked; grades given before this stand; the
  live share of late tips is not measured (it needs the stored slates).
- [x] **Odds-format switch (iteration 124, 2026-12-25).** Decimal, fractional or American, chosen
  at the foot of the menu and kept in the browser (`shared/odds-format.mjs`,
  `src/hooks/useOddsFormat.js`). Every price on screen and in copied slips takes its formatter from
  `useFmtOdds`; `odds-format.test.jsx` fails if a component formats a price itself.
  The match statistics now load with the first opened match, which keeps the main script in budget.
  Fractions are the simplest one equal to the price at two decimals, so they never change it.
  Limits: the "Your price" box takes decimals only (its label says so in the other formats); CSV
  files, the assistant's replies and written ticket summaries stay decimal.
- [x] **Favourite teams (iteration 125, 2026-12-25).** Follow a team from an opened match; its
  matches carry a star, the *My teams* filter (`?teams=followed`) lists them on any day, and
  Overview shows them. `src/hooks/useFollowed.js`, `src/components/follow.jsx`; the browser
  storage shared with the odds format is `src/lib/browserStore.js`. The model's provenance note
  now loads with the EV figures, which keeps the main script in budget.
  Limits: kept in the browser, not the account; a team spelt in a way `teamKey` does not join
  ("Lakers", "Los Angeles Lakers") counts as two; no notifications.
- [x] **The live site was empty (iteration 126, 2026-12-25).** `buildSlate` skipped every sport
  without a bettingexpert fixture list, so iteration 79, which turned that source off, also
  dropped the permitted sources' matches: Statarea (40) and Sportskeeda (24) had entries on
  25 Dec and the slate had 0 matches. 22-24 Dec lived on what was already stored. A sport is now
  built from the other sources' matches when it has no list. Iteration 79's test checked only
  that Statarea was asked, not that its matches arrived; it does now.
  Debt found: an empty slate read as healthy and Statarea covered only the day itself (both fixed
  in iteration 127); the daily smoke run failed on 23 and 24 Dec and nobody acted on it.
- [x] **An empty site is reported, and the days ahead fill up (iteration 127, 2026-12-25).**
  `server/slo.mjs` has a `matches` objective: the latest slate's match count, 0 a breach, under
  10 a warning. `/api/health`, the status page and the admin console show it, and the daily smoke
  run fails on the breach; the fetch log names each source's count when a slate is empty.
  `scrapeStatarea(date, { ahead })` also reads the next two days' pages, each page once a run
  (two more requests); entries go to their own day by start, or by date when the page names no
  zone. A failed page costs only its day and is recorded as `aheadError`. Tests: thresholds and
  the endpoint, both screens, the pages read, a page with no zone, a failed page, and a full run
  saving all three days (each failed on the old code, the screens' aside).
  Debt: nothing alerts between daily smoke runs (an uptime monitor on `/api/health` is the
  owner's to set up). A day ahead with no slate answered 404 to the app: fixed in 128.
- [x] **An honest empty day, and no error for a day not saved yet (iteration 128, 2026-12-25).**
  Predictions blamed filters for a day with no match; it now says none is listed and offers the
  next day that has some (or links to Results when today's are all finished), and a sport with none offers all sports (Reset kept the sport). The app
  asks for the next two days on every load and got a 404 when one had no slate, a console error
  that helped fail the smoke runs of 23 and 24 Dec: `/api/slate?tickets=count` now answers 200
  with no matches for those two days only; every other missing day is still 404. The app treats
  such a day as absent, so its button stays off. Live check after iteration 127: 43 matches on
  26 Dec (20 before) and 8 on 27 Dec (2 before).
  Found: twice on 25 Dec, under load, Escape right after a dialog opened was lost (fixed in 129).
- [x] **Escape works the moment a dialog opens (iteration 129, 2026-12-25).** `useFocusTrap` set
  its key listener in a plain effect, which runs after the paint, while a field with autoFocus had
  focus already: keys in between were lost. The listener and the move of focus are now in a layout
  effect, before the paint; focus is still returned in a plain effect, because React would undo it
  during the update where the old element stays in the page (the phone menu). The assistant's
  focus moves the same way. The search palette ignored Escape once focus had left its box; the
  trap handles it now. `tests/ui/escape-at-once.test.jsx` presses Escape in the gap itself: all
  five cases failed on the old code.
- [x] **A daily live-site check that fails only for real problems (iteration 130, 2026-12-25).**
  The run of 24 Dec met the site's own rate limit (120 API requests a minute): 22 pages in 45 s,
  with 404s the CDN does not cache. It now waits 5 s before each page, and a browser test measures
  the requests every public page makes and fails if that pace could pass either limit (most:
  9 a page, 108 a minute). A failed check gets one more try, the run stops after five failures,
  and GitHub shows each reason on the run's page. The slate size check sent no User-Agent and did
  not look at the status, so a refusal by the bot guard passed as a small slate: it must be a 200,
  compressed. The schedule moved off the hour; GitHub was starting it 6 to 7 hours late. Run
  against the live site: 28 of 28.
  Debt: GitHub's schedule stays late at busy times, so an outage can go unreported for hours; an
  uptime monitor on `/api/health` is the owner's to set up.
- [x] **A track record page for each source (iteration 131, 2026-12-25).** `/source-record?source=sa`,
  opened from Data sources: hit rate with its range, yield, profit and closing line where the source
  gave real prices, a plain "too early to judge" note under 20 graded picks, the latest 20 graded
  picks (wrong ones included) with when each was first seen and a link to the match, and the split
  by market, sport and league. `GET /api/source-record` serves it from the backtest's cached ledger;
  the ledger and the list of picks come from one walk (`gradedPicks`,
  `scripts/lib/track-record.mjs`), so they count the same picks. It is behind the bot guard and
  closed during a self-exclusion break, like the backtest. The list covers the retained days only:
  the archive keeps no team names. Left open: calibration per source (few sources give a probability).
- [x] **Mixed accumulators in the history (iteration 132, 2026-12-25).** Their record by size was
  already on Accumulators (*Mixed track record*, I-23; the README said otherwise), but Bet
  tracker's history listed daily tickets only, and the Overview's record line said "accumulators"
  while counting the daily ones. Bet tracker now has *Daily* and *Mixed*; the line names both.
  Live on 2026-12-25: 764 daily tickets (1.39 MB of JSON) and 1,694 mixed ones over 12 days, so the
  mixed list loads only when chosen and without its selections; opening a ticket fetches its batch.
  The two are never added together: batches share selections, so their results are not independent.
- [x] **A check that keeps outside scripts and trackers off the site (iteration 133, 2026-12-25;
  GO_LIVE_COMPLIANCE item 15).** The site needs no consent banner only while it loads nothing from
  others. Four layers now hold that: the CSP (a test fails if either copy, `vercel.json` or the
  server's, allows another origin, inline script or eval); `scripts/check-third-party.mjs` on the
  build, in `verify` and CI (outside scripts, styles, fonts, images and frames; hosts not on the
  list of known links; known analytics even when served from our own address, which the CSP would
  allow, as with Vercel Analytics); the e2e run (no page contacts another site or sets a cookie);
  and the daily live check. Limits: a tracker not on the name list, served from our own address,
  would pass; Vercel's own build does not run the check, CI does, before a merge.
  Also closed: S02-2 failed in this container (debt since iteration 71) because its test server
  answered Chromium's favicon request with a 404; it serves one now.
- [x] **Paste a placed bet (iteration 218, 2027-01-02; product idea 8).** A panel in the builder takes the text of a bet
  placed elsewhere. `shared/paste-bet.mjs` finds "Home v Away" in the slates (three days back to the last one ahead) and reads market,
  pick, price, stake and total odds by fixed rules; the person checks the list and opens it in the builder. No AI, nothing sent or kept.
  - **Nothing is guessed:** a word of condition, an unknown market, picks that could belong to either match, two matches with the
    same teams, "R1,000" and a handicap of no stated kind are all left to the person with the reason. Free bets and systems give no stake.
  - **A bet with a selection missing** opens without its stake and total odds, after a warning: it could show as won when it lost.
    The text's own count and total odds are compared with what was found.
  - A pick no source made is a new tier, `own` ("From your bet"), with the person's price; the builder's list keeps it chosen.
  - Tests: `tests/shared/paste-bet.test.mjs`, five in `tests/ui/`, one browser test with axe.
  - **Debt:** the layouts are made up; no real bookmaker's text has been tried. Teams on separate lines, fractional prices, and matches
    outside these days are not read. The bet is dated when it is tracked, not when it was placed.
- [x] **Review of iterations 212 to 216: six faults found and fixed (iteration 217, 2027-01-02).** Each was run first.
  Nothing was found in 212, and one wording fault beside 213. By the assistant that wrote the code, without a second reviewer.
  - **A saved bet was graded where the record is void (older than 212; missed by 86 and 215).** `isCorrectScore` and
    `isAsianHandicap` (`shared/slip.mjs`) looked for the words anywhere, so "Half-time correct score 2-1" and "Corners Asian
    Handicap" were offered in the builder and settled from the final score. Now the whole name. No stored pick has such a market.
  - **The reader took some conditions for comments (215):** "(Saka has to score at least once)". Words of condition now keep it.
    And it took price notes for conditions: "(1.85 with Betway)" and "(odds correct at time of writing)" made a plain pick void.
  - **A backup store that could not be listed lost the day's copy (216);** before 216 it was saved first. It is again.
  - **Backups that fail every time read "unknown" (older):** after an emptied database nobody would be alerted. Now a breach.
  - **"Correct Score: Chelsea 1-2"** was read as Chelsea losing; it does not say whose goals come first, so it is void.
  - "1 selections" on the Overview's saved accumulators.
  - Looked at without a finding: long hostile texts against the new patterns (none over 50 ms), calls moved into an account, the parts
    loaded apart, retention after a restore, and the 72,952 grades of the stored picks (none changed).
- [x] **An emptied database is noticed, and its backups no longer push out the good ones (iteration 216, 2027-01-02; release
  audit F2 and F3).** The free database can restart empty. The hourly run fills in the matches again, the backup objective read
  "ok" after the next daily copy, and 30 such copies later the last one with accounts was deleted.
  - `server/backup.mjs` compares each copy's account ids with the last good copy's (ids, as new sign-ups would hide a fall in
    the number). Fewer than half left: the copy is marked with a `.suspect` file, nothing is deleted, and the objective is a
    breach, which fails the daily live-site check. Marked copies do not count towards the 30. A copy that cannot be compared is marked too and fails the run.
  - The comparison is with the stored copies, not with a number in the database, which would be lost with it. So it also works
    on the first run against copies made before this change.
  - Found while fixing: `npm run redis:backup-fetch` downloaded the newest copy, which would be the empty one (now the newest
    good one), and `scripts/redis-backup.sh` deleted old copies in the same way (now exit code 3 and a kept `.suspect.rdb`).
  - `npm run redis:backup-accept` for accounts deleted on purpose. Runbook: OPERATIONS.md, "Accounts are missing".
  - *Your own calls*: "No calls to show" while accounts cannot be reached, instead of "No calls yet".
  - Limit: it is found at the next daily backup, so up to a day late. The lasting database (GO_LIVE 3.2) is still the cure.
- [x] **Every graded market refuses a condition it does not know (iteration 215, 2027-01-02; release audit F1).** Iteration
  200 turned the rule round for result picks only. Elsewhere a list of known conditions was still used, so a pick was graded on
  its plain part: "Both teams to score twice: Yes" at 2-1 won, "Correct Score 2-1 after extra time" won, and by the market's name
  "Penalty shootout winner: Arsenal" and "LeBron James points: Over 2.5" (on the match total). The article reader also cut
  conditions off before the grader saw them: all text in brackets ("Arsenal to win (on penalties)"), all after a goals line, and
  a second decimal ("Over 2.25" became "Over 2"). No stored pick is known to have been graded wrongly by this.
  - `shared/predictions.mjs`: result, totals, both-teams-to-score and correct-score markets count only when every word of the
    market and the pick is known to add nothing. "2-1 to Chelsea" is read as Chelsea's 2; "1-2 Chelsea", which does not say
    whose goals come first, is void. "Saka not to score for Arsenal" is void; it was graded as its opposite.
  - `scripts/lib/providers.mjs`: only a price or a sentence of comment in brackets is dropped; a total that says more keeps the
    source's words; "St. Pauli to win" no longer stops at "St". A pick over 60 characters ends in "…", so a cut one is never plain.
  - Measured: all 3,316 distinct picks in the repository's stored days, at 11 scores with both graders (72,952 grades): none changed.
  - Tests: `tests/shared/plain-markets.test.mjs`. "How we grade" says it in plain words.
- [x] **Main script trimmed: 115.0 to 111.4 kB gzipped (iteration 213, 2027-01-02).** 7.1 kB of its 118.5 kB budget is free.
  - The odds and grading of a visitor's own bets (`shared/slip.mjs`, `src/components/YourBets.jsx`) load apart (5.0 kB): as the app
    starts when this browser holds any bets. For others the grading comes once the page is drawn, with what "Open in builder" gets ready. What every page needs of a slip, its checks and
    cleaning, is `shared/slip-fields.mjs`; every line of the old file but its imports is in one of the two.
  - Measured with the part 2.5 s late, at 375 and 1280 px: "Your bets" keeps its exact height and nothing shifts. A failed download offers
    to try again. A `room` in `lazyParts` may now depend on what it will hold.
  - Next candidate: the Overview and Predictions pages apart from each other.
- [x] **Review of iterations 209 to 211, and the clean-up job (iteration 212, 2027-01-01).** Five faults fixed, each with a test:
  - On a self-hosted server the daily account job answered ok and did nothing: it had no such step, and a step that is missing
    was left out without a word. It has the step now, and a missing one fails the run.
  - Moving calls into the account removed them from the browser even when they were never sent, because the sign-in had ended
    while an earlier request was under way. The same when the account was deleted at that moment (now 401).
  - Moving 500 calls into a list of 500 held the server up for 0.6 s, or 4 s with long made-up names; now 0.01 s and 0.3 s, with
    the same result as the full comparison (a test compares the two).
  - An error while reading one account's calls would have ended the daily results for those after it. None was found that does it.
  - No fault found in the record of posted accumulators (209).
- [x] **Results for saved calls every day (iteration 211, 2027-01-01; debt of 210).** Calls nobody opened within 31 days lost their
  results. The settle run now adds them for every account once a local day (`scripts/lib/account-calls.mjs`), on Vercel and
  self-hosted alike, from the match lists it has just graded.
  - At most 15 seconds a run (2,000 accounts with 100 calls each took 2.8 s on a local Redis); what is left, or failed, goes to the next hourly run, and the day counts as done only when all got theirs.
  - Written from the list as it is at that moment, so a call made meanwhile stays. Nobody is notified; only counts are logged.
  - It cannot fail the settle run. Tests: 46 accounts, a corrected score, time running out, a failed write, a race.
- [x] **Your own calls in the account (iteration 210, 2027-01-01; debt of 207).** Signed in, calls are kept by `/api/calls`
  (`server/calls.mjs`); signed out, in the browser as before.
  - One record an account, `calls:{userId}`, written in one step with the account's `ver` (`updateCalls`): two changes at once both stay,
    and one landing beside a deletion leaves nothing behind (20 races on a real Redis, two processes). Not `user:{id}:calls`, which
    `redis:keep-breaks` would read as an account. In `deleteUser`, "Download my data" and the privacy notice; closed during a break.
  - The server times a call, refuses one after kick-off, keeps only known fields, and adds results from the kept days on each read.
  - Calls made while signed out are moved only when asked, and leave the browser once the account has them: someone else may use it next.
  - On screen: no new call is offered until the account's are known, and a failed save keeps the form and says so.
- [x] **The list of fingerprints reads only what it needs (iteration 209, 2027-01-01; debt of 198).** `/api/posted`, a look-up, a file
  download and every recording run read the whole permanent list. Measured on a local Redis with three years of entries (8,760):
  4.0 MB and 22 ms each time, before any network.
  - `listPosted(from)` reads backwards by entry number, 256 at a time, until it is past the day asked for: 0.2 MB and 1.4 ms, however
    old the list. It always includes the newest entry, which the next one follows.
  - New permanent key `posted:index` (fingerprint → number), written by the same Lua step as the entry. `getPosted` finds one in 0.2 ms.
    Entries from before the index are added to it by the first look-up that misses; the record itself is not touched.
  - Tests: a 1,000-entry list, a page boundary, a record that stopped long ago, filling the index; the same over a real Redis.
- [x] **Review of iterations 205 to 207 (iteration 208, 2027-01-01).** Four faults, all in *Your own calls*, fixed with tests:
  - A call was offered on matches without a pick we can mark. Their final score is never recorded (`settleMatch`), so the call would
    have waited for good. It is offered only where there is such a pick.
  - One game could hold several calls, each counted: on two days' lists, or renamed by a source between two fetches. `sameGame` keeps one,
    found again under the other name, also with the teams turned round (the chances follow their teams).
  - "Call saved" was said also when the browser refused to store it. It now says the call lasts only for this visit.
  - A call with no result two days after the start says why one may not come, as elsewhere, instead of "Waiting" for a month.
  - 205 held against a real Redis frozen with SIGSTOP: 240 MB of answers at once and an event loop blocked for 10.5 s are no false alarm;
    30 waiting requests ended after 10 s, the next step at once, and it was back 5 s after waking. 206: the moved code is unchanged, and
    the files loaded on demand are in the offline copy.
- [x] **Your own calls (iteration 207, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 10; the owner chose it).**
  - On an opened match, *Give your own chances* takes a whole percentage for each result; one may be left empty. Changeable until
    kick-off, checked again on saving. Not offered without an exact start, nor in ice hockey and handball, whose final scores may
    include overtime and hide a draw.
  - `/calls` settles them from the day's match list (up to 31 days back; looked up again for two days in case a score is corrected) and
    shows how often the most likely result happened, the average miss (Brier, 0 to 2) beside the market's and the model's chances at
    the time of the call on the same matches, and how often each range of chance came about. Small samples are marked.
  - Practice only (data rules): no points, streaks, ranking, prizes or link to a bet; it says being closer than the market does not
    mean a bet would pay. Closed during a break, like every page.
  - Kept in the browser (`betpredict.calls`, the newest 500, in the cookie page's list), so the server holds nothing new about anyone.
  - Main script 114.9 kB gzipped (+0.2). Tests: `tests/shared/calls.test.mjs`, `tests/ui/calls.test.jsx`, one browser journey.
- [x] **Main script trimmed: 118.4 to 114.7 kB gzipped (iteration 206, 2027-01-01).** About 3.8 kB of its 118.5 kB budget is free again.
  - `shared/selections.mjs`: the builder's options, search, auto-build and copied text left `slip.mjs` (1.8 kB). The one use in the main
    script, "Open in builder" on the Overview, fetches them once the page is drawn; if that fails the button says so and can be tried again.
  - `shared/wilson.mjs`: the 95% range needs one number, which the browser worked out with the normal quantile and the gamma function
    (1.0 kB). A test holds it equal to the computed one. `src/lib/providers.js` and `DaySwitch.jsx` are files of their own (0.9 kB).
  - Nothing else changed: every line of the old `slip.mjs` but its imports is in one of the two files.
  - Next candidates: the grading of saved bets (done in 213), and the Overview and Predictions pages apart from each other.
- [x] **A time limit on every database command (iteration 205, 2027-01-01).** Measured with a frozen Redis (`SIGSTOP`): a request
  waited for good. `store.mjs` `withCommandLimit` wraps the shared client, so every command, transaction and scan has 10 s; the
  greeting after a connect (SELECT, AUTH), which node-redis does not limit, has the same. When a limit passes, the connection is closed
  (Redis answers in order), the error reads as a 503, `redis_no_answer` is logged, and for 5 s no new connection is tried:
  without that pause a page waited once per step (35 s measured; 7 ms after the first wait with it). A second, short timer lets an answer
  that arrived during a long computation still count.
  - **Found on the way: accounts never recovered once the shared connection had ended** (about a minute of outage): `getDb` kept the
    first client. It now follows the current one.
  - Tests: `tests/scripts/store-silent.test.mjs`, a stand-in server that goes silent. Left: a write that timed out may still have been
    made, as with any lost connection; `redis-dump.mjs` has its own connection, run by hand, with no limit.
- [x] **Review of iterations 200 to 203 (iteration 204, 2027-01-01).** Read line by line, each suspicion tried. Fixed:
  - **Grading still leaned on a list of refused conditions** (200): a capital was enough to make a word part of a team's name,
    so "Arsenal Avoid Defeat" and "Arsenal Loses" were graded as a win. Now a bare name may add only club words; only
    "... to win" in full may carry a longer name ("Partizan Belgrade to win"). None of 7,525 stored picks changed grade.
  - **A log could be made to start a break** (202): `redis:keep-breaks` read the `message` of a browser's error report, which a
    visitor writes, as a hosting provider's record. A record with the server's own `msg` is no longer opened.
  - **A Redis that hangs kept signed-in requests waiting for good**, and since 202 `/data`, the fallback, with them. Who is
    signed in is now asked for 6 seconds at most, then it is a 503 (or, for `/data`, the public file). `LOADING` is a 503 too.
  - **Offline visitors without an account were told "your account could not be reached"** (201). The wording now fits both.
  - Left: an odd word before "to win" in full ("Arsenal Trophy to win") still reads as part of the name; no stored pick has one.
    (Trimmed in 206:) the main script is within a few bytes of its budget. (Fixed in 205:) a hung Redis still holds requests that need no account (`/api/slate`), as it did before: `store.mjs` has no time limit on a
    command. And a monthly limit set while signed out is hidden when the account check fails, since it may not be this person's.
- [x] **The last two findings of the release audit (iteration 203, 2027-01-01).**
  - **An impossible football score was accepted** (200-0): one limit, 999, served every sport. Each now has its own
    (`LIMITS.finalScoreMaxBySport`): football 31, the international record; basketball 300; cricket stays at 999. A refused score
    leaves the place for the next source. The owner's manual score names no sport and keeps 999.
  - **The matches saved for offline use stayed on the device during a break**, hidden but not removed. The app deletes them as
    soon as it knows of a break, and the offline worker when the server refuses for one; another refusal leaves them.
- [x] **Two ways a break could end early (iteration 202, 2027-01-01).** From the release audit:
  - **The stored picks stayed open on a self-hosted server.** `/data` was served without the break check (Vercel's build
    leaves these files out). It is now checked by the address as `express.static` reads it, so `//data` and `/%64ata`
    are closed too. With the database away the files still serve as the fallback, except in a browser on a break.
  - **A restore ended breaks started after the backup.** `npm run redis:keep-breaks` (`scripts/lib/breaks.mjs`) finds
    running breaks in the old database, a newer dump or the server's log, and sets them again, never shorter.
    An account missing from the backup has its address kept closed. `redis:dump-restore --replace` does this by itself.
    BACKUP_AND_RECOVERY.md, VERCEL_ROLLBACK.md and the restore script say when to run it.
  - Left: a log names only the account's number, so an account opened after the backup, known from a log alone, is
    counted as `missing` and its address stays open.
  - Found while testing: `db-redis.integration.test.mjs` flushed the database the other Redis tests were using at the same
    time, so one of them failed now and then. It now has a database of its own.
- [x] **What signed-in people see while the database is down (iteration 201, 2027-01-01).** Two faults from the release audit:
  - **A lost connection was reported as a program error** (500, also from `/api/live`). `storeUnavailable` looked for
    node-redis's errors by `name`, which the library never sets; the test used a made-up one. They are now known by
    class, tested with the library's own errors, and the service checks are answered without reading the account.
  - **"Could not check" was shown as "signed out".** `fetchMe` now says `unreachable` (no answer, 5xx or 429; a static
    host without accounts is still told apart). The tracker, the dashboard, the monthly limit, the break section and
    the top bar say the account could not be reached and offer to try again; the app asks again every 30 seconds and
    when the connection returns. Empty lists no longer read as "none yet", also when a signed-in list fails to load.
  - A bet tracked during the outage stayed in the browser for good if the import had been answered before: it is now
    noted (`betpredict.away`) and offered, alone.
  - Checked against a real Redis killed while a signed-in tab was open. The backup-file code left the main script
    (`src/lib/backup.js`) to stay within its budget.
- [x] **Two grading faults from the release audit (iteration 200, 2027-01-01).** Each has tests that failed before the fix.
  - **A condition on a win was graded as a plain win.** Result picks were refused by a list of known conditions
    (iteration 170), so an unlisted one passed: "Arsenal to win without conceding" won at 2-1, "No draw" won at 1-1. The
    rule is turned round (`pickedSide`, `shared/predictions.mjs`): a result pick counts only when nothing but one side's
    name, or "draw", and a plain "to win" is left; anything else is void, is no vote and joins no accumulator. Also
    void now: a team's total named after the line ("Over 2.5 - Chelsea").
  - **A postponed or abandoned match was graded when played the next day**, since a score may be a day either side.
    `settleMatch` now leaves a marked match alone, except for the owner's manual score; a run marks matches before it
    grades; the mark goes to copies of the match on other days' lists (`spreadPostponed`); and a SoccerVital score on
    a page that names a later date is not used. The match at its new date is still graded there.
  - Old and new grades compared on every pick stored in the repository (six scores each): one pick differs, "Bodo/Glimt
    to win", which the slash had made void. Grades already saved are not changed.
- [x] **Iterations 185 to 197 reviewed (iteration 198, 2027-01-01).** They were never merged, so the automated review
  of pull requests never saw them; their code was read in full here. Two mistakes found and fixed, each with a test that
  failed before the fix:
  - **A break did not reach an open tab that uses less data** (190 with 194). Such a tab does not refresh, and the
    refused refresh was the only thing that told it of a break started on another device, so it went on showing matches.
    It now asks who is signed in (a small answer) on the schedule the refresh had. Any request refused for a break does
    the same (`BREAK_EVENT`, `src/lib/api.js`): before, only the day's own did, and the Mixed view said the accumulators
    "could not be loaded". A break noted by another tab of the browser is picked up at once.
  - **That question, asked while offline, signed the page out** (190): no answer now changes nothing (`useAuth.js`).
  - Also: the prompt for the AI summaries headed its list "Legs" while asking it to say "selection" (185).
  - Checked and right: breaks close `/api/posted` and its files; posted selections are never renamed later, so no false
    second version; a day rebuilt by hand is recorded; settlement passes its times in the right places.
  - New debt, in the register: the list of fingerprints is read whole.
- [x] **Kick-offs in the reader's own calendar (iteration 197, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 7).**
  - `src/lib/calendar.js` writes an iCalendar file (RFC 5545) and `CalendarButton` saves it: on an opened match, for every
    followed match of the day on Overview, and on daily, mixed and combo accumulators.
  - An event has the teams and the start. Others may see a person's calendar, so it names no site, pick, price or link; it sets
    no reminder and does not mark the person busy. No source gives an end, so 2 hours are shown and the event says it is a guess.
  - Starts are as now listed, in UTC. Started, finished and postponed matches are left out; those without an exact start are
    counted in the message. A match keeps its UID, so a later file can move it.
  - Made in the browser: no route, no account, nothing stored. During a break the pages that offer it are closed.
  - Not tried on an iPhone, nor installed to one's home screen there.
  - Tests: `calendar.test.jsx`, `features.spec.mjs`.
- [x] **Open bets that share a match (iteration 196, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 6).**
  - `openMatches` (`shared/compare.mjs`) groups the undecided selections of a person's open bets by match. The Bet tracker
    lists those in two or more bets: how many, what is staked on those bets, who backs what, and whether some of them cannot
    win together. Every open bet counts, whatever period is shown.
  - The stake is the whole bet's, and the text says so; amounts in different currencies are shown side by side. Matches more
    than three days old are left out, as some never get a result.
  - It states the fact only: nothing on cashing out, hedging or betting more. Nothing new is stored.
  - Tests: `compare.test.mjs`, `tracker.test.jsx`, `mobile.spec.mjs`.
- [x] **A record outsiders can check (iteration 195, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 4, without the witness).**
  - After each save of the day, `recordPosted` (`scripts/lib/posted-record.mjs`) writes every newly posted or changed set
    (daily, combos, each mixed batch) to a file. Its SHA-256 is the fingerprint; the file names the one before it. A rebuild
    is a new version beside the old one. Provisional accumulators are not recorded. A failed recording is logged, never
    fatal, and the next run records the set with that later time.
  - The file holds our accumulators' selections only: no backers, links, prices or other sources' picks (their terms).
  - Stored as `posted:log` (for good) and `posted:file:{sha256}` (31 days); one Lua script adds both, so two runs at once
    cannot fork the chain (tested on a real Redis). Read by `GET /api/posted` and `/api/posted-file`, behind the break and bot checks.
  - *How we grade* lists them, offers the download and checks a file a visitor kept (hashed in the browser, not sent). It says
    what this does not prove: the times are ours, and it is proof only to somebody who kept a file or fingerprint.
  - Open, for the owner: an outside witness (OpenTimestamps, or a public repository that receives each fingerprint).
  - Debt: the model's own forecasts are not recorded, as the model is off; add them when it is switched on. The chain
    lasts as long as the database does (the persistent one is deferred); a restore from backup can lose the newest entries.
  - Tests: `posted-record.test.mjs`, `posted.test.mjs`, `posted-record.test.jsx`, `store*.test.mjs`, `pipeline.test.mjs`, `features.spec.mjs`.
- [x] **Less data per visit (iteration 194, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 5).**
  - Measured on the 10 December snapshot (256 matches, gzip): the day was 65.6 kB, 31.7 kB without its mixed batches, which
    only one view shows. The app now asks for `mixed=apart` (the day, with `mixedBatches`), and for `mixed=only` when the
    Mixed view opens (`src/hooks/useMixed.js`), with loading and try-again states. Without the parameter nothing changes.
  - Offline: the worker keeps the mixed answer too, once opened, and drops what the earlier address saved. A copy of another
    day is refused, not shown as today's.
  - *Data use* in the menu (`src/hooks/useLessData.js`): same as browser (`navigator.connection.saveData`, Chromium only),
    less, normal. Less uses the local stand-in fonts (94 kB not downloaded, same row heights), refreshes only on request
    (or when a saved copy is shown and the connection returns), and does not start the offline worker.
  - Debt: the `/api/slate` budget in `config/budgets.json` still allows the old size. Lower it from a live measurement once
    the site is back.
  - Tests: `leg-pack.test.mjs`, `service-worker.test.mjs`, `less-data.test.jsx`, `accumulators.test.jsx`, `features.spec.mjs`.
- [x] **Losing runs on the record pages (iteration 193, 2027-01-01; PRODUCT_FEATURES of 2026-12-28, 3).**
  - *Source record* and the accumulator track records (daily, mixed, combos; per size) show the longest losing run and the
    one now, with a note that long runs are normal and never mean a win is due.
  - `losingRuns` in `shared/metrics.mjs`: half wins end a run and half losses add to it, as in the hit rate; voids and open
    ones are skipped. Order never depends on results: picks by day, kick-off, match, market (`runsReport`); accumulators by
    day, then as the day lists them. Graded picks now keep their match's kick-off; archived rows from before sort by day.
  - Statistics and answers stored before show no run rather than a zero.
  - Tests: `track-record.test.mjs`, `accumulators.test.mjs`, `source-record.test.jsx`, `accumulators.test.jsx`.
- [x] **Expected and actual in the Bet tracker (iteration 192, 2026-12-31; PRODUCT_FEATURES of 2026-12-28, 2).**
  - New section above *Highs and lows*: the wins the prices implied, the actual wins, the range luck alone gives (95 in 100,
    `kOfN`), and the total cost (staked less returned; not with several currencies). It follows the reporting period. The
    longest losing run, also in the proposal, was already there (168).
  - `expectedWins` in `shared/bet-history.mjs`. Which bets count never depends on how they ended: a lost bet is known before
    its other selections finish, so counting it early would lean the comparison towards losses. Left out, and counted in the
    note: quarter lines, estimated prices only, linked selections without one price, a void selection under one price.
  - The note says prices include the margin, that bets sharing a match widen the range, and that nothing here predicts.
  - Tests: ranges worked out by hand in `tracker.test.mjs`, `tracker.test.jsx`, a phone test in `mobile.spec.mjs`.
- [x] **Goal trends on an opened match (iteration 191, 2026-12-31; PRODUCT_FEATURES of 2026-12-28, 1).**
  - *Match statistics* shows, for each team, how many of its games this season in this competition went over 2.5 goals,
    saw both teams score, and ended without a goal against, as "7 of 11", with the same at home or away, and the days
    since its last game. Counts, not percentages; under 6 games is called a small sample.
  - `goalTrends` in `scripts/lib/match-stats.mjs` reads the results already downloaded (no extra request), on the 90-minute
    score, before kick-off only. World Cup and Euros have no home or away line (neutral grounds). A day saved before shows
    no table. About 29 B gzip per covered match in `/api/slate`. The assistant's match statistics carry the counts too.
  - The teams are the columns, so it fits 320 px. The sample data now has form, meetings and trends.
  - Tests: counts worked out by hand in `stats-provider.test.mjs`, `match-stats.test.jsx`, a phone test with long names.
- [x] **Search and the top bar during a break (iteration 190, 2026-12-31; UX_REVIEW U3, register row 8).**
  - **Cause:** the API refuses a break with 403, which `loadWithFallback` took for an outage, so it fetched the saved copy
    of the matches; search then listed them where that copy exists, or nothing without a reason where it does not.
  - `self_excluded` is now an answer, like "no such day": no saved copy is tried. While a break (or terms not yet accepted)
    holds the pages, `App.jsx` treats the slate as absent, so nothing on screen can use one a tab already had.
  - Search says "You are taking a break until ..." and offers only what is open: the support page (and published legal
    pages) and the theme. The top bar drops "Updated", the data's origin, Refresh and the builder link.
  - **Found on the way:** a tab open when the break began on another device kept its matches, and a refresh showed the
    saved ones. It now asks the server again (`recheck` in `useAuth.js`) and shows the break screen.
  - Tests: three UI tests and one browser test, and a real 24-hour break in the locally running app.
- [x] **The *Best price* table fits its column (iteration 189, 2026-12-31; register row 12).**
  - The column is about 290 px wide on phones and on desktop alike; six columns with 413 px too much (long names, 375 px)
    put EV off the side, in a box the keyboard could not scroll.
  - Each result's name now has a row of its own above four columns: price (bookmaker and implied chance under it),
    estimate, fair odds, EV. No figure was removed. It stays a real table (`rowgroup` headers, no `display` changes; row 9).
  - Both price tables sit in a `TableScroll`, so if enlarged text makes one too wide, the keyboard can scroll it.
  - **Found on the way:** "Follow <long team name>" did not wrap and made the page 16 px too wide at 320 px. It wraps now.
  - Tests: a phone test with long names at 375, 320 and 1280 px that failed before, and the table's headings.
- [x] **First and closing price on an opened match (iteration 188, 2026-12-31; PRODUCT_FEATURES 7).**
  - *Bookmaker market* now shows the chance and fair price of each result when we first saw the match's prices and at the
    last reading before kick-off, each with its time. "Latest" until the match starts, "Closing" after.
  - Both come from what was already stored (`forecasts.market`, `closing`), which are margin-free chances, so they compare
    like with like; no bookmaker is named. `marketMove` in `shared/closing.mjs` leaves out any reading it cannot date before
    kick-off. No arrows, colours or advice; the note says a change does not tell who will win.
  - **Found on the page:** opening any priced match on a phone made the whole page scroll sideways (518 px wide at 375 px):
    hidden screen-reader text escaped the price table's scroll box. Fixed; column headings now line up with their numbers.
  - The sample data has an earlier reading and a last one, so `npm run demo` shows it.
  - Tests: `closing.test.mjs`, `tests/ui/market-move.test.jsx`, and a phone test that fails without the scroll fix.
- [x] **A change of email address happens whole or not at all (iteration 187, 2026-12-31; register row 10).**
  - **Reproduced:** `updateUser` claimed the new address, then saved the account, then freed the old address. A save that
    failed kept the new address for good, and no one else could register it. **Found on the way:** an account deleted while
    another process changed its address left the new address held by no account, and lost a break started in between.
  - **Fix:** `commitIfVer` in `scripts/lib/db.mjs` (`COMMIT_IF_VER_LUA` on Redis, one server-side step): the account, both
    address entries and a break kept with the old address change together, only if the account is still as read and the new
    address is free. `updateUser` and `deleteUser` use it; `claimEmail` and `releaseEmail` are gone.
  - Addresses stuck before this fix stay held; their own account can still take them.
  - Tests: two in `db.test.mjs` that failed before, two in `db-redis.integration.test.mjs` on a real Redis (20 races between
    two processes), and a change, a refusal and a change back in the locally running app.
- [x] **The whole app on one machine, with sample matches (iteration 186, 2026-12-31; the owner asked to keep
  building without deploying and to test locally).** Deployments are paused: the branch is not merged to `main`
  until the owner says so (`docs/VERCEL_DEPLOYMENT.md`). `npm run update` builds an empty day where the sources
  cannot be reached, and the e2e server replaces the store and grading, so neither showed the real app.
  - `npm run demo` (`scripts/demo.mjs`, `scripts/lib/demo-data.mjs`): 30 invented football and 10 basketball teams,
    prices, picks and scores that follow from the date. The real code builds the days, accumulators, combos and
    mixed accumulators, saves them in Redis and grades them. Every five minutes it adds what is new. It accepts only
    a numbered database on this machine that is empty or its own.
  - **Found by running it, fixed here:** (1) the route preload asked for `cards-*.js`, a chunk Vite had removed
    because it held only CSS: a 404 on every direct opening of Results, Performance and Data sources. The plugin
    now runs after Vite's own steps and lists only files in the build. (2) The settlement objective read only
    `cron:settle`, so Service status had no answer on a server that updates itself; it now reads `settle` too.
    (3) `settle.mjs` graded by the wall clock and ignored its `now` option.
  - Tests: `tests/scripts/demo.test.mjs`, and additions to the route-preload and SLO tests. Fifteen pages at
    1280 and 375 px against the running demo: no failed request, no sideways scroll.
- [x] **One word for a bet and one for its parts (iteration 185, 2026-12-29; the rest of full review U18).**
  - The same bet was an accumulator, a ticket and a slip, and its parts were selections and legs, often in one sentence. Now: *accumulator*
    (*combo* on Combos) and *selection*, with "No. 2" for the second of a size. Code, stored data and links (`?ticket=2`) keep their names.
  - Changed in `src/`, `shared/`, push notices, share titles, CSV headings (Legs → Number of selections or Selections, Ticket → Number), and
    the prompts of the assistant and the AI summaries. Labels stored with past days are reworded when shown (`storedText`); AI summaries
    already written are not. Administrators' pages and logs still say ticket.
  - `tests/shared/wording.test.mjs` reads the text in `src/`, `shared/`, share pages and notices, and fails if a second word returns.
- [x] **The device's theme, a theme setting on phones, and plain words (iteration 184, 2026-12-28; full review U18, U20).**
  - The site always opened dark, and at 375 px only the search could change it. It now follows `prefers-color-scheme`, also when the device
    changes, until one is chosen; *Theme* (Same as device, Light, Dark) stands in the menu under *Odds format*. `public/theme.js`, a blocking script,
    sets it before the first paint (the review of PR 405 found the first version, in an async script, could come too late). Every earlier visit stored "dark" unasked, so that is kept: existing visitors see no sudden change.
  - "Slate", "provider", "settlement ledger", "retained window", "integration report" and "Redis" are gone from visitors' pages (kept in the
    administrators' ones). `tests/shared/wording.test.mjs` reads the text and strings in `src/` and fails if one returns. Data sources no longer
    lists switched-off sources as fetched every hour.
- [x] **Removing the monthly limit asks first, a started break leaves the dialog, and two skills (iteration 183, 2026-12-28; full review U21, U22; owner's request).**
  - *Remove limit* took it away in one press and only a screen reader heard so. It now asks once in a neutral tone with *Keep my limit* in focus,
    and "Limit removed." is shown to everyone. The delay before a higher limit applies is still the owner's decision.
  - After *Start my break* the dialog stayed open, ready to submit again above *Delete account*. It now closes, and the focus goes to the break
    screen's heading, or on the support page to "Your break runs until ..." (`useBreakFocus`, `src/components/SelfExclusion.jsx`).
  - Skills `release-audit` (is it ready, and what stops it; with its areas and report form) and `maintain-skills`, made from the owner's examples
    for this app. `scripts/ci/check-skills.mjs` and its test fail when one of our skills is malformed or names a file, link or command that is gone.
- [x] **"What the numbers mean" can be followed in every odds format (iteration 182, 2026-12-28; full review U16).** With fractional or
  American odds the text divided by a decimal price that was not on screen. The table now shows it under the reader's format, and the text does
  the sum for one row (1 ÷ 2.10 = 47.6%). "About 1 in N" is left out above 40%, where rounding made 60% "about 1 in 2".
- [x] **Data sources says why the BetPredict Model is off (iteration 181, 2026-12-28; owner's question).** The row read "Not available", "No fitted
  model yet", like a fault. It now says "Switched off for now" and "Still being tested. It gives chances only for leagues where tests show it
  beats bookmakers' prices, and none has passed yet." Words only: the model, its gate and its 200-match rule are unchanged, as the
  owner decided the same day to leave the model in its current state.
- [x] **An open bet no longer reads as losing, and the day and the kind are two choices (iteration 180, 2026-12-28; full review U19 and U15).**
  The tracker said "0/4 won" for a new bet; it now counts won, lost, half won, half lost, void and pending (`legCounts`, shared with
  the history below it). On Accumulators "Today" and "Combos" were both on in one group named "Day": now a "Day" group and a
  "Kind of accumulator" group (Daily, Mixed, Combos), one on in each; Mixed spans three days, so no day is on. The two groups share a row from
  360 px, so the ticket starts where it did (iteration 114); at 320 px the kinds take a row and it starts 60 px lower.
- [x] **Every copied bet ends with the warning, and no price-implied chance for linked legs (iteration 179, 2026-12-28; full review U17 and U14).**
  `COPY_NOTE` ("An estimate, not a guarantee. 18+.", `shared/slip.mjs`) is the last line of a copied accumulator and combo, and of a
  builder or assistant copy without combined odds, which had none either. `slipSummary` gives no `impliedChance` when legs share a match, unless the
  bookmaker's one price (`totalOdds`) is given: it multiplied linked legs as if unrelated, beside "Estimated chance —". The builder,
  the comparison and the assistant all read that field.
- [x] **A missed daily job runs later the same day (iteration 178, 2026-12-28; full review G13).** The backup and the unused-account
  check have one call a day; a call that met the hourly run's lock answered 200 `skipped`, and nothing tried again until the next day.
  Vercel does not retry a failed or undelivered call either. New `POST /api/cron/<task>-missed` (`CRON_DAILY`, `server/cron.mjs`) runs
  the job only when none started on this local day succeeded, under the same lock; two schedules call it hourly from 05:00 to 09:59.
  A daily job skipped at the lock is logged as a warning. The plain path still always runs, for a backup made by hand.
  4,464 scheduled runs a month of the 5,000 allowed.
- [x] **Recovery codes spent once, and no selection twice (iteration 177, 2026-12-28; full review G12 and G10).** The sign-in wrote
  back the two-step record it had read earlier, so of two recovery codes used at once one stayed listed and worked again after a day,
  and a code used while two-step sign-in was being turned off turned it on again. `updateUser` now takes `mfaUse` and applies it to
  the current record inside the compare-and-set step, only while the secret is the same; otherwise the code is refused. New recovery
  codes go the same way. In the builder a leg's list leaves out selections other legs have, `replace` and the assistant's
  `replace_selection` refuse them, and `sanitizeSlip` keeps a selection once, except in a bet already placed. Each new test failed
  without its fix.
- [x] **Combos: no match in two tickets, and lost tickets replaced (iteration 176, 2026-12-28; owner's requests).** The owner chose
  no repeats over eight tickets on a quiet day, so 175's repeated pairings and its two notes are gone before a day was built with them.
  `ticketSizes` (`shared/match-combos.mjs`): pairs first, 16 matches for eight tickets, five of each size from 25. `refillCombos`:
  a ticket whose match left the slate goes, one with a postponed match stays; below eight others, pairs are added from matches
  still to start and in no ticket, with `addedAt` shown on the card. `combos.last` keeps the highest number given, so an old
  share link cannot open another ticket. Before, new combos were built only when none were left, and numbered from 1 again.
- [x] **At least eight combo tickets (iteration 175, 2026-12-28; owner's request).** There were up to three tickets a size with no
  match twice in a size, so six at most and one on 28 December (two matches). `pairings` (`shared/match-combos.mjs`) makes up to five
  a size that way, then, below eight, pairs matches anew: the size with fewer tickets, the least used matches, the likeliest. Four matches
  give 8, three give 4, two give 1. Combos cover 12 competitions, so a day with fewer than four such matches still has fewer.
  The page says a match can be in several tickets, which then lose together; so in the combos' record, tickets of a quiet day
  are not independent of each other (each selection is still counted once a size); a note beside the record says so.
- [x] **Failed sign-ups and late notices (iteration 174, 2026-12-28; G8 and G9).** `createUser` claimed the address for good, then
  wrote the account and its index entry separately, so a failure in between left "already registered" with no account. The claim now
  lasts 60 s and is made permanent in the same transaction as the account; a failed write gives it back at once. A notice's
  time to live was up to the first match, or 6 hours for accumulators: both are now capped at 23:00 on the device, and accumulators at the end
  of the slate's day. A break begun after a notice was handed to the push service still cannot recall it. Tests: `db.test.mjs`
  (both adapters), `push.test.mjs`; the claim also checked on a real Redis.
- [x] **Starting a break (iteration 173, 2026-12-28; G6 and G7).** Two breaks chosen at once were each computed from the account as
  first read, so the one saved last won, even 24 hours over a year. `nextUser` (`scripts/lib/db.mjs`) now keeps the later of the
  running and the new end, inside the compare-and-set step; only null, which no route sends, clears a break. `/self-exclusion` has its own limit
  (30 per 15 minutes per account) instead of sharing the password and code routes' 10. Tests in `tests/server/self-exclusion.test.mjs`
  failed before the change.
- [x] **Data sources and Performance on phones (iteration 172, 2026-12-28; rest of U7).** At 375 px the providers' table was
  999 px wide, settlement coverage 697 and the backtest breakdowns 565 to 585. Their rows are now cards (`cards.css`,
  `cards-table--figures`: each figure under its column's name), the probability scores' too. A source record without prices keeps its
  three-column table, which fits. `e2e/ease-of-use.spec.mjs` fails if a table on either page is wider than its panel at 375 or 320 px.
- [x] **Ease of use (iteration 171, 2026-12-28; U4 to U10, U12, U13).** Account forms keep the focus on their button while the
  server answers (`aria-disabled`), then move it to the field or message (`src/hooks/useFocusAnswer.js`); closing an account
  dialog whose opener is gone goes to the account button (`useFocusTrap`). `NumbersLink` stands on six pages and in the
  opened match; the menu is tighter on low screens, shows a lighter lower edge while there is more, and scrolls to the current
  entry. Results and the opened match are cards on phones (`src/components/cards.css`); other tables fade (`data-more`), and
  the hit rate is second on Sports and the accumulators' record. Match teams are headings and buttons name the match.
  Helplines first; "help" finds them. The combos page says why its chances differ. Failed statistics are named as such
  on Accumulators, Sports and Performance. Field edges are 3.3:1 or more (`--field-line`). The Confidence column shows only when a pick
  has one (none of 4,766 live picks does). `tests/ui/ease-of-use.test.jsx`, `e2e/ease-of-use.spec.mjs`.
- [x] **Combined picks, sports and consecutive days (iteration 170, 2026-12-28; G1, G2, G4, G5).** `unsettleable` returns
  'combined' for a second or qualified condition, so such a pick is void, never a ticket leg, and has no closing-line value. A
  correct score that names the away side is read its way round; more than one score is void. Results carry their sport
  (`resultKey`). Two dates from one source are two games, and basketball and cricket need the exact day when a start time is
  stated. Old and new grading agree on all 4,766 live picks (6,162 grades), so nothing stored needs correcting.
- [x] **The assistant's help link and a privacy warning (iteration 169, 2026-12-28; C10, C1 in part, U11).** It points to our own
  support page, does not build bets for someone in difficulty, and asks people not to type personal details.
- [x] **Losses beside wins (iteration 168, 2026-12-28; U2).** Bet tracker "Highs and lows", the amount lost in the notice, and
  Overview's latest settled bet, whatever its result.
- [x] **Bets that vanished, and the hit rate with voids (iteration 167, 2026-12-28; G3, G11, U1).** The account's list is
  merged with what was tracked meanwhile (`mergeLoaded`); a failed save stays, says so (`SyncProblem`) and is sent again.
  `rateN` counts won and lost only (10 December showed 53% for 31 of 56, which is 55%).
- [x] **Full review (iteration 166, 2026-12-28).** Four background agents reviewed the code, the pages, the product and the
  go-live rules; the four files are in `docs/research/2026-12-28-*.md` and the ordered list is in the register above. The main
  findings were run again or read in the code. No application code changed.
- [x] **A break holds at the CDN for every spelling of an address (iteration 165, 2026-12-28).** Checked live after 164: with the
  break cookie the CDN still answered `/api/Slate`, `/api/slate%2F`, `/api/accumulators%2Fhistory`, and the function's own
  address (`/api`, `/api/index`, `/api/index.mjs` with `?__path=slate`). The redirect in `vercel.json` now covers every `/api`
  address except what a break leaves open (sign-in and account, admin, the schedules, the service checks), so a new route or
  spelling is refused without being listed. A test compares the exceptions with `EXCLUSION_OPEN` in `server/app.mjs`.
- [x] **A break also holds at the CDN (iteration 164, 2026-12-28).** Code review F10, the last open finding of 2026-12-22,
  confirmed live: with the `bp_break` cookie, `/api/slate`, `dates`, `stats`, `backtest` and `accumulators/history` came from
  Vercel's cache with status 200, because the function that refuses them never ran. `vercel.json` now redirects those
  addresses, for a browser with that cookie, to `/api/on-break`, which is never cached and answers 403 `self_excluded`
  (Vercel applies redirects before its cache). A test compares the rule with every route that sends `PUBLIC_CACHE`.
  `Vary: Cookie` would have ended the caching for everybody. Limit: a signed-in account whose break began on another device
  gets the cookie with its first uncached request, which the app makes on opening.
- [x] **The keyboard keeps its place when an item is removed (iteration 163, 2026-12-28).** The other half of 162. After a
  removal the focus goes to the item beside it (`besideItem`), and to the list's title when it was the last: selections,
  saved accumulators and conversations. It goes to the item and not to its delete button, so Enter held down does not go on
  deleting. Also: Clear and Undo when they switch themselves off, a dismissed notice, an unfollowed team, the assistant's
  undo, and a conversation's rename.
- [x] **The keyboard keeps its place when a pressed button gives way (iteration 162, 2026-12-28).** Measured: after *Track as
  placed* (accumulators, combos, builder) and after saving or cancelling a form in the tracker, the focus was on the page's
  body. `useFocusAfter` moves it after the next render: to *View in Bet tracker*, described by the "Tracked" text; or to the
  button that opened the form, else that bet's row, else the list's filter. Buttons that remove their own row: iteration 163.
- [x] **A number that was not used stays with its bet (iteration 161, 2026-12-28).** Found in review of 160: an unusable stake
  or price stayed in its box, with its message, when another bet with that box empty was opened, because the empty value had
  not changed. `useSlip` now counts each time another slip takes this one's place (`loads`: open, clear, undo, loaded legs,
  another tab, other selections from the assistant) and the boxes start afresh on it. Saving is not counted, so nothing typed vanishes then.
- [x] **The builder says when a number is not used (iteration 160, 2026-12-28).** A stake or price outside its limits was
  dropped in silence; typed past the limit, it was even wiped from the box, because the box compared the slip's (empty) value
  with the raw number. `NumberField` now takes `min` and `max`, keeps what was typed and says it is not used and what is
  allowed: at once for what can never become usable, after 0.8 s for what may be unfinished ("1" of "15", "10,").
- [x] **One price for the whole bet in the builder (iteration 159, 2026-12-27).** Iteration 158 let only the tracker take it.
  *Total odds* beside the stake sets `totalOdds` on the slip (`setSlipOdds`): combined odds and return use it, saving and
  tracking keep it, and changing a selection or a leg's price clears it. Its limit is 1,000,000 (`isValidTotalOdds`), not a
  single selection's 1,000, which refused a long accumulator's price. The tracker's history heading now names the combos.
  The first real combo was posted on 28 December (Maritimo v SC Braga, FC Porto v Nacional; estimated 21 %).
- [x] **Combos in the bet tracker, its history and share links (iteration 158, 2026-12-27).** A tracked combo's legs carry no
  price: multiplying three linked fair prices would overstate the return. A saved bet can now hold one price for all of it
  (`totalOdds`, in `slipSummary`, `settleSlip`, the database's audit trail and revision, sync and backup), entered with *Add
  odds* in the tracker; without one a won bet shows no return. With a void match the return stays open (bookmakers re-price),
  to be recorded as a cash-out. Changing a selection in the builder drops the price. The ticket keeps the goals behind it, so
  the tracked bet shows the same joint chance. `/share?...&view=combos` opens on its combo or says it is not here;
  `/api/accumulators/history?kind=combos`. Tests: `tests/shared/combo-bets.test.mjs`, tracker, match-combos and share tests, e2e.
- [x] **Same-match combos from the season's results (iteration 157, 2026-12-27).** Owner's request, with a bookmaker's "Build
  a Bet" as the example. `shared/match-combos.mjs`: attack and defence from this season's results (14 average games mixed
  in), a score matrix, and three non-redundant selections per match by their lift over an average match; two or three
  matches a ticket, up to three tickets a size, posted once a day.
  Walk-forward test on 1,049 Premier League matches (2023 to Dec 2026, only earlier results of the same season): combos
  estimated 40.7 %, won 41.5 %; quarters 36→33, 39→35, 42→45, 46→52 %; Brier 0.2377 against 0.2427 for always saying the
  average. A small edge over the average, no evidence of beating bookmakers' prices; other competitions are untested.
  Not included: cards, corners and "2 up". On the same data a team-history model for cards hardly beat the league average
  (over 2.5 cards: 0.1872 against 0.1892; both teams carded: 0.1777 against 0.1746, worse), and the live site has no
  permitted source to estimate or grade them. Found on the way: `settleTip` voided every Double Chance pick; fixed.
  New debt: a combo cannot be tracked as placed, shared by link or listed in the tracker's history (closed in 158); cards need a data source.
- [x] **Share link for accumulators (iteration 156, 2026-12-27).** PRODUCT_FEATURES 10. *Share link* on a posted ticket (not a
  provisional one, which still changes) gives `/share?date&size&ticket[&batch]`: `server/share.mjs` answers with a title and the
  site's picture for a chat preview, and `public/share.js` opens the ticket. No pick, price or chance in the preview, and no
  database read. A link whose ticket or batch is not there says so instead of showing another silently. Also: the data
  download lists the monthly limit once. Left out: a picture drawn per ticket. Tests: `share` in tests/server and tests/ui.
- [x] **A person's own monthly limit in the bet tracker (iteration 155, 2026-12-27).** PRODUCT_FEATURES 9. A chosen amount and
  currency, shown beside every stake placed this calendar month; the bets the sum leaves out are counted. It blocks nothing,
  never shows an amount "left", offers help past the limit, and asks again after 30 days. In the account
  (`user:{id}.spendLimit`, `POST /api/auth/spend-limit`) when signed in, else in this browser (`betpredict.limit`); the two are
  never mixed. In the data download, the privacy draft and `deleteUser` (part of the account record); not in logs or the
  administrators' list. Tests: `spend-limit` in tests/shared, tests/server and tests/ui.
- [x] **"What the numbers mean" page (iteration 154, 2026-12-27).** PRODUCT_FEATURES 6. `/numbers` explains chance, the
  bookmaker's margin, fair odds and EV, accumulators, ranges and small samples, and the closing price. Every figure is
  computed by the app's own functions (`demargin`, `valueAt`, `compoundedMargin`, `wilson`), and prices follow the odds-format
  switch. No betting advice, and it links to help. The file is named after its path so that the build preloads it (review of the
  pull request; now tested for every page). `tests/ui/numbers.test.jsx` checks the sums and the claims made of them.
- [x] **One go-live checklist (iteration 153, 2026-12-27).** `docs/GO_LIVE.md`: seven stages in order, each step with who does
  it, what it holds up and whether it blocks the launch; gathered from this register, the compliance research, LEGAL_PAGES,
  OWNER_ACTIONS and the code. `tests/scripts/go-live.test.mjs` fails when a source becomes restricted, a legal gap is
  added, or a step is ticked that the code contradicts. The terms of Vercel, football-data.org, TheSportsDB and OpenRouter
  were seen only through a web search, not read in full; the checklist asks the owner to confirm them.
- [x] **Three follow-ups on notices to a phone (iteration 152, 2026-12-27).** From the review of iteration 151.
  - A notice naming several matches was kept by the push service until the last one started, so a phone that was offline
    could get it after the first had. It is now dropped when the first starts; such a phone gets none for the later ones.
  - A match notice closed in the app is not sent to the device: `matchesSeen` goes with the other choices, checked and
    capped at 100, and only while match notices are on. It is in "Download my data" and the privacy draft.
  - Signing in again on the device resumes them, as before; the text by the switch now says so.
  - Also tested now: the hold on the day after a lost bet, and its end a day later.
- [x] **Opt-in notices to a phone while the site is closed (iteration 151, 2026-12-27).** The two in-app notices of iteration
  146, by Web Push. One box under a notice that is on; the browser is asked only when it is ticked.
  - Signed in only: a break then holds on every device, and each device belongs to its sign-in, so signing out, a changed
    password or a deleted account ends it. On an iPhone the switch says to install the app first (Apple's rule).
  - Not sent: to an account on a break or blocked, from 23:00 to 08:00 by the device's clock, or while a tracked bet with a
    selection today or yesterday is lost. The text names matches, times and a count; no price, chance or pick.
  - `POST /api/cron/notices` runs at :11 and :41 (4,154 runs a month of 5,000), outside the refresh lock. A notice is claimed
    with SET NX before it is sent, released if sending fails; a dropped subscription is deleted. Only the four browser makers'
    push hosts are ever called (the address comes from the visitor), without redirects. Logs hold counts and hosts only.
  - The signing keys are made on first use and kept in Redis, so there is nothing to set up; `PUSH_NOTICES=0` stops it all.
    `deleteUser`, "Download my data", the key registry and the privacy draft (a new recipient: the browser makers) cover it.
  - Tests: `push.test.mjs`, `push-switch.test.jsx`, the worker's, and an e2e in which the real worker shows a delivered message.
    Not tested: a message through a real push service to a real phone. Limits: with Vercel's delay of up to 15 minutes a
    match may be announced only minutes before it starts; turning a break on does not take back a notice already delivered.
- [x] **Main script trimmed: 118.3 to 114.2 kB gzipped (iteration 150, 2026-12-27).** About 4.3 kB of its 118.5 kB budget is free again (190 B before).
  - An opened match's contents (`MatchDetails.jsx`, 6.9 kB with the EV figures and statistics, which were two more
    downloads) are fetched as soon as a match list is on the page, so they are there when a match is opened; a failed
    download offers "Try again". `lazyParts` gained `load` for this.
  - The Tracker's reports moved from `shared/slip.mjs` to `shared/bet-history.mjs`: a module is never split between
    chunks, so the main script carried them for one page.
  - No behaviour changed. The size analysis is now a script in the betpredict-web-vitals skill. Next candidates: the
    backup file functions in `useSlip.js`, `DaySwitch`.
- [x] **A break holds from the first paint, and one download of the day (iteration 149, 2026-12-26).** Both found checking 148 live.
  - The break screen waited for `/api/auth/session`; with a 1 s answer the matches showed meanwhile. The end of a break this
    browser remembers (`betpredict.break`) is now the starting state, lifted when the server says there is none. The first
    visit after a break begun on another device still waits for the answer.
  - CI found that offline the notice about the saved matches still stood above the break screen; it no longer does.
  - `/api/slate` (or `/api/dates` on Results) was asked for twice whenever the app started before `preload-slate.js`: usual on
    return visits, as only that script is asked for again. Older than iteration 148 and the same without its worker. The
    script now does nothing once the app is on the page. Measured at the server through a relay: 2 requests before, 1 after.
- [x] **Installable, and opens offline (iteration 148, 2026-12-26).** A web app manifest with icons, "Install the app" in the
  menu (the browser's own offer, kept until asked for; steps for iPhone and iPad; not shown during a break), and a worker
  the build writes to `dist/sw.js` (`scripts/lib/service-worker.mjs`, started 5 s after a page has loaded).
  - The network always comes first. Only when a request cannot be made are the page and today's matches read from what was
    saved; then the top bar reads "Offline" and a notice gives the day and the time saved (origin `saved`). They are read
    again when the connection returns. No account data is ever saved: other `/api` requests are left alone.
  - A break holds offline: this browser now remembers its end (`betpredict.break`), also when the server is down.
  - Taking it out again: `offlineWorker({ retired: true })` in `vite.config.js` (docs/OPERATIONS.md).
  - Tests: worker unit tests, and `e2e/offline.spec.mjs` through a relay that is really cut (Playwright's offline switch
    does not reach a worker's requests). Other specs block workers, which would answer before `page.route`.
  - Limits: a very slow connection still waits rather than showing the saved copy; a break begun on another device is not
    known offline; not tried on a real phone. The main script has about 170 B of its budget left. Push notices (iteration 146's note) can now be built on this.
- [x] **Do a source's percentages come true? (iteration 147, 2026-12-26).** The source record page compares the chance a
  source gave its picks with how often they won: overall in a sentence, then in ten-point bands with counts, 95%
  intervals and "small" below 30 picks (`chanceReport`, `sourceReport`; `chances` in `/api/source-record`).
  - Found first: none of the 2,221 live tips of ten days stated a chance. Only Statarea publishes one, on the page already
    read; it is now kept with its tip (`statedChance`) when the page's 1, X and 2 boxes add up to about 100. The other
    sources' pages say there is nothing to check.
  - Not republished per match: `withoutStatedChances` drops it from `/api/slate` and the static snapshots. The archive
    keeps it (`chance` on a ledger row; older rows have none). Statarea's `terms` record says what is kept.
  - Limits: counting starts with the first run after deployment, so it reads "none has a result yet" at first; the parser
    was tested on the page saved 2026-12-07, not on the live site.
- [x] **In-app notices (iteration 146, 2026-12-26).** Two, each off until turned on beside what it is about: a followed match
  starting within the hour (switch in Overview's "Following"), and the day's accumulators posted (switch on Accumulators).
  They sit under the top bar like the settled-bets notice, name the facts only (no price, chance or pick), and stay closed
  once closed. Rules from the product review: none during a break or on the support page, and neither in a visit that
  reports a lost bet (an account's bets are waited for first). `useNotices.js` keeps the choices (`betpredict.notices`).
  - Fixed on the way: the settled-bets notice could still show on the break screen in a tab open when the break began.
  - Overview's list of recently updated sources loads on demand, which left the main script about 1.1 kB of room.
  - Limits: only while the site is open; a start without a stated time zone cannot be timed, so it is never announced;
    a visit opened directly on another day knows today's slate only once today is shown. Email and push need a mail
    service (B-12) and the PWA.
- [x] **Follow a competition (iteration 145, 2026-12-26).** An opened match has a third Follow button where a source names the
  competition. "My teams" is now "Following": one filter (still `?teams=followed`) and one Overview panel (the first 8 matches)
  for teams and competitions; a followed competition's name and star show in the row. Kept in the browser beside the teams
  (`betpredict.teams`, entries with `kind: 'competition'`). Sources write one competition in several ways, so
  `shared/competition.mjs` `competitionKey` joins the ones seen live (country, organiser, group or round left out).
  The main script was 544 B over budget: the Follow controls (`following.jsx`) and the settled-bets notice now load on demand
  through `src/lib/lazyPart.jsx`, early for those who use them; the script is a little smaller than before.
  - The review of its pull request found two faults, fixed before the merge: names without Latin letters all had one key,
    and a part that failed to load stayed away for the visit (it now offers to try again).
  - Limits: a match whose source names no competition (more than half of nine live days) has no such button and is not found;
    a name not known to be the same counts as another ("Romania Liga I", "ROMANIA - SUPERLIGA").
- [x] **Statarea's item count is its own day's (iteration 144, 2026-12-26).** `scrapeStatarea` puts today's and the coming
  days' entries in one map; when validation dropped or trimmed any entry, `withCheck` counted everything accepted, so Admin's
  "Items" and the drift check (which compares it with the last run) read too high. And a day whose every entry was malformed
  still read "Retrieved" when a coming day was fine. The scraper now says which entries belong to a coming day (`later`),
  and `checkFeed` (`scripts/lib/feed-validation.mjs`) counts each day alone; a day that lost all its entries is an error.
- [x] **The automated review cannot post its summary before it opened every changed file (iteration 143, 2026-12-26).** The three
  review runs on pull request 369 each left changed files unopened, so the check was red with nobody sent back to read them.
  `check-review.mjs before-summary` now runs inside the review as a PreToolUse hook (`settings` in `claude-code-review.yml`):
  it refuses `gh pr comment` and names the unopened files. The hook and the check after it run the script as it is on `main`,
  so a pull request cannot rewrite its own check. Tried with a real reviewer in a scratch repository: refused twice, it opened
  the rest, then posted. That run also read files with `cat`, which the record check does not count, so the runs on 369 may
  have read some files that way.
  - Debt: opening is not reading: a Read of a few lines counts. The first real pull request after this one shows cost and time.
- [x] **Admin names the days a source was not fully read for (iteration 142, 2026-12-25).** Statarea is read for today and
  the days ahead; a failed page for a coming day was in the run's report as text no page read, under a green "Retrieved".
  `scrapeStatarea` now reports the dates (`daysMissed`), and Admin shows "Partial" and "Not fully read for: ..." in Sources,
  Data quality and a run's details. A page also lists some matches of a neighbouring day when the site's zone differs (production is
  served New York time), so each day that lost any page is named, today included (found in the pull request's review). The stored status stays the source's own day's, which drift detection compares.
  - Debt found: when validation drops an entry, Statarea's item count then included the coming days' (closed, iteration 144).
- [x] **The automated review has its own instructions (iteration 141, 2026-12-25).** The ready-made plugin posted "No issues
  found" after seconds. `.github/workflows/claude-code-review.yml` now tells the reviewer what BetPredict is, to read the
  whole diff, open every changed code file and look up its users, and where to look hardest; it always ends with a summary of
  what it checked. `scripts/ci/check-review.mjs` also reads the run's own record and fails when the diff or a changed code
  file was not opened. The instructions stay in the workflow because the review app only accepts that file as it is on `main`.
  - Not proven until the first pull request after this one: a change to the workflow cannot be tried on its own pull request.
- [x] **Review of the nine changes merged without one (iteration 140, 2026-12-25).** Pull requests 352, 354, 356, 357, 358,
  360, 361, 363 and 365, read by the same author; the accounts and terms code (363, 365) had no fault found.
  - Fixed: the bot guard compared addresses exactly, so `/api/stats/` and `/api/STATS` passed it and its burst limit
    (`server/bot-guard.mjs`). 358 put `/api/source-record` behind it with the same gap. The automated review had reported
    this on pull request 270 on 2026-12-18 and it was missed; its other two line comments (289, 311) were fixed at the time.
  - Fixed: Escape with one dialog over another closed both (`src/hooks/useFocusTrap.js`; seen live: palette over sign-in).
  - Fixed: a source whose picks are all in the archive was headed "The last 0, newest first".
  - Checked by script: fractional and American odds for every price from 1.01 to 50.00 are within a cent of the decimal one.
  - Debt found: a failed read of Statarea's page for a coming day showed only in the log (closed, iteration 142).
- [x] **A green review check means a review was posted (iteration 139, 2026-12-25).**
  - Found: 9 of the pull requests 352 to 365 had a green `claude-review` and no review (352, 354, 356, 357, 358, 360, 361, 363,
    365). The review plugin first asks a small model whether a review is needed, and ends without a word if it says no.
  - `scripts/ci/check-review.mjs` runs after the review and fails unless the review app posted a summary or a line comment
    during that run. Tried on real pull requests: 364 passes, 365 fails.
  - The prompt now tells the plugin not to skip, and a newer commit cancels the review of the older one.
  - Limit: it proves that a review was posted, not that it was thorough.
- [x] **Time limit for unused accounts (iteration 138, 2026-12-25), off until the owner chooses the period.**
  - `createSession` records each sign-in in `users:lastused`. Sessions end after 30 days, so that is enough to know when an
    account was last used, without a write on every request; the 30 days are added to the period.
  - `deleteUnusedUsers` (`scripts/lib/db.mjs`) never deletes administrators, blocked accounts, accounts on a break or
    signed-in ones; at most 50 a run; a period under 12 months is refused. Run by the `accounts-daily` schedule (04:45,
    after the backup), `POST /api/cron/accounts`.
  - The period is one constant, `UNUSED_ACCOUNT_MONTHS` (`shared/legal.mjs`), read by the job and by the privacy page and
    PAIA manual, so they cannot disagree. Null: nobody is deleted.
  - Tests: `tests/server/unused-accounts.test.mjs`.
- [x] **Draft PAIA manual (iteration 137, 2026-12-25), for administrators only until the legal pages are published.**
  - `/paia` (`Paia` in `src/pages/Legal.jsx`) follows the Information Regulator's template for private bodies. The template,
    guide, forms and fees were read on the Regulator's site; `docs/LEGAL_PAGES.md` lists where each rule comes from and what
    the lawyer should check. The small-company exemption ended on 31 December 2021 (guide 9.2.3, 9.2.4).
  - The tables of records and recipients are shared with the privacy page. Five new gaps in `DETAILS`: phone, postal address,
    guide languages and the business's own records (owner), records under other laws (lawyer); 18 in all.
  - Publishing rehearsed: only the missing-details test fails. The main JS was then 31 B over its budget, so the footer
    now builds all its links from one list (`FOOT_LINKS`).
- [x] **Accepting the terms of use (iteration 136, 2026-12-25), off until the legal pages are published.**
  `LEGAL_PUBLISHED` switches it on with the pages; `TERMS_VERSION` (`shared/pages.mjs`) is the version
  asked for. Sign-up then needs a ticked box, checked by the server too. Any other account sees the
  question (`HoldScreen.jsx`) in place of the pages on its next visit, after a running break. Each
  account keeps every version it accepted with the time (in "Download my data"). The app sends the version it
  showed, so a page opened before a change cannot accept terms its reader never saw.
  Dress rehearsal with the switch on (all unit tests, and the desktop and phone browser tests): it
  first broke five older tests and four browser journeys, and put the main script 47 B over budget. All
  fixed, so now only the test for the 13 missing details fails on publishing.
  - Debt: the API does not refuse an account that has not accepted (signed-out visitors can read the
    same data). With the pages published the main script is about 10 B under its budget.
- [x] **Change an account's email address (iteration 135, 2026-12-25; from the draft privacy page).**
  `POST /api/auth/email` and a form in Account settings: the password, and a code with two-step sign-in
  on. Every other session ends. A taken address is refused before a code is spent. A running break
  stays with the account and is kept for the old address; an address kept by someone's break is
  refused, except going back to one's own.
  Fixed on the way: `updateUser` read and wrote the whole record with nothing between, so two updates
  at once lost one (reproduced: a break lost to an email change) and one landing after a deletion
  brought the account back. It now writes only over the version it read (`setJsonIfVer`, as saved
  accumulators do) and tries again. `getUserByEmail` ignores an address its account has left.
  - Debt: an address left by a change cut off between its two writes stays reserved (it signs nobody
    in) until that account takes it again; the address is not verified, and the old one is not told
    (B-12, email delivery).
- [x] **Draft legal pages (iteration 134, 2026-12-25; GO_LIVE_COMPLIANCE "can be built now" 1 to 3).**
  Privacy, Terms of use, and Cookies and browser storage, in `src/pages/Legal.jsx`. The facts come
  from one module, `shared/legal.mjs`; `tests/scripts/legal.test.mjs` fails when the code gains a browser
  key, a cookie or a Redis key family that is not listed. What only the owner or their lawyer can say
  is a marked gap, never a guess. Until `LEGAL_PUBLISHED` is true the pages are for administrators and
  "not found" for everyone else (a real 404 from the server); a test refuses publishing with a gap
  left. Found on the way: backups are in France (`cdg1`), not the US as the review said, and a
  deleted account stays in them for about 30 days; both are in the draft.
  The main script was 176 B over its budget with the new routes, so the "no predictions for this
  date" screen (`MissingSlate.jsx`) now loads on demand; the budget is unchanged.
- No automated Web Vitals regression check: the iteration 11 numbers come from a one-off
  Playwright measurement. A CI job (Lighthouse CI or a Playwright spec with CLS/LCP ceilings
  on the throttled profile) would keep them; it needs a stable runner to avoid flaky timing.
- [x] Done (iteration 69, 2026-12-22): `e2e/vitals.spec.mjs`, its own Playwright project
  (`vitals`), so `npm run e2e` and the CI e2e job run it. Each of the 12 public pages loads in a
  fresh 375 px touch context on the audit profile (CPU 4x slower through CDP, 150 ms latency,
  1.6 Mbps down / 750 kbps up), from the production build, with the run's pinned clock.
  PerformanceObservers installed before any app script record LCP and CLS; the page is read
  once its loading states are gone, fonts are ready and 750 ms have passed. Ceilings live in
  `config/budgets.json` `webVitals`: LCP 4,000 ms and CLS under 0.1. A page over a ceiling is
  loaded once more and judged on its better load, so one slow paint on a shared runner does
  not fail CI. Each page's figures are printed as a `vitals` line and attached as
  `vitals.json`. First run here: LCP 1.53–2.09 s (Analytics the slowest, Builder 1.94 s), CLS
  0.005–0.062 (Builder the highest). Tightening the ceilings to 1,650 ms and 0.02 failed it on
  Insights, Accumulators and Builder, as expected.
  - Debt: the e2e server answers from memory on localhost, so LCP here is the client's share
    (script, render, fonts) and not the production API's latency; `npm run smoke:prod` checks
    that separately (API p95). Record the CI runner's figures over a few runs, then lower the
    LCP ceiling towards them (about 3 s) once the spread is known. First CI run (PR #297): LCP
    1.30–1.80 s, CLS 0.005–0.095, the Builder's 0.095 close to the ceiling (fixed in iteration 70).
- [x] Done (iteration 70, 2026-12-22): the Builder page no longer jumps when the assistant's
  status arrives. Its "Build with the assistant" button rendered only once `/api/assistant`
  answered; at 375 px it wraps to a row of its own, so it pushed the whole builder down 56 px
  (0.056 of the page's 0.062 CLS here, 0.095 on CI). While the status loads (`onAsk` undefined)
  a hidden, `aria-hidden` copy of the button holds its place, as the Overview's quick actions
  already did; when the assistant is off (`onAsk` null) nothing is kept. Builder CLS 0.062 ->
  0.008 on the vitals profile. Tests: a unit test (held while loading, dropped when off) and an
  e2e test at 375 px with `/api/assistant` held 1.5 s (fails on the old code: grid 157 -> 213 px).
- [x] Done (iteration 71, 2026-12-22): traced the Builder's remaining shift on CI (0.045 after
  iteration 70, 0.008 locally) and narrowed the font-swap shift.
  - Tracing: the vitals log now names each shift of 0.005+ (when, how much, which elements, top
    and height before -> after), the web fonts' load time, the machine's local fallback fonts,
    and the fallback faces' width against Barlow per weight with the browser version.
  - Cause: the web-font swap. On CI the Builder's "Combined odds…" notice re-wraps at 2.1 s, just
    before the fonts finish loading, and the Overview, Insights and Tracker move 17-19 px at the
    same moment. Both machines fall back to Liberation Sans (metric-compatible with Arial).
  - Fix (`src/styles.css`): one size-adjust per family had left the fallback 1-3 % narrower than
    Barlow at weights 500 and 600. Each weight range now has its own fallback face sized to
    Barlow's rendered width, and 550+ use the local bold instead of a synthesised one:
    fallback/Barlow within 0.1 % at 400, 500 and 600 for both families on Chromium 158. Local
    CLS: Insights 0.023 -> 0.008, Overview 0.011 -> 0.005, Sources 0.010 -> 0.005, Builder 0.007.
    On CI, Sources 0.026 -> 0.009; the others unchanged within noise (Builder 0.040-0.045).
  - Debt: CI's Chromium (160, Playwright's own build) draws both Barlow and the size-adjusted
    fallback at different widths from Chromium 158 (Barlow 400 1,790 vs 1,755 px on the same
    text, its fallback 1,687 vs 1,753 px; plain Liberation Sans 1,837 px on both), so fallback
    sizes cannot match every engine. All pages stay under the 0.1 ceiling (CI's largest 0.045).
    Removing swap shifts everywhere needs `font-display: optional` (no swap once text is drawn:
    a first visit on a slow connection keeps the fallback font until reload) or a preload of the
    two main faces (about 350 ms later first paint in iteration 11). That is a design choice for
    the owner.
  - Decision (2026-12-22, the owner asked Claude to choose): keep `font-display: swap`. The swap
    shift is at most 0.045 (CI), under half the 0.1 ceiling, and only a first visit can see it:
    later visits draw Barlow from the browser cache. `optional` would show a first visit the
    fallback for its whole session, and a preload delays every first paint. Revisit only if the
    vitals check reports a page's CLS over 0.07 with the shift at the fonts' load time.
  - `e2e/smoke-faults.spec.mjs` S02-2 fails in this container's Chromium 158 with or without
    these changes and passes on CI; not investigated.
- The Builder page's LCP (2.4 s throttled in iteration 11; 1.7–1.9 s here and 1.5 s on CI in
  iteration 69/70) is the "Combined odds multiply the legs' prices" explainer, painted once the
  slate and the builder chunk both arrive. It is within the ceiling; inlining the first slate
  summary would bring it down further.
- The web client's `ApiError` ignores `detail`/`type`; it reads the legacy `message`/`error`
  members. Fine today; switch when the legacy members are retired.
- [x] Done (iteration 73, 2026-12-22): the web client reads the standard members first.
  `shared/problem.mjs` `readProblem(body)` gives { code (from `type` when it is
  `urn:betpredict:problem:<code>`, else `error`), message (`detail`, else `message`), type,
  requestId }; empty or non-text members count as missing. `apiCall` (src/lib/http.js),
  `fetchJson` (src/lib/api.js) and the assistant client use it, and `ApiError` now carries `type`
  and `requestId`. `PROBLEM_URN` and `problemType` moved to shared/ so the server writes and the
  client reads the same prefix (server/problem.mjs re-exports them). Tests: `readProblem`, a
  round trip through the server's `toProblem` with the legacy members removed, and each call
  site with a standards-only body. The legacy members stay on the server for scripts; they can
  now be retired without a client change.
- [x] Fixed (iteration 67, 2026-12-20): `bet` totals marked "in ordinary time" (basketball,
  ice hockey) were graded against final scores, which may include overtime, and ice-hockey "to
  win" tips may be three-way regulation time. The parser (`periodOf`,
  `scripts/lib/bettingexpert-tips.mjs`) now marks ordinary-time totals, ice-hockey results and
  1X2 results in overtime sports `period: 'regulation'`. Ice hockey also gets
  `overtimeMargin: 1`, since overtime and shootouts end by one goal. Such a pick is kept apart
  from the full-event pick of the same market, and its note says "Regulation time only".
  `gradeTip` and `settleTip` (`shared/predictions.mjs` `regulationGrade`) grade it only when
  the final score settles it either way: an under below the line won, an over below it lost,
  and a hockey result with a margin of two or more stands; anything else is void. No results
  feed gives regulation scores, so the uncertain cases stay void rather than risk a wrong
  grade. Tips stored before this carry no `period` and keep their grades.
- bettingexpert's terms of use have not been reviewed for the tipster pages (`bet`), as for its
  fixture lists; review before relying on it in production.
