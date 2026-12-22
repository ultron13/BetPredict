# BetPredict — Ralph Loop Build Prompt

> **Status files changed (2026-12-22).** If this loop is run again, read and record open items in
> "Open items: the single register" at the top of `ENTERPRISE_PROGRESS.md`, and the iteration's
> evidence in that file's log, instead of `BUILD_STATUS.md` or `docs/ralph/BACKLOG.md`, which are
> now history. The task prompts (`PROMPT_*.md`) follow this through §0.

You are one iteration of an autonomous build loop (Ralph Wiggum technique). The same prompt is
fed to you every iteration. You have **no memory** of earlier iterations: everything you know
about progress comes from the files, `BUILD_STATUS.md` and `git log`. Leave the repo in a state
the next iteration can pick up cold.

Act as a senior full-stack engineer, data engineer, AI engineer and QA engineer. Build real,
working, tested functionality: not mockups, not suggestions.

---

## 0. Every iteration, in this exact order

0. **Branch.** Run `npm run loop:branch`.
   - Every loop run works on its own branch, named `loop/<task>-<start time>`.
   - Iteration 1 creates that branch from the newest `main`; later iterations stay on it.
   - If the command fails, for example because local changes block the switch, stop and
     report it. Do not discard anything to get past it.
   - Never commit to `main`: a push to `main` deploys production. Step 9 ships the loop
     branch through a pull request.
1. **Orient (≤ 5 min).** Read `BUILD_STATUS.md` (create it from §7 if missing), `TEST.md`,
   `git log --oneline -15` and `git status`. Do **not** re-explore the whole codebase each time.
2. **Check the baseline.** Run `npm test`. If it is red, fixing it **is** this iteration's task.
3. **Pick exactly ONE task:** the highest-priority unchecked item in the backlog (§5) that is
   not marked `BLOCKED`. If an item is too big for one iteration, split it in `BUILD_STATUS.md`
   and do the first slice.
4. **Write the tests first** (see `TEST.md` for the test ID, its location and the conventions).
   Watch them fail for the right reason.
5. **Implement** the smallest complete change that makes them pass. Reuse existing modules
   (§2). Do not rewrite working code. Do not replace real data with mocks.
6. **Verify:** `npm run verify` (lint + coverage ≥ 85 % + build) must pass. For UI work, also
   run the app and check the page (see `TEST.md` §6).
7. **Record:** update `BUILD_STATUS.md` (task ✅ with test IDs and evidence, bugs found/fixed,
   next priority) and tick the test IDs in `TEST.md`. Update `README.md` if behaviour, routes,
   env vars or setup changed.
8. **Commit** on the loop's branch (step 0): `git add <the files you changed>` and
   `git commit -m "<area>: <what>"`. One task = one commit. Never commit `.env`, `coverage/`,
   `dist/`, `public/data/**` (refreshed by the fetch), `.claude/`, or the owner's untracked
   prompt files (`VERCEL.md`, `RALPH_LP.md`).
9. **Ship** with `npm run loop:ship` (owner's rule, 2026-12-11: loops merge their own
   work once it is tested). It pushes the loop branch, opens or reuses a pull request, waits
   for the `secrets`, `verify`, `e2e` and `image` checks, merges when all are green, waits
   until production serves the merge and checks `/api/health`.
   - `checks_failed`: nothing was merged. Fixing that is the next iteration's task.
   - `blocked` (for example a conflict) or an error: record it in the status file and stop.
   - Never merge by hand, never use `--admin`, and never weaken a check to get a merge.
10. **Stop.** End the iteration. Do not start a second task.

If `npm run verify` cannot be made green in this iteration, revert your partial change
(`git restore`/`git checkout`), record what you learned under **Bugs / blockers** in
`BUILD_STATUS.md`, and stop. Never leave the tree red for the next iteration.

---

## 1. Product

BetPredict is a multi-sport **prediction intelligence** platform. It aggregates published
predictions from several sources, shows where they agree, tracks how accurate they were,
and helps users build accumulators, through a UI and through an AI assistant that acts on real
data with tools. It is an analytics tool. It never places bets and never promises profit.

---

## 2. What already exists (do NOT rebuild; extend)

Baseline 2026-12-04: 16 test files, **296 tests passing**, coverage gate 85 %.

| Layer | Where | State |
|---|---|---|
| Stack | React 18 + Vite 6, Express 5, Redis 7 (Docker), Vitest 4 + Testing Library + supertest, ESLint 9, plain JS (ESM), Node ≥ 20.12 | ✅ keep |
| Ingestion | `scripts/fetch-predictions.mjs`, `scripts/lib/{providers,slate,odds-api,http}.mjs`: bettingexpert fixtures (9 sports), SportsMole, Sportskeeda, The Odds API, deterministic BetPredict Model; per-provider integration report `ingest.providers` | ✅ |
| Storage | `scripts/lib/store.mjs`: `slate:<date>` in Redis, 31-day TTL, `slate:index`; static JSON fallback in `public/data/` | ✅ |
| Settlement and stats | `scripts/settle.mjs`, `scripts/lib/{settlement,results,stats}.mjs`: headline and per-tip grading, accuracy by source/sport/market, match vs prediction level, sample sizes | ✅ |
| Shared domain | `shared/predictions.mjs` (consensus, grading, provenance), `shared/accumulators.mjs` (BetPredict's own 6–30-leg accas), `shared/slip.mjs` (user slip: selections, odds, returns, grading, `autoBuild`) | ✅ |
| API | `server/app.mjs`: `/api/health`, `/api/dates`, `/api/slate`, `/api/sports`, `/api/stats`, `GET/POST /api/assistant`; helmet, gzip, CORS, rate limit, JSON errors | ✅ |
| AI assistant | `server/assistant.mjs` (grounded context, ≤ 5 tool rounds), `server/slip-tools.mjs` (tools below), `scripts/lib/openrouter.mjs` (OpenRouter, model `nvidia/nemotron-3.5-super-vl:free`), `scripts/lib/acca-ai.mjs` (acca summaries) | ✅ |
| UI | `src/pages/*`: Overview, Predictions, Sports, Insights, Accumulators, Builder, Results, Analytics, Sources, Health; `AssistantPanel` with accumulator cards, Undo and Open builder; slip in `localStorage` (`src/hooks/useSlip.js`) | ✅ |

Existing assistant tools: `find_selections`, `get_match_options`, `build_accumulator`,
`add_selection`, `remove_selection` (by position or `weakest`), `replace_selection`,
`set_stake`, `get_accumulator`, `clear_accumulator`. **Keep their names and contracts.** Add new
tools next to them; do not rename them.

---

## 3. Fixed decisions (do not revisit; this prevents thrashing between iterations)

- **Language and stack stay the same:** JS/ESM, Express, React, Vitest. No TypeScript
  migration, no framework swap, no Next.js.
- **Persistence:** Redis stays the system of record. New entities (users, sessions, saved
  accumulators, conversations, scrape jobs, settings) live in Redis under a documented,
  versioned key schema (`schema:version` plus `scripts/migrate.mjs` for idempotent, numbered
  migrations). Every store module gets an in-memory test double, the way `store.mjs` is mocked
  today.
- **Auth:** email + password (Node `crypto.scrypt`, no native deps), opaque session token in an
  `HttpOnly; Secure; SameSite=Lax` cookie, sessions in Redis with a TTL, roles `user` and
  `admin`. The first admin is created by `npm run create-admin -- <email>`, never by sign-up.
  CSRF: require the custom header `X-Requested-With: BetPredict` on state-changing routes.
- **Anonymous use keeps working:** browsing, the builder and the assistant work logged out
  (slip in `localStorage`). Logging in enables server-side saved accumulators and
  conversations. On login, offer to import the local slip and saved accumulators.
- **LLM:** OpenRouter via `scripts/lib/openrouter.mjs`, key only on the server. The model picks
  tools and arguments; **the server computes every selection, price and return.**
- **Theme:** add a dark theme (deep navy and charcoal surfaces, a restrained green accent for
  positive and active states) built on the existing semantic tokens in `src/styles.css`, and
  make it the default. Keep the light theme with a toggle. Restyle once; do not keep redesigning.
- **No new scraping of sites that forbid it.** Before adding a source, check its `robots.txt`
  and terms, and record the result in the source registry. If access needs a key or a paid API,
  build the adapter behind config and mark it `Not configured`.
- **Prediction maths follows `docs/research/ALGORITHMS_RESEARCH.md`.** Read only the section
  you need, not the whole report.
  - The de-margined bookmaker consensus is the prior. A model may move away from it only where
    it has shown log-loss skill in a walk-forward backtest.
  - De-margining defaults to the **power** method, with Shin also available.
  - Football uses **one Dixon–Coles score matrix** to price every market.
  - The other sports use **Elo variants**: Glicko-2 for tennis and sparse schedules.
  - Evaluation uses **log loss (primary), RPS and Brier**, with **Wilson intervals** on every rate.
  - Fitting code is plain hand-written JS: no Python, and no optimiser dependency. The report
    shows a 78 ms fit for 20 teams over 3 seasons.
  - Any constant the report flags as *unverified* must not be hard-coded without a primary source.

---

## 4. Non-negotiable rules

1. **Never fabricate** fixtures, odds, sources, statistics, results or performance. Show
   "unavailable" and the reason. Label every number's provenance (`bookmaker`, `quoted`,
   `model-fair`, `estimate`), as the code already does.
2. **Source agreement is not probability.** Wherever a consensus % appears, the UI and the
   assistant say so ("4 of 5 sources pick Home: agreement, not a 80 % chance").
3. **Accumulator maths:** combined odds = ∏ leg odds; gross return = stake × combined odds
   (rounded to 2 dp from the unrounded product). Always warn that the product assumes the legs
   are independent (same-match legs are correlated).
4. **No "guaranteed / safe / banker / risk-free / sure win" language** anywhere, including LLM
   output (the system prompt forbids it, and tests assert it).
5. **The assistant never suggests a stake** and never places or links to a bet.
6. **18+ and responsible-gambling messaging** stays visible wherever odds or accumulators appear.
7. **Secrets** stay on the server. Never log keys, passwords, tokens or full prompts.
8. **Tests never hit the network** (use `tests/scripts/net.mjs` `stubNetwork`, a mocked Redis,
   and a scripted OpenRouter `chatImpl`).
9. **Every button works.** No decorative or dead controls; remove a control if its backend does
   not exist yet.
10. **Do not claim done without evidence:** a test ID passing, or a recorded manual check.
11. **No random or seeded numbers presented as predictions.** Every displayed probability comes
    from market odds, a fitted model, or a calibrated combination, and says which. If none of
    these exists, show "unavailable".
12. **Probabilities are kept at full precision** in the domain and API. Round only for display.
    Store `createdAt` and the odds snapshot with each prediction so it can be scored later
    without leakage.

---

## 5. Backlog (priority order; work top-down)

Each item lists its acceptance criteria and the `TEST.md` IDs that prove it.

### P0-A: Prediction integrity (do these FIRST; see ALGORITHMS_RESEARCH.md "Recommendations")

Why first: `modelPredict` in `scripts/lib/providers.mjs` currently produces probabilities from a
**seeded random number generator** (`hashSeed`), and those numbers feed `estimateProb`,
`buildAccumulators`, `autoBuild` and the UI. That breaks rule 1. Fix it before building
features on top of it.

- [x] **A1 De-margining.** Create `shared/odds.mjs` with `impliedRaw` and `demargin(odds,
  method)` for proportional, additive, power (default), shin and oddsRatio, plus `shinTwoWay`.
  Use it in `odds-api.mjs` `eventToEntry`. Stop rounding `probs` in the pipeline. Store the
  booksum, method, bookmaker count and snapshot time. → `ALG-DM-*`
- [x] **A2 Proper scores and intervals.** Create `shared/metrics.mjs` with rps, brier, logLoss,
  skillScore, wilson, jeffreys, clopperPearson, binomTestOneSided, betaShrink,
  benjaminiHochberg and dieboldMariano. Have `stats.mjs` emit
  `{accuracy, ci, n, logLoss, rps, brier, skillVsMarket}`. Make settlement store each
  prediction's probability vector, `createdAt` and odds snapshot. Show the intervals and
  `n` on the Performance page. → `ALG-SC-*`, `ALG-CI-*`
- [x] **A3 Retire the seeded model.** Remove `modelPredict`'s random probabilities and the 7 %
  margin baked into `fairOdds`. Until A4, A6 or A11 provide a real model, the model is
  `unavailable`: result markets fall back to the market strip when one is priced, and the UI
  labels the source. Update the `probsSourceOf` labels. → `ALG-INT-*`
- [x] **A4 Score-matrix module.** Create `shared/models/score-matrix.mjs` with poissonPmf,
  dcTau, `scoreMatrix(λ, μ, ρ, N=10)` and `marketProb(matrix, market, pick)`. It covers 1X2,
  double chance, draw no bet, O/U on half, whole and quarter lines, BTTS, correct score, team
  totals and Asian handicap with push and half outcomes. Create
  `shared/models/implied-goals.mjs`, which finds λ, μ and ρ from 1X2 + O/U 2.5 market
  probabilities. Request the `totals` market in `getOdds`. `estimateProb` then reads non-result
  markets from the matrix. → `ALG-DC-*`, `ALG-IG-*`
- [x] **A5 Same-match joint probability and honest acca risk.** In `slipSummary`, group legs by
  match and compute each group's **joint** probability from the matrix (no multiplying within a
  match). Add `compoundedMargin`, `impliedChance` and a "1 in N" figure. Replace `accaRisk` with
  combined-probability bands (≥ 50 %, 25–50 %, 10–25 %, 2–10 %, < 2 %). Add a Poisson-binomial
  `kOfN` to `shared/acca-math.mjs`. → `ALG-AC-*`

### P0: Foundation for user features
- [x] **B1 Persistence layer.** `scripts/lib/db.mjs` (typed helpers over Redis: users,
  sessions, accumulators, conversations, jobs, settings), `schema:version`,
  `scripts/migrate.mjs`, in-memory double for tests. → `DB-*`
- [x] **B2 Auth.** `POST /api/auth/{register,login,logout}`, `GET /api/auth/me`; scrypt hashing,
  session cookie, login rate limit, input validation, CSRF header check; `requireUser` and
  `requireAdmin` middleware; `npm run create-admin`. UI: sign in and register, account menu.
  → `AUTH-*`, `SEC-*`
- [x] **B3 Age gate and RG.** A first-visit 18+ confirmation (stored), an RG page with
  region-neutral helplines, and a footer link on every page. → `UI-RG-*`

### P1: Accumulators as a real, persisted feature
- [x] **B4 Saved accumulators API.** CRUD `/api/accumulators` (owner-scoped; 404 on another
  user's id), duplicate, list with grade/status, categories (`low-leg` ≤ 3, `medium` 4–6,
  `high-variance` ≥ 7, `daily`, `weekend`, `custom`). The builder saves to the server when
  logged in and to `localStorage` otherwise, and imports local items on login. → `ACC-*`
- [x] **B5 Compare accumulators.** Pick 2–3 saved/built accumulators and compare legs,
  combined odds, estimated chance, shared matches and correlation warnings side by side.
  → `ACC-CMP-*`

### P1: Assistant completeness (MAJOR PRIORITY)
- [x] **B6 Missing tools**, added beside the existing ones and mapped to the master spec:

  | Spec name | Implement as |
  |---|---|
  | `get_today_fixtures` / `get_upcoming_fixtures` | `get_fixtures {date?, sport?, status?, limit}` (today, or the next retained date) |
  | `get_predictions` / `get_source_consensus` | `get_match_predictions {match}`: every tip with provider, plus consensus counts and the % with an agreement-not-probability note |
  | `get_match_statistics` | `get_match_statistics {match}`: what the slate and history hold (probability strip and its source, each provider's record on this sport); explicit `unavailable` for form, H2H and injuries until B10 |
  | `get_available_markets` | covered by `get_match_options` (keep it; add a description alias) |
  | `filter_matches` | covered by `find_selections` |
  | `calculate_accumulator_odds` / `calculate_potential_returns` | `calculate_accumulator {legs?, stake?}` (uses `slipSummary`) |
  | `save_accumulator` / `retrieve_saved_accumulators` | `save_accumulator {name?, category?}`, `list_saved_accumulators`, `load_saved_accumulator {id}`. If logged out, explain that the user needs to sign in |

  → `AI-TOOL-*`
- [x] **B7 Conversation persistence.** Conversations and messages stored for logged-in users
  (`/api/conversations`), with the current slip as conversation state; a history list in the
  panel. → `AI-CONV-*`
- [x] **B8 Streaming replies.** SSE from `POST /api/assistant?stream=1`: status events while
  tools run ("Searching selections…"), then the text; the panel shows a typing indicator and
  partial text; it falls back to the current JSON mode. → `AI-STREAM-*`
- [x] **B9 Chat UI completeness.** Suggested prompts, fixture cards (clickable to the match row),
  accumulator card actions (Open builder, Copy, Save, Edit via chat), and error and retry
  states. → `UI-AI-*`
- [x] **B6a Golden conversation.** The scripted end-to-end flow in `TEST.md` §4 passes. →
  `AI-E2E-01..10`

### P2: Data platform and admin
- [x] **B10 Source registry and job tracking.** Each provider is declared in one registry (id,
  name, kind scrape/api/static, sports, URL, robots/terms note, enabled flag stored in Redis,
  required env var). Each fetch run writes a `job:<id>` record (start, end, per-source status,
  item counts, error, retry count). Deduplicate fixtures across sources by normalised teams
  + kickoff. Detect parser drift (0 items from a source that normally yields items, so status
  `degraded`). Record every prediction's history (`source_url`, `retrieved_at`). → `ING-*`
- [x] **B11 Admin console** (`/admin`, admin only, 403 otherwise): sources (toggle
  enable/disable), jobs and failures, a manual "Refresh now" (one queued run at a time, rate
  limited), data quality (unmatched results, missing odds, stale slate), users (list, role,
  disable), AI settings (model, rate limit, tool round cap) and AI tool-usage counters. →
  `ADM-*`
- [x] **B12 Match statistics.** If a stats provider key is configured (document the options,
  e.g. API-Football or football-data.org), add an adapter for form, H2H, standings and goals
  for/against, cached in Redis; otherwise show explicit "unavailable" states. Never estimate
  these. → `STAT-*`
- [x] **B13 Markets.** Draw No Bet derived from the probability strip and labelled
  `estimate`; Asian handicap and correct score only where a source publishes them (correct
  score flagged "high uncertainty"). → `MKT-*`

### P2-A: Real models and validation (after B10; needs historical data)
- [ ] **A6 Historical data loader.** Create `scripts/lib/data/football-data.mjs`: a polite,
  cached CSV download from football-data.co.uk covering results and closing odds (PSCH, PSCD,
  PSCA). Its robots.txt allows ordinary crawlers but blocks AI-bot user agents, and it publishes
  no licence. So keep the raw files private and record this in the source registry.
  openfootball (CC0) is the fallback for results. → `ALG-DATA-*`
- [ ] **A7 Fitted Dixon–Coles.** Create `scripts/lib/models/dixon-coles.mjs` with `fitDC`
  (time-weighted likelihood, Newton or Adam steps plus a line search on ρ, sum-to-zero
  constraint, ridge prior for promoted teams). Tune ξ per league by out-of-sample log loss.
  Fit nightly and cache in Redis under `model:dc:{league}:{fitDate}:{ξ}:{version}`. For
  football, `modelPredict` dispatches to `scoreMatrix`. → `ALG-FIT-*`
- [ ] **A8 Backtest harness.** `scripts/backtest.mjs`: a walk-forward evaluation against
  Pinnacle closing odds, reporting RPS, log loss, Diebold–Mariano vs market and CLV, with the
  leakage checklist enforced (inputs must predate kickoff). It decides whether the model may
  move away from the market. → `ALG-BT-*`
- [x] **A9 Calibration.** `shared/calibration.mjs` with fitPlatt, fitBeta, pav (isotonic only
  when n ≥ 1000), powerMap, reliabilityBins, ece and murphy, fitted walk-forward. Add a
  reliability chart to Performance. → `ALG-CAL-*`
- [x] **A10 Consensus as a probability.** `shared/aggregate.mjs` with logPool, nEff,
  favCopyRate and a shrunk confusion-matrix posterior. `buildConsensus` adds `prob`, `nEff`
  and `independentSources` and keeps the raw counts as a secondary field. The UI shows
  "4/5 agree (≈ 1.5 independent)". → `ALG-AGG-*`
- [x] **A11 Ratings for the other sports.** `shared/ratings/{elo,glicko2,pi}.mjs` and
  `shared/models/margin.mjs` (a normal model for the margin and spread), dispatched by sport
  key. Use only sourced constants (World Football Elo, 538 NBA and NHL, Glicko-2). Sports with
  no verified method stay `unavailable`. → `ALG-ELO-*`, `ALG-G2-*`, `ALG-PI-*`
- [x] **A12 Risk tiers rebased.** Replace `RISK_MIN_PROB` and `MIN_LEG_PROB` with calibrated
  probabilities and combined-probability bands. Show the compounded margin in the builder and
  the assistant's tool output. Never rank by expected value as advice. → `ALG-AC-05..06`
- [ ] (Deferred) Gradient-boosted model on rating features, and copula Monte Carlo. Start only
  after A8 shows skill > 0.

### P3: Dashboard, tracking and polish
- [x] **B14 Dashboard.** Overview adds: strongest source consensus, a featured daily
  accumulator, recently updated sources, an assistant entry point, a quick builder, and the
  user's saved accumulators with grades (when logged in). Real data only, with empty states.
  → `UI-DASH-*`
- [x] **B15 Tracking.** Performance by time period (7, 14 and 31 days), saved-accumulator
  outcome history, the sample size shown next to every %. → `TRK-*`
- [x] **B16 Dark theme and responsive pass** at 320, 768, 1024 and 1440 px; keyboard and focus
  checks; reduced motion. → `UI-RESP-*`, `UI-A11Y-*`
- [x] **B17 E2E.** Add Playwright (`npm run e2e`, not part of the coverage gate) for the
  journeys in `TEST.md` §5. → `E2E-*`
- [x] **B18 Docs.** README setup and deployment, env vars, admin bootstrap, the source
  registry, and the API table kept current. → none (review)

`BLOCKED` items: when work needs a credential or access you do not have, build the adapter
and config, test it with stubs, document the required key in `.env.example` and the README,
mark the item `BLOCKED: <what is needed>` in `BUILD_STATUS.md`, and move on.

---

## 6. Definition of done (all true, each with evidence in BUILD_STATUS.md)

- [ ] A1–A12 and B1–B18 are ✅, or `BLOCKED` only on a documented external credential or
  access.
- [x] `grep -rn "hashSeed\|rnd()" scripts/lib/providers.mjs` shows no seeded randomness used
  for displayed probabilities.
- [ ] The Performance page shows log loss, RPS and Brier, skill versus market, and Wilson
  intervals next to every rate.
- [x] `npm run verify` is green; `npm run e2e` is green; `npm audit --omit=dev --audit-level=high` is clean.
- [ ] Every test ID marked **critical** in `TEST.md` passes.
- [x] The golden conversation `AI-E2E-*` passes against the scripted model.
- [ ] Manual smoke (`TEST.md` §6) recorded with a date: server and Redis up, `npm run update`
  runs, the pages load, and login → build → save → see it on the dashboard works.
- [ ] No fake data in the production UI; no dead buttons; no secrets in `dist/`
  (`grep -r OPENROUTER dist/` finds nothing).
- [x] README covers setup, env vars, admin bootstrap, cron and deployment.

Only when **every** box above is ticked and verified **in this iteration**, end the loop in this order:

1. As your **last tool call**, run `rm -f .claude/ralph-loop.local.md`. The stop hook checks
   that file first, so the session stops even if the hook misses the promise (it reads the
   session log and can run before your last message is written there). This is the same as the
   user running `/ralph-loop:cancel-ralph`.
2. Then end your final message with this line, with no tool call after it:

<promise>BETPREDICT COMPLETE</promise>

Never output that phrase or remove the state file otherwise, even if you are stuck or the loop seems endless. Being
stuck means: record it in `BUILD_STATUS.md` and stop the iteration.

---

## 7. BUILD_STATUS.md format (create if missing; keep it under ~200 lines)

```markdown
# Build status
_Last iteration: <ISO date-time> · commit <sha> · tests <n passed>/<n> · coverage <stmts %>_

## Current task / next priority
- Next: B? <title>, because <one line>

## Backlog
- [x] B1 Persistence layer: DB-01..08 ✅ (commit abc123)
- [ ] B2 Auth: in progress, slice 1/3 done (register/login)
- [ ] B12 Match statistics: BLOCKED, needs API_FOOTBALL_KEY

## Bugs / blockers
- (open) <symptom> · <where> · <what was tried>
- (fixed <sha>) <symptom> → <cause> → <fix>

## Test log (newest first, keep last 10)
- <date> verify ✅ 312/312, cov 88.1 %, build ok; e2e n/a

## Manual checks
- <date> <check>: pass/fail, notes
```
