# BetPredict: Test Plan

The test contract for the build loop (`PROMPT.md`). Every backlog item is "done" only when
its test IDs below pass. Tick an ID (`[x]`) in the same commit that makes it pass.
**★ = critical** (must pass for the Definition of Done).

Baseline 2026-12-04: 16 files, 296 tests, all passing; coverage gate 85 % on every metric.

---

## 1. How to run

| Command | What it does | When |
|---|---|---|
| `npm test` | Vitest: `node` project (`tests/{shared,scripts,server}`) and `ui` project (`tests/ui`, jsdom) | Start of every iteration (baseline) |
| `npx vitest run tests/server/slip-tools.test.mjs` | One file | While developing |
| `npx vitest run -t "removes by position"` | Tests whose name matches | While developing |
| `npm run coverage` | Tests plus v8 coverage; **fails below 85 %** statements, branches, functions or lines | Before commit |
| `npm run verify` | lint, coverage and build (what CI runs) | **Gate for every commit** |
| `npm run e2e` | Playwright journeys (§5); added in B17 | UI-affecting work after B17 |
| `npm audit --omit=dev --audit-level=high` | Dependency check (also in CI) | When deps change |

The coverage scope is `src/`, `shared/`, `server/` and `scripts/`. Only process bootstraps are
excluded (`src/main.jsx`, `server/index.mjs`). Do not add exclusions to pass the gate.

## 2. Conventions (follow them; do not invent new harnesses)

- **No real network, ever.** Stub `fetch` with `stubNetwork(routes)` from
  `tests/scripts/net.mjs` (routes by URL prefix or RegExp; unmatched routes return 404). Check
  `fn.mock.calls` to prove rate limits and retries.
- **Redis is mocked.** Unit tests use an in-memory double. New store code (`db.mjs`) ships its
  own double, and the same contract tests run against it (`DB-*`).
- **The LLM is scripted.** Inject `chatImpl` (see `tests/server/assistant.test.mjs`,
  `tests/server/slip-tools.test.mjs`) and return a queue of OpenRouter-shaped responses (tool
  calls, then text). Assert on what the **server** did, not on the model's prose.
- **Fixtures:** shared slate builders live in `tests/fixtures.mjs`. Extend them; do not paste
  large JSON into tests. Scraper tests use saved HTML snippets under `tests/fixtures/html/`
  (trimmed real markup, no copyrighted article bodies beyond what the parser needs).
- **Time is fixed** with `vi.useFakeTimers()` and `vi.setSystemTime()` for anything involving
  "today", "weekend", kickoff or TTLs.
- **API tests** use `supertest` against `createApp({...deps})`. Never start a real port.
- **UI tests** use Testing Library queries by role or label (not by class), and `userEvent`
  for interaction.
- **TDD:** write the failing test, see it fail for the expected reason, then implement.
- Each `it()` name states the behaviour ("rejects another user's accumulator with 404").

## 3. Test matrix

### 3.1 Already covered (keep green; regressions are P0)

| ID | Area | File |
|---|---|---|
| [x] EX-PIPE ★ | Fetch pipeline, slate assembly, provider reports | `tests/scripts/pipeline.test.mjs` |
| [x] EX-PROV ★ | Provider parsers (bettingexpert, SportsMole, Sportskeeda), Odds API | `tests/scripts/providers.test.mjs` |
| [x] EX-SETTLE ★ | Settlement, per-tip grading, voids, stats, sample sizes | `tests/scripts/settlement-stats.test.mjs` |
| [x] EX-STORE | Redis store, TTL, index, pruning | `tests/scripts/store.test.mjs` |
| [x] EX-PRED ★ | Consensus, headline, provenance normalisation | `tests/shared/predictions.test.mjs` |
| [x] EX-ACCA ★ | BetPredict accumulators: leg rules, market cap, grading | `tests/shared/accumulators.test.mjs` |
| [x] EX-SLIP ★ | Slip odds and returns, rounding, warnings, grading, `autoBuild`, sanitising | `tests/shared/slip.test.mjs` |
| [x] EX-API ★ | `/api/*` routes, date validation, 404 and 500 JSON | `tests/server/app.test.mjs` |
| [x] EX-AI ★ | Assistant context, conversation validation, OpenRouter client, routes | `tests/server/assistant.test.mjs` |
| [x] EX-TOOLS ★ | Tool schemas, `runTool` for all 9 tools, tool loop and round cap | `tests/server/slip-tools.test.mjs` |
| [x] EX-UI | App shell, pages, components, builder, assistant panel | `tests/ui/*.test.{js,jsx}` |

### 3.2 Accumulator maths ★ (exact numbers; extend `tests/shared/slip.test.mjs`. CALC-04..06 are already covered by EX-SLIP; CALC-01..03 need these exact-value assertions added)

| ID | Case | Expected |
|---|---|---|
| [x] CALC-01 ★ | Legs 1.50, 2.00, 1.80 | combined odds 5.40 |
| [x] CALC-02 ★ | Combined 5.40 with stake 500 | return 2700.00 |
| [x] CALC-03 ★ | Rounding uses the unrounded product (e.g. 1.33 × 1.33 × 1.33, stake 10) | 23.53, not computed from a rounded product |
| [x] CALC-04 ★ | The user's price overrides the source price | uses `userOdds` |
| [x] CALC-05 ★ | A leg without a price, or stake ≤ 0, > 1,000,000 or NaN | no return; a warning |
| [x] CALC-06 ★ | Two legs from the same match | a correlation warning |
| [x] CALC-07 ★ | Every UI surface (builder, chat card, compare view) shows the same figures for the same slip | same `slipSummary` output rendered |
| [x] CALC-08 | Copy or `slipText` with currency R | `R2,700.00`-style text with the independence disclaimer |

### 3.3 Persistence: B1 (`tests/scripts/db.test.mjs`)

Run the same contract suite against the in-memory double and the Redis adapter (with a mocked client).

| ID | Case |
|---|---|
| [x] DB-01 ★ | Create, read, update and delete a user; email unique (case-insensitive) |
| [x] DB-02 ★ | Sessions: create with a TTL, look up, revoke; an expired session returns null |
| [x] DB-03 ★ | Saved accumulators are owner-scoped: list returns only the owner's; get by id across owners returns null |
| [x] DB-04 | Conversations: append messages in order; cap on stored messages; the slip is kept as state |
| [x] DB-05 | Jobs: create, update status, list the latest N, keep failures |
| [x] DB-06 | Settings: get with defaults, set, validate types |
| [x] DB-07 ★ | `migrate.mjs` is idempotent: running it twice leaves the same state; `schema:version` goes up |
| [x] DB-08 | Corrupt JSON in a key is logged and skipped, without crashing a list |

### 3.4 Auth and security: B2 (`tests/server/auth.test.mjs`, `tests/server/security.test.mjs`)

| ID | Case | Expected |
|---|---|---|
| [x] AUTH-01 ★ | Register with a valid email and a password of 10 or more characters | 201; session cookie `HttpOnly`, `SameSite=Lax` |
| [x] AUTH-02 ★ | Duplicate email, weak password or a malformed body | 400 or 409 with a field error; no user created |
| [x] AUTH-03 ★ | Log in with a wrong password, or with an unknown email | 401; same message and similar timing for both |
| [x] AUTH-04 ★ | `GET /api/auth/me` with and without a session | user (no hash) / 401 |
| [x] AUTH-05 ★ | Log out | session revoked; the old cookie gets 401 |
| [x] AUTH-06 | Password stored as scrypt with a salt | never plain; `verify` works |
| [x] AUTH-07 | Login rate limit | 429 after N attempts per IP and email |
| [x] AUTH-08 | `create-admin` script | creates or promotes; sign-up can never set `role` |
| [x] SEC-01 ★ | Authorisation matrix: anonymous, user and admin × every protected route | 401 / 403 / 2xx exactly as specified |
| [x] SEC-02 ★ | State-changing request without `X-Requested-With: BetPredict` | 403 |
| [x] SEC-03 ★ | `dist/` and API responses contain no secrets (`OPENROUTER_API_KEY`, `THE_ODDS_API_KEY`) | grep and response scan are clean |
| [x] SEC-04 | Logs contain no password, cookie, token or API key (capture the logger) | redacted |
| [x] SEC-05 | Bodies over the limit, or with prototype-pollution keys (`__proto__`) | 413 / ignored |
| [x] SEC-06 | Saved-accumulator names and chat text with `<script>` | rendered as text, never as HTML (`tests/ui/sec06.test.jsx`, `tests/server/sec06.test.mjs`) |

### 3.5 Saved accumulators and compare: B4, B5 (`tests/server/accumulators-api.test.mjs`, `tests/ui/builder.test.jsx`)

| ID | Case |
|---|---|
| [x] ACC-01 ★ | POST saves the sanitised slip; the server recomputes odds (client-sent totals are ignored) |
| [x] ACC-02 ★ | GET list or by id is owner-only; another user's id returns 404 (not 403, so ids do not leak) |
| [x] ACC-03 ★ | PUT edits legs, stake and name; DELETE removes it; duplicate creates a copy with a new id |
| [x] ACC-04 | Category is derived correctly (≤ 3 low-leg, 4–6 medium, ≥ 7 high-variance; `daily` = all legs on one date; `weekend` = all kickoffs Saturday–Sunday in the user's time zone) |
| [x] ACC-05 ★ | A saved accumulator is graded from settled slates (won, lost, void, pending) |
| [x] ACC-06 | Logged out, the builder saves to `localStorage`; after login, an import offer moves items to the server once (no duplicates) |
| [x] ACC-07 ★ | No UI or API text contains "guaranteed", "risk-free", "safe bet", "banker" or "sure win" (scan the rendered pages and the assistant system prompt) |
| [x] ACC-CMP-01 | Compare 2–3 accumulators: legs, odds, chance and shared matches flagged |
| [x] ACC-CMP-02 | Compare shows a correlation warning when accumulators share a match |

### 3.6 Assistant tools: B6 (extend `tests/server/slip-tools.test.mjs`)

| ID | Case |
|---|---|
| [x] AI-TOOL-01 ★ | `get_fixtures` returns only fixtures on the slate for the date or sport; an empty date gives an explicit empty result with the reason |
| [x] AI-TOOL-02 ★ | `get_match_predictions` returns every tip with its provider, the consensus counts, the % and `note: "agreement, not probability"` |
| [x] AI-TOOL-03 ★ | `get_match_statistics` returns only data that exists; form, H2H and injuries are `unavailable` with a reason (never invented) |
| [x] AI-TOOL-04 ★ | `calculate_accumulator` equals `slipSummary` for the same legs and stake (CALC-01/02 figures) |
| [x] AI-TOOL-05 ★ | `save_accumulator` while logged out gives a "sign in required" result; logged in, it persists and returns the id |
| [x] AI-TOOL-06 | `list_saved_accumulators` and `load_saved_accumulator` are owner-scoped; loading replaces the slip and reports it as changed |
| [x] AI-TOOL-07 ★ | **Anti-hallucination:** the model sends a `selection_id`, team or match not on the slate. The tool returns an error and the slip is unchanged |
| [x] AI-TOOL-08 ★ | Unknown tool name, invalid JSON arguments or out-of-range numbers return a structured error; the loop continues |
| [x] AI-TOOL-09 | Every tool schema is strict (`additionalProperties: false`) and listed in `TOOL_DEFS` |
| [x] AI-TOOL-10 | Each tool call increments the per-tool usage counter (used by ADM-07) |

### 3.7 Conversation, streaming and chat UI: B7–B9

| ID | Case | File |
|---|---|---|
| [x] AI-CONV-01 ★ | Logged-in chat persists the user and assistant messages and the slip state; reload restores them | `tests/server/conversations.test.mjs` |
| [x] AI-CONV-02 | Conversations are owner-scoped; list, rename and delete work | same |
| [x] AI-CONV-03 | Context sent to the model is capped (last N messages plus a slip summary) | same |
| [x] AI-STREAM-01 ★ | `?stream=1` (or `Accept: text/event-stream`) sends an SSE `step` event per tool, then `delta` text, then `done` with the slip and actions. (The spec said `status`; the client has always used `step` { tool, ok }, so the name was kept and this row corrected in loop 2, iteration 21.) | `tests/server/assistant.test.mjs` |
| [x] AI-STREAM-02 | An upstream failure mid-stream sends an `error` event; the client shows a retry and the slip is unchanged | same and `tests/ui/assistant.test.jsx` |
| [x] AI-STREAM-03 | A client without stream support falls back to JSON mode | `tests/ui/assistant.test.jsx` |
| [x] UI-AI-01 | Suggested prompts appear on an empty chat; clicking one sends it | `tests/ui/assistant.test.jsx` |
| [x] UI-AI-02 | A typing indicator shows while waiting, with a live status line during tool use | same |
| [x] UI-AI-03 ★ | The accumulator card shows legs, combined odds, return (if a stake is set), the independence warning and 18+; Open builder, Copy, Save and Undo all work | same |
| [x] UI-AI-04 | A fixture card links to the match row on `/predictions` | same |
| [x] UI-AI-05 | Error, offline and "assistant not configured" states are clear and have no dead buttons | same |

### 3.8 Golden conversation ★: see §4 (`tests/server/golden-conversation.test.mjs`)

`AI-E2E-01` … `AI-E2E-10`.

### 3.9 Ingestion, sources and admin: B10–B13

| ID | Case | File |
|---|---|---|
| [x] ING-01 ★ | The registry lists every provider with id, kind, sports, URL, robots and terms note, and required env var | `tests/scripts/registry.test.mjs` |
| [x] ING-02 ★ | A disabled source is not fetched (no `fetch` call to its host) and shows `Disabled` | `tests/scripts/pipeline.test.mjs` |
| [x] ING-03 ★ | A job record is written per run with per-source status, counts, duration and error | same |
| [x] ING-04 ★ | Retries: a 5xx is retried with backoff up to N times; a 4xx is not retried; the final failure is recorded | `tests/scripts/providers.test.mjs` |
| [x] ING-05 ★ | Parser drift: HTML with the expected structure removed gives 0 items, status `degraded` and no crash; other sources still ingest | same |
| [x] ING-06 ★ | Dedup: the same fixture from two sources (team-name variants, kickoff ±15 min) gives one match with both providers' tips | `tests/shared/identity.test.mjs`, `tests/scripts/pipeline.test.mjs` |
| [x] ING-07 | Duplicate tips (same provider, market and pick) are stored once | same |
| [x] ING-08 | Every stored prediction carries `source`, `sourceUrl` and `retrievedAt`; history is kept across refreshes | `tests/scripts/pipeline.test.mjs` |
| [x] ING-09 | A source needing a missing env var reports `Not configured` and is skipped without error | same |
| [x] ING-10 | Normalisation: sport, league, team names, kickoff in ISO UTC and market names are mapped to the canonical vocabulary | `tests/scripts/providers.test.mjs` |
| [x] ADM-01 ★ | `/admin` and `/api/admin/*` return 403 for a user and 401 for anonymous | `tests/server/admin.test.mjs` |
| [x] ADM-02 ★ | Toggling a source persists and takes effect on the next run | same |
| [x] ADM-03 | Job list and failure detail match the job records | same |
| [x] ADM-04 ★ | Manual refresh queues one run; a second request while it runs returns 409; it is rate limited | same |
| [x] ADM-05 | Data-quality panel: counts of unmatched results, unpriced matches and slate age | same |
| [x] ADM-06 | Users: list, change role and disable; a disabled user's sessions are revoked | same |
| [x] ADM-07 | AI settings (model, rate, round cap) are validated, persisted and used by the assistant; tool-usage counters are shown | same |
| [x] ADM-08 | The admin UI renders each panel with its empty state; every control calls its endpoint | `tests/ui/admin.test.jsx` |
| [x] STAT-01 | Stats adapter with a stubbed provider: form, H2H and standings parsed and cached with a TTL | `tests/scripts/stats-provider.test.mjs` |
| [x] STAT-02 ★ | Without a key, every stats field is `unavailable` and the UI shows "Not available" (no numbers) | same and UI |
| [x] MKT-01 | Draw No Bet is derived from the probability strip, labelled `estimate`, and graded (draw = void) | `tests/shared/slip.test.mjs` |
| [x] MKT-02 | Correct score is shown only when published, flagged "high uncertainty", and never auto-built | same |
| [x] MKT-03 | Asian handicap is offered only with a published line; graded with half and quarter lines | same |

### 3.10 Dashboard, tracking and UI: B14–B16

| ID | Case |
|---|---|
| [x] UI-DASH-01 ★ | Every dashboard widget renders from the slate or stats fixture; with an empty slate each shows an empty state (no placeholder numbers) |
| [x] UI-DASH-02 | Strongest consensus lists matches by agreement with the "agreement ≠ probability" note |
| [x] UI-DASH-03 | Logged in, the user's saved accumulators with grades appear; logged out, a sign-in prompt |
| [x] TRK-01 ★ | Hit rate for 7, 14 and 31 days computed from the settled fixtures equals a hand-computed value; voids and pending are excluded and shown separately |
| [x] TRK-02 ★ | Every displayed % has an `n = …` beside it; samples under 20 are flagged |
| [x] TRK-03 | Saved-accumulator outcome history by status and category |
| [x] UI-RG-01 ★ | An 18+ gate appears on first visit, is remembered, and blocks content until confirmed |
| [x] UI-RG-02 ★ | The RG notice is present on Predictions, Accumulators, Builder, the assistant and the dashboard |
| [x] UI-RESP-01 | At 320 px, no horizontal scroll on the main pages; navigation reachable; touch targets ≥ 44 px (Playwright, B17) |
| [x] UI-A11Y-01 | Every interactive control has an accessible name; keyboard reaches every action; visible focus |
| [x] UI-A11Y-02 | The theme toggle persists; the dark theme passes AA contrast for the text tokens |
| [x] UI-BTN-01 ★ | Dead-control sweep: every `button` and `a` on each page has a handler or href that changes state, navigates or calls the API (a component test per page) |

### 3.11 Prediction algorithms: A1–A12 (exact vectors from `docs/research/ALGORITHMS_RESEARCH.md` § Test vectors)

Tolerance is **1e-4** for 4-decimal values and **1e-5** for 5-decimal values unless stated.
The worked-example scripts in `research_notes/Betting prediction algorithms research/*.mjs`
reproduce every number below.

**De-margining (A1, `tests/shared/odds.test.mjs`).** Input odds 1.80 / 3.60 / 4.50; booksum
1.05556.

| ID | Method | Expected p(H), p(D), p(A) | Parameter |
|---|---|---|---|
| [x] ALG-DM-01 ★ | proportional | 0.52632, 0.26316, 0.21053 | none |
| [x] ALG-DM-02 ★ | additive | 0.53704, 0.25926, 0.20370 | M/n = 0.018519 |
| [x] ALG-DM-03 ★ | power (default) | 0.53744, 0.25842, 0.20415 | k = 1.056407 |
| [x] ALG-DM-04 | shin (closed form cross-checked: reproduces the vector and equals the additive closed form on two-way books) | 0.53427, 0.26024, 0.20549 | z = 0.027923 |
| [x] ALG-DM-05 | oddsRatio | 0.53308, 0.25997, 0.20695 | OR = 1.094863 |
| [x] ALG-DM-06 ★ | every method | Σp = 1 ± 1e-9; order preserved; already-fair odds are returned unchanged | none |
| [x] ALG-DM-07 | two-way market: `shinTwoWay(a, b)` equals additive, p_a = 1/a − (1/a + 1/b − 1)/2 | e.g. 1.90 / 1.95 gives 0.50675 / 0.49325 (proportional would give 0.50649) | none |
| [x] ALG-DM-08 ★ | `eventToEntry` | uses power; `probs` are not rounded; stores `booksum`, `method`, `bookmakers`, `snapshotAt` | none |

**Scores and intervals (A2, `tests/shared/metrics.test.mjs`).**

| ID | Case | Expected |
|---|---|---|
| [x] ALG-SC-01 ★ | Forecast (0.5, 0.3, 0.2), outcome Draw | RPS 0.145; Brier 0.78 (sum form); log loss 1.204 nats; ignorance 1.737 bits |
| [x] ALG-SC-02 | Uniform (1/3, 1/3, 1/3), Draw | RPS 0.1111 |
| [x] ALG-SC-03 | Power probabilities (0.53744, 0.25842, 0.20415) | RPS 0.1278 (H), 0.1653 (D), 0.4611 (A) |
| [x] ALG-SC-04 ★ | `skillScore(model, market)` = 1 − S_model / S_market | 0 when the forecasts are equal; < 0 when the model is worse |
| [x] ALG-SC-05 | Diebold–Mariano on identical score series | statistic 0, p = 1; a known shifted series gives a significant result |
| [x] ALG-CI-01 ★ | Wilson 30/50 | [0.4618, 0.7239] |
| [x] ALG-CI-02 | Clopper–Pearson 30/50 | [0.4518, 0.7359] |
| [x] ALG-CI-03 | Jeffreys 30/50 | [0.4617, 0.7270] |
| [x] ALG-CI-04 | One-sided binomial test, P(X ≥ 30 \| 50, 0.5) | 0.101 (±0.001) |
| [x] ALG-CI-05 | `betaShrink`, μ = 0.5: 7/10 at κ = 50 and κ = 200; 60/100 at κ = 200 | 0.5333, 0.5095; 0.5333 |
| [x] ALG-CI-06 | Benjamini–Hochberg on a known p-value list | rejections match the textbook example |
| [x] ALG-CI-07 ★ | `stats.mjs` output | every rate has `ci` and `n`; samples under 20 are flagged; voids and pending are excluded |

**Model integrity (A3).**

| ID | Case | Expected |
|---|---|---|
| [x] ALG-INT-01 ★ | Slates built with no market and no fitted model | the model probabilities are `null` with source `unavailable`; no random numbers |
| [x] ALG-INT-02 ★ | The same fixture built on two different dates with no data change | identical output, and no dependence on `hashSeed` |
| [x] ALG-INT-03 ★ | Rendered match row without a model | "Model unavailable", not a percentage |

**Score matrix (A4, `tests/shared/score-matrix.test.mjs`).** λ = 1.6, μ = 1.1, N = 10.

| ID | Quantity | ρ = 0 | ρ = −0.1 |
|---|---|---|---|
| [x] ALG-DC-01 ★ | Σ P(i,j) (truncated mass; exact 0.99999895) | rounds to 0.999999 | rounds to 0.999999 |
| [x] ALG-DC-02 ★ | P(0-0), P(1-0), P(0-1), P(1-1) | 0.0672, 0.1075, 0.0739, 0.1183 | 0.0790, 0.0957, 0.0621, 0.1301 |
| [x] ALG-DC-03 ★ | H / D / A | 0.4896 / 0.2489 / 0.2615 | 0.4777 / 0.2726 / 0.2497 |
| [x] ALG-DC-04 ★ | Over 2.5 / Under 2.5 | 0.5064 / 0.4936 | 0.5064 / 0.4936 (does not depend on ρ) |
| [x] ALG-DC-05 ★ | BTTS yes | 0.5324 | 0.5443 |
| [x] ALG-DC-06 | DC 1X / X2 / 12 | 0.7385 / 0.5104 / 0.7511 | 0.7503 / 0.5223 / 0.7274 |
| [x] ALG-DC-07 | DNB home | 0.6518 | 0.6568 |
| [x] ALG-DC-08 | O/U 2.0 win / push / lose | 0.5064 / 0.2450 / 0.2487 | 0.5064 / 0.2568 / 0.2368 |
| [x] ALG-DC-09 | AH home −1 win / push / lose | 0.2552 / 0.2344 / 0.5104 | 0.2552 / 0.2225 / 0.5223 |
| [x] ALG-DC-10 | Fair odds AH home 0 / −0.25 / −0.75 | 1.5342 / 1.7884 / 2.3707 | 1.5226 / 1.8079 / 2.4251 |
| [x] ALG-DC-11 | Home team over 1.5 | 0.4751 | 0.4751 |
| [x] ALG-DC-12 ★ | ρ outside [max(−1/λ, −1/μ), min(1/(λμ), 1)] | throws or clamps, as documented | same |

**Implied goal rates (A4, `tests/shared/implied-goals.test.mjs`).**

| ID | Case | Expected |
|---|---|---|
| [x] ALG-IG-01 ★ | Targets 1X2 0.53744 / 0.25842 / 0.20415 and p(Over 2.5) 0.5065, DC fit | λ = 1.72 ± 0.02; μ = 0.98 ± 0.02; ρ = −0.09 ± 0.02; SSE < 1e-6 |
| [x] ALG-IG-02 | Same targets, independent Poisson | λ = 1.700 ± 0.02; μ = 0.975 ± 0.02; SSE ≈ 5.5e-4 (worse than DC) |
| [x] ALG-IG-03 | Only 1X2 known (no totals) | still solves; flags `totalsAssumed: true` |

**Accumulators (A5 and A12, `tests/shared/acca-math.test.mjs`, `tests/shared/slip.test.mjs`).**

| ID | Case | Expected |
|---|---|---|
| [x] ALG-AC-01 ★ | Compounded margin (1 − m)^N, m = 5 % | 5 legs 22.62 %; 6 legs 26.49 %; 10 legs 40.13 %; 30 legs 78.54 % |
| [x] ALG-AC-02 | Overround convention 1 − 1.05^−5 | 21.65 % (the UI states which convention it uses) |
| [x] ALG-AC-03 ★ | Same-match legs "Home win" and "Over 2.5" with the λ 1.6 / μ 1.1 / ρ −0.1 matrix | joint = Σ P(i,j) over i > j and i + j ≥ 3 = **0.2960**, not the independent product 0.4777 × 0.5064 = 0.2419; the slip uses the joint value |
| [x] ALG-AC-04 | `kOfN` Poisson-binomial on five legs of 0.85 | P(all 5) = 0.4437; distribution sums to 1 |
| [x] ALG-AC-05 ★ | Risk band labels | combined probability 0.30 gives "25–50 %"; 0.015 gives "< 2 %"; "1 in N" = round(1/p) |
| [x] ALG-AC-06 | Builder and assistant show the compounded margin and "1 in N" | rendered; no EV-based ranking wording |
| [x] ALG-AC-07 | Auto-builder risk levels are combined-chance bands | 12 matches (DC 0.8, DNB 0.75, O2.5 0.7, 1X2 0.6, DC 0.4, DNB 0.25): conservative 3 legs → 0.48; balanced 4 → 0.18; 12 conservative → error, nearest 0.8⁶·0.75⁶ = 4.7 %; bold 1 leg → error, nearest 25 % |

**Data, fitting, backtest, calibration, aggregation and ratings (A6–A11).**

| ID | Case | Expected |
|---|---|---|
| [x] ALG-DATA-01 ★ | Parse a trimmed football-data.co.uk CSV fixture | teams, dates, FTHG and FTAG, PSCH/PSCD/PSCA read; missing columns become null (synthetic CSVs in the documented format: `tests/scripts/football-data-uk.test.mjs`) |
| [x] ALG-DATA-02 | The loader sends a non-AI user agent, caches, and makes at most one request per file per day | checked with `stubNetwork`: the honest `BetPredict/1.0` name (no AI crawler name, no browser disguise); robots.txt read and obeyed before each download; files mode 600 in a 700 folder; a finished season is never downloaded again |
| [x] ALG-DATA-03 | `npm run history:load` arguments | defaults: 14 leagues (9 main + EC, E2, E3, I2, SP2), this season and the 3 before, 3 s pause; `--div`, `--seasons` (year, range, list), `--dir`, `--pause-ms`, `--dry-run`; unknown flags, bad divisions, unstarted or reversed seasons and a pause under 1 s refused |
| [x] ALG-DATA-04 | `--dry-run` | prints the URLs it would read; nothing is fetched |
| [x] ALG-DATA-05 | A run over several files | one robots.txt read per run; a pause after each download only; a failed file is reported and skipped; a robots.txt refusal stops the run; summary of matches and Pinnacle closing-odds coverage |
| [x] M10-1 | League label → football-data.co.uk division (`tests/shared/fduk-names.test.mjs`) | every one of the 81 real slate labels maps right: covered leagues to their code, cups, play-offs and European competitions to `cup`, other countries, women's and lower leagues to null |
| [x] M10-2 | Team names → football-data.co.uk spellings | short forms (Man United, Ath Madrid, Ein Frankfurt, Nott'm Forest …) match; unknown, other squads (U21, Women) and names fitting two teams give nothing |
| [x] M11-1 | Model file schema (`tests/shared/dc-file.test.mjs`) | a good file passes; wrong version, model, division code, fit date, non-finite or out-of-range parameters, missing or extra team ratings and unknown verdict kinds are each rejected with a message |
| [x] M11-2 | `npm run model:fit` (`tests/scripts/model-fit.test.mjs`) | on a synthetic league: a valid file with fit date, ξ, teams, parameters and the verdict (never `model` against a market that knows the truth); a division with one season is skipped with a reason; no files or nothing fittable writes nothing |
| [x] S15-1 | Type check of the UI's logic (`tsconfig.json`, `npm run typecheck` in verify and CI) | `src/lib/**/*.js` and `src/hooks/**/*.js` are checked. The 19 errors on first inclusion were all option objects whose types were inferred from their `{}` defaults; JSDoc fixed them, and none was a runtime bug. A scratch file (not committed) with a string AbortSignal, a misspelt `ticketcount` and a string `now` failed with 3 errors |
| [x] S14-1 | `/api/slate?tickets=count` (`tests/server/body-cache.test.mjs`) | without `accumulators` (empty) and `mixed`, with `ticketCount` of built tickets and the matches unchanged; the default slate unchanged with a different ETag; gzip on the wire, 304 on its own ETag, served from the cached body (no JSON.stringify); any other `tickets` value is 400 `invalid_tickets` |
| [x] S14-2 | The app's next days (`tests/ui/day-switch.test.jsx`, `e2e/features.spec.mjs`) | `upcomingSummary` takes `ticketCount`, else counts a static file's tickets; `slateUrls(date, { ticketCount })` adds `&tickets=count` and leaves the static fallbacks whole; in a browser every next-day request carries it, today's slate is whole, and the Tomorrow button still says "N matches, N provisional tickets" |
| [x] S13-1 | Bundle budgets (`tests/scripts/check-budgets.test.mjs`, `npm run budget` in verify and CI) | a build inside its budgets passes (lazy chunks don't count); a main JS chunk over budget is named raw and gzipped; a missing build is a problem, not a pass; every committed budget states its reason; the CLI exits 1 or 0 and never rewrites the budgets |
| [x] S13-2 | Slate budget (`slateProblems`, `e2e/prod-smoke.spec.mjs`) | caps checked raw and gzipped, measured as sent (gzip over the network). 59,590 B gzip for 332 matches passes 80,000 B; with the cap at 50,000 B (mutation) the smoke check fails with the size named |
| [x] S13-3 | Slate budget scales with the day's matches (`tests/scripts/check-budgets.test.mjs`) | each cap is max(floor, per-match × matches): 60 matches inside the allowance pass; over it fails with the count named; a quiet day keeps the floor; no allowance or no count means floor only; `slateMatchCount` sums `sports[].matches`; the committed budget has the allowance and its 2026-12-12 reason. Live: 496 matches, 83,709 B gzip passes (it failed the fixed 80,000 B cap) |
| [x] S12-1 | Permissions-Policy (`tests/server/permissions-policy.test.mjs`, `vercel-config.test.mjs`, `e2e/features.spec.mjs`, `e2e/prod-smoke.spec.mjs`) | camera, microphone, geolocation, payment and USB off; on API responses including 404s; `vercel.json` sends the same value as the Express app; in a browser, `featurePolicy.allowsFeature('geolocation')` is false; the smoke check failed against production before the deploy |
| [x] A11Y-AXE-1 | Automated accessibility (`e2e/a11y.spec.mjs`, `e2e/axe.mjs`, `e2e/mobile.spec.mjs`; axe-core via `@axe-core/playwright`) | WCAG 2.0/2.1/2.2 A and AA plus best practice: all 12 pages in dark and light, the first-visit 18+ gate, two matches open, the command palette, the sign-in dialog, the builder with a pick, and at 375 px Predictions with the menu drawer open; no violations. Undoing the per-match statistics label (PR #165) fails it with `landmark-unique` named |
| [x] S11-1 | Target size, WCAG 2.5.8 (`e2e/mobile.spec.mjs`, `e2e/target-size.mjs`) | at 375 px, every visible control on all 12 pages is at least 24 × 24 px, or meets the spacing exception (a 24 px circle crosses no other target or small target's circle) or the inline exception. Passes on the e2e build; the same checker on production found nothing either |
| [x] S11-2 | The checker can fail | a control page: two crowded 20 px buttons and a 20 px-wide link against a neighbour fail; a link in a sentence, a lone 20 × 16 button and a 30 px button pass. With the spacing exception switched off (mutation), both S-11 tests fail |
| [x] S10-1 | Backup objective (`tests/server/slo.test.mjs`) | the last successful `cron:backup` is met within 26 h (inclusive), look soon within 50 h, then missed; unknown with no success (a failed run does not count); off where no backup is scheduled; the newest success counts in any record order |
| [x] S10-2 | Last success per job type (`tests/scripts/db.test.mjs`, memory and Redis adapters) | `lastSuccessfulJob(type)` keeps the backup after 100 newer jobs have trimmed it from the list; a later failure does not replace it; null before any |
| [x] S10-3 | `/api/health` and the admin panel | health finds a backup older than 200 recent jobs from the last-success record; off without `backupScheduled`; the admin panel shows "Backup: Met · 20 h" with its target |
| [x] S02-1 | Production smoke (`e2e/prod-smoke.spec.mjs`, `npm run smoke:prod`) | read-only: 11 public pages × 1280 and 375 px plus `/api/health`; no console error, uncaught exception, failed or 4xx/5xx same-origin request, non-2xx document, overflow at 375 px, unhealthy health or SLO breach. 23/23 against production on 2026-12-11; excluded from `npm run e2e` |
| [x] S02-2 | The smoke checks catch their faults (`e2e/smoke-faults.spec.mjs`, in `npm run e2e`) | a local server serves a clean page (no problems, also at 375 px) and one page per fault: console error, uncaught exception, 404 fetch, dropped connection, 900 px content at 375 px (fine at 1280), 500 document; health ok and warn pass, breach and 503 fail with the objective named |
| [x] S02-3 | Daily production smoke schedule (`tests/server/smoke-prod-workflow.test.mjs`) | `.github/workflows/smoke-prod.yml` runs once a day (`0 4 * * *`, 06:00 SAST) and by hand; it runs `npm run smoke:prod`, which exists; no secrets and a read-only token |
| [x] ADM-MFA-1 | Admin two-step requirement switch (`config.test.mjs`, `mfa.test.mjs`, `admin.test.jsx`, `two-step.test.jsx`) | `ADMIN_REQUIRE_MFA` off by default; `1` needs `MFA_KEY` (start-up error), other values refused. Off: admin without it reaches `/api/admin`. On: 403 `admin_mfa_required` and `adminMfaRequired: true` on the account; setup still works and then lets them in; turning it off closes the admin API again; members still get `forbidden`. The Admin page says "Turn on two-step sign-in" and calls no admin API; enabling clears the flag without a reload |
| [x] MOD-BM-1 | Benchmark when Pinnacle is gone (`dc-walkforward.test.mjs`, `model-fit.test.mjs`) | `toGames` uses Pinnacle closing odds, else the market-average closing odds (`closingSource` says which, null without either); the verdict records `benchmark: { pinnacle, average }` for the test period; with Pinnacle removed from the test season the verdict still judges the same matches |
| [x] MOD-NAMES-2 | Name aliases from the owner's download (`fduk-names.test.mjs`) | Sheff Weds and Sheffield Wed → Sheffield Weds; Sporting Lisbon and Sporting CP → Sp Lisbon; Sporting Braga → Sp Braga; neither crosses to the other club. `npm run model:names`: 92 % → 100 % of fixtures in loaded leagues |
| [x] V6-SUM-2 | Daytime summaries schedule (`vercel-config.test.mjs`) | `summaries-daytime` `46 4-23 * * *` calls `/api/cron/summaries` 20 times a day at :46; total runs 2,635 a month, under 5,000 |
| [x] UI-POSTED-1 | Tickets-posted sentence in a flex line (`dashboard.test.jsx`) | final, provisional, none and no-time variants are one child element, so the closing "." no longer wraps onto its own line on the Overview |
| [x] UI-WINNER-2 | Latest winner without fair odds (`dashboard.test.jsx`) | a winner whose `fairOdds` is null reads "Latest winner: 2-selection of …" with no "at fair odds —" |
| [x] SK-DATE-1 | Sportskeeda slug date (`sportskeeda.test.mjs`) | "december-10th-2026" and "8th-december-2026" read as dates; no year or an impossible date reads null; the scraped entry has `matchDate` and no `kickoffUtc` |
| [x] SK-DATE-2 | Undated matches routed by `matchDate` (`sportskeeda.test.mjs`) | of previews dated 10, 11, 12 and 13 Dec and one undated, the 12 Dec slate keeps the 12 Dec and undated ones, drops the past two and moves 13 Dec's to the next-day slate; a stated kick-off wins over the slug date |
| [x] API-CDN-1 | CDN cache for public data (`app.test.mjs`) | slate (both forms), dates, sports, stats and history answer 200 with `Cache-Control: public, max-age=30`, `CDN-Cache-Control: max-age=60, stale-while-revalidate=300` and no cookie; 404, 400 and health carry no CDN header |
| [x] UI-PRELOAD-1 | Lazy pages preload (`lazy-page.test.jsx`) | `preload()` imports once and the later render reuses it; a failed preload can be retried; on /sources the page module loads while the API has not answered (fails without the preload effect) |
| [x] UI-DASH-03 | Overview on today's slate (`dashboard.test.jsx`) | with one game settled and hidden from today's list, the Settled tile reads 1 (0 won · 1 lost · 0 void), Recently settled does not list it, says "1 game on this slate has finished" and its button opens /results |
| [x] S01-1 | Solidity audit (`docs/research/SOLIDITY_AUDIT.md`) | read-only production and local sweeps (12 pages × 3 widths, 0 errors), target sizes at 375 px, schedule run history, headers; 7 findings ranked with evidence; items S-10..S-15 appended; sources checked 2026-12-11 |
| [x] M35-1 | `frequencyCounts` (`tests/ui/frequency.test.jsx`) | probabilities to whole counts of 10 that always sum to 10 (largest remainder, ties to the earlier outcome); scales vectors not summing to 1; other totals |
| [x] M35-2 | `FrequencyGrid` and E2E-M13 | ten marks coloured by outcome, hidden from screen readers, with the sentence "Out of 10 matches like this: …"; "under 1" for an outcome with no mark; two-way sports without a draw; shown under the market and model bars; E2E-M13 sees ten marks and counts summing to 10 |
| [x] M34-1 | SLO thresholds (`tests/server/slo.test.mjs`) | slate, settlement and model graded ok / warn / breach at their targets (the target itself is met); no model file is off; a failed settle run does not count; unmeasurable is unknown |
| [x] M34-2 | `/api/health` | carries `slo` (a stale slate is a breach) while staying 200 with Redis up; cached (one slate read for two calls); null when it cannot be read |
| [x] M34-3 | Admin panel (`tests/ui/admin.test.jsx`, E2E-06) | Data quality shows each objective's status in words, its measure and its target; "unavailable" without them; E2E-06 sees them and `/api/health` agrees |
| [x] M33-1 | Newcomer prior (`tests/scripts/sparse-prior.test.mjs`) | the mean fitted strength of teams new in the latest season (below average for promoted sides), else the league average; a team with no match gets a forecast in prior mode, none in abstain mode |
| [x] M33-2 | Coverage and accuracy on a promotion league | prior mode scores the matches abstain mode skipped (none skipped); on the common matches it is not significantly worse, overall within 0.01 |
| [x] M33-3 | Ridge fit speed (`tests/scripts/dixon-coles.test.mjs`) | a ridge fit converges in under twice the sweeps of a plain fit (it took ~28× before the re-centring step) |
| [x] M32-1 | Score-driven filter (`tests/scripts/dc-dynamic.test.mjs`) | strengths move by κ × goal surprise in the right direction; forecasts use only earlier days; abstains with too little history; a publishable fit; ρ clamped into range at forecast time only |
| [x] M32-2 | Challenger vs tuned ξ | after a team's strength changes (`syntheticLeague` `change`), the dynamic model beats static ξ = 0 and ξ = 0.002 on the test season; adopted only when significant (not here over one season); on a stable league static is better |
| [x] M32-3 | `model:fit` records it | `dynamic` (adopted, κ, test numbers) per division; when adopted, the published strengths are the filtered ones and the verdict comes from the dynamic model's own test against the market |
| [x] M31-1 | Pool forecaster (`tests/scripts/pool.test.mjs`) | the equal-weight average; abstains unless both forecast; known when the later one is |
| [x] M31-2 | Pool in the backtest | scored on the same matches against the same market; never worse than the worse part (and the average) at market noise 0, 0.4, 2.5; beats both at noise 0.4 |
| [x] M31-3 | Pool verdict and gate | optional `verdict.pool` validated; a `model` pool verdict publishes the blend only with a market price; the model's own `model` verdict wins; on the slate the market keeps the headline and the blend is `forecasts.model` |
| [x] M31-4 | Blend provenance (`tests/ui/model-provenance.test.jsx`) | the model panel says "A 50/50 blend of the market and a Dixon–Coles model…" and that the blend beat the market |
| [x] M30-1 | E-process (`tests/shared/evalue.test.mjs`) | e-values stay positive; bets are predictable; false-alarm rate ≤ α at the H0 boundary (equal expected Brier; measured 0.6 % in 1000 runs of 300); ≤ 1 % when the model is better; a flat model against a true market is caught in ≥ 90 % of runs within 400 matches (measured 93.5 %, median 178) |
| [x] M30-2 | `monitorModel` and the gate | counts only settled matches with both pre-kick-off forecasts under the current fit, each once; a tripped monitor turns the division off with the reason, and an unreadable monitor fails closed |
| [x] M14-1 | `npm run model:names` (`tests/scripts/model-names.test.mjs`) | counts covered, cup, other-league and no-league fixtures; match rate per division (divisions without loaded teams are left out of the rate); unmatched names by frequency; teams from the model file, else the newest downloaded season; a clear error with nothing to match against |
| [x] M13-1 | Model provenance on the match panel (`tests/ui/model-provenance.test.jsx`) | the model panel shows the model's own forecast (also when a market price leads), the fit, the backtest season, matches and skill, and a football-data.co.uk link; an old slate's stored model forecast without `modelInfo` is not shown as the model |
| [x] M13-2 | Sources page credit | a "Model data" panel credits football-data.co.uk and says only derived statistics are shown |
| [x] E2E-M13 | Journey with a fixture model file (`e2e/fixtures/football-dc.json`, through the real loader and gate) | Arsenal v Chelsea's panel shows the provenance and credit; a match outside the fixture's teams shows none; /sources shows the Model data credit |
| [x] M12-1 | `loadFootballModel` (`tests/scripts/football-model.test.mjs`) | no file → null silently; unreadable, non-JSON or invalid file → null with a warning; a valid file loads |
| [x] M12-2 | The gate (`footballModelForecast`, `modelPredict`) | on only for verdict `model`, a fit ≤ 14 days old and not after the slate date, and both teams matched; each other case stays off with its reason; non-football sports unchanged |
| [x] M12-3 | The slate with a model file | no file, "market stays" or a stale fit leave every match unchanged; an open gate gives score-matrix probabilities, `forecasts.model` and `modelInfo` to matched matches only, no tips; a market price still leads the headline numbers |
| [x] M10-3 | `resolveFixture` | label first, both teams in that division; no label: only when exactly one fitted division has both teams; each failure names its reason |
| [x] ALG-FIT-01 ★ | Synthetic league (20 teams × 3 seasons, seeded generator, true HFA 0.25) | fitted HFA within ±0.06; Σα = 0; runs in < 2 s |
| [x] ALG-FIT-02 | Time decay: ξ = 0 gives the same result as the unweighted fit; a larger ξ moves estimates toward recent form | as stated |
| [x] ALG-FIT-03 | A promoted team with no history | the ridge prior gives finite, shrunk ratings |
| [x] ALG-FIT-04 | ξ tuned per league out of sample | `tuneXi` picks the grid value with the lowest walk-forward log loss on the seasons before the test season |
| [x] ALG-BT-01 ★ | Leakage guard: an input timestamped after kickoff | the harness throws |
| [x] ALG-BT-02 | Backtest of the market against itself | skill 0; Diebold–Mariano not significant |
| [x] ALG-BT-03 | Walk-forward forecasters on football-data.co.uk-shaped games | the market de-margins closing odds timestamped before kick-off and abstains without them; the model fits only on days before the match day, refits weekly (30–80 fits over 2 seasons, not one per match), abstains with too little history or for a team with too few matches |
| [x] ALG-BT-04 | Held-out test season and verdict | ξ tuned on earlier seasons, only the last scored; a market built from the true probabilities beats the model ("market stays"); a noisy market loses ("model beats the market" only when Diebold–Mariano p < 0.05); under 200 matches "too few to judge"; one season refused |
| [x] ALG-BT-05 | `npm run backtest` | reads only the season files on disk (never fetches; with none it says to run `npm run history:load`); per-division ξ, scores and verdict; a division that fails is reported and the rest run; `--div`, `--xi`, `--dir`; report written mode 600 and credited to football-data.co.uk |

ALG-FIT-* and ALG-BT-* run on a seeded synthetic league (`syntheticLeague` in `scripts/lib/models/dixon-coles.mjs`), not football-data.co.uk data: `tests/scripts/dixon-coles.test.mjs`, `tests/scripts/dc-walkforward.test.mjs` and `tests/scripts/backtest-cli.test.mjs` (the last two write the league as football-data.co.uk-format CSVs). ALG-FIT-01 holds on seeds 11–13; across seeds 1–40 the fitted home advantage averaged 0.255 (sd 0.032) and 3 of 40 fell outside ±0.06, as that spread predicts. A fit takes about 25 ms.
| [x] ALG-CAL-01 | PAV isotonic regression on a known sequence | the textbook monotone result |
| [x] ALG-CAL-02 | Platt on perfectly calibrated data | slope ≈ 1, intercept ≈ 0 |
| [x] ALG-CAL-03 | ECE of perfectly calibrated bins | 0 |
| [x] ALG-AGG-01 ★ | `nEff(m = 5, ρ = 0.6)` | 1.4706 |
| [x] ALG-AGG-02 | Naive Bayes: market (0.45, 0.28, 0.27) and one tipster (accuracy 0.5) picking H | (0.620, 0.193, 0.186) |
| [x] ALG-AGG-03 | Pool (0.50, 0.30, 0.20), (0.60, 0.25, 0.15) and (0.45, 0.30, 0.25) | linear (0.517, 0.283, 0.200); log (0.518, 0.285, 0.198) |
| [x] ALG-AGG-04 ★ | Consensus UI | shows "≈ n independent" and the agreement-not-probability note |
| [x] ALG-ELO-01 ★ | World Football Elo W_e | dr = 0 gives 0.5; dr = 120 gives 0.6661; G(3-goal win) = 1.75 |
| [x] ALG-ELO-02 | NBA carryover 0.75 × 1754 + 0.25 × 1505 | 1691.75 |
| [x] ALG-ELO-03 | NHL: MOVmult(1); P(OT \| EloDiff = 0) | 0.8048; 0.2438 |
| [x] ALG-G2-01 ★ | Glicko-2, Glickman's example (1500 / 200 / 0.06, τ = 0.5) | v 1.7785; Δ −0.4834; r′ 1464.06; RD′ 151.52; σ′ 0.05999 (the paper rounds its intermediates; full precision gives v 1.77898, so match within 1e-3 / 0.02 / 0.01 / 1e-5) |
| [x] ALG-PI-01 | Pi-rating ĝ(R) = sign(R)·(10^(\|R\|/3) − 1), λ = 0.035, γ = 0.7 | ĝ(0) = 0; ĝ(3) = 9; symmetric in sign |
| [x] ALG-ELO-04 ★ | A sport with no verified method | the model is `unavailable`; no unverified constants (see the report's unverified list) |

### 3.12 Accumulator tickets: several per size, mixed sports (`PROMPT_ACCA_TICKETS.md`; `tests/shared/accumulators.test.mjs`)

| ID | Case |
|---|---|
| [x] ACCA-T-01 ★ | Each size builds 6 tickets on a pool large enough; ids `<date>-<size>-<n>` are unique; output is deterministic |
| [x] ACCA-T-02 ★ | No two tickets of a size have the same match set; `overlapMax` is the true largest overlap, ≤ floor(size/2) while the pool allows |
| [x] ACCA-T-03 ★ | With ≥ 2 sports in the pool, every ticket has ≥ 2 sports and no sport over two-thirds of the legs (unless `sportCapRelaxed`; a lopsided pool still gets the second sport in) |
| [x] ACCA-T-04 ★ | Every leg is one of `legCandidates`; one leg per match; no settled matches |
| [x] ACCA-T-05 | A small pool gives fewer tickets with `ticketsBuilt` and `reason`; none are padded. A leg without an estimate makes the ticket's chance, fair odds and band null (05b) |
| [x] ACCA-T-06 ★ | Old single-accumulator slates normalise to ticket 1 of 1 and still grade; `accumulatorStats` counts `tickets` and `days` |
| [x] ACCA-T-07 | AI summaries are requested for at most `ACCA_AI_MAX` tickets (default 11 = `ACCA_SIZES.length`, ticket 1 of each size); the rest are marked `aiSkipped` |
| [x] ACCA-T-08 ★ | UI: the ticket switcher changes the legs table; the URL `ticket` is honoured; Copy, Open in builder and Track as placed act on the selected ticket |
| [x] ACCA-T-09 | The assistant's accumulator context stays under `ACCA_CONTEXT_CHARS` (8,000) with 66 tickets (11 sizes), lists every ticket, and says "no probability estimate" rather than a % |
| [x] ACCA-T-10 | `rebuild-accas` rebuilds from a stored slate without any `fetch` call; `--sizes 2,4,5` rebuilds only those sizes and keeps the other tickets and their AI summaries |
| [x] ACCA-T-11 | Sizes 2, 4 and 5 (added 2026-12-07) follow every ticket rule (ACCA-T-01..03 loop over `ACCA_SIZES`); the page still opens on 6; the assistant lists all 66 tickets within its budget |
| [x] ACCA-T-12 | Regression: a sport with a single open match is not forced into every ticket; the sport cap applies only when two sports have ≥ 2 open matches |
| [x] ACCA-T-13 | No match is in more than half of a size's tickets while the pool can spare it |
| [x] ACCA-T-14 | Ticket 1 of each size draws on different games when legs are equally strong (date-seeded tie-break and day-wide use, not alphabetical order) |
| [x] ACCA-T-15 | Regression: an AI summary cut off or empty is retried once with more room; a reply still cut off is trimmed to its last full sentence |

### 3.12b Excluded matches (`config/excluded-matches.json`; `tests/scripts/exclusions.test.mjs`)

| ID | Case |
|---|---|
| [x] EXCL-01 | A listed match leaves its sport; sport `count`, `totals` and `ingest.tipsBySource` are corrected |
| [x] EXCL-02 | The ticket sizes holding it are reported; matching is by sport and id; an empty sport is removed |
| [x] EXCL-03 | The list is read from JSON; a missing file is an empty list; an entry without `id` or `sport` is an error; the shipped list holds USC v Penn State |
| [x] EXCL-04 | `rebuild-accas` drops excluded matches first; with `--sizes` it also rebuilds every size whose kept tickets held one (`tests/scripts/rebuild-accas.test.mjs`) |
| [x] EXCL-05 | The fetch drops them after carrying the stored slate forward, and rebuilds published tickets that held one (`tests/scripts/pipeline.test.mjs`) |

### 3.13 Fresh data and settled results (`PROMPT_FRESH_DATA.md`)

| ID | Case |
|---|---|
| [x] FRESH-01 ★ | The slate date is the Africa/Johannesburg local date (`SLATE_TZ`), also at 23:30 UTC; the fetch uses it (`tests/shared/dates.test.mjs`) |
| [x] FRESH-02 ★ | `settle` grades finished matches on earlier slates, matching short names ("Nottm Forest") on the slate's own date only, never when two results fit, and rewrites their history files (`tests/scripts/settle-fresh.test.mjs`) |
| [x] FRESH-03 ★ | The refresher fetches when the slate is from an earlier day (local date) or older than the interval, settles only when today's is fresh, does nothing when disabled, and never runs twice at once (in process or across servers via the Redis lock) (`tests/server/auto-update.test.mjs`, `tests/scripts/store.test.mjs`) |
| [x] FRESH-04 | A refresher failure is logged and reported in `GET /api/admin/refresh` → `auto` and the admin panel; a store error is caught and the lock released (`tests/server/auto-update.test.mjs`, `tests/server/admin.test.mjs`, `tests/ui/admin.test.jsx`) |
| [x] FRESH-05 ★ | The API serves the newest slate after a refresh without a restart; a refresh runs fetch then settle and clears the cache (`tests/server/app.test.mjs`, `tests/server/admin.test.mjs`) |
| [x] FRESH-06 ★ | UI: settled matches show won/lost with scores on Results; a stale latest slate shows the "not today" notice (not on a picked past date); untipped matches are not counted as pending (`tests/ui/app.test.jsx`, `tests/ui/stale-notice.test.jsx`) |

### 3.14 Improvements loop (`PROMPT_IMPROVE.md`)

| ID | Case |
|---|---|
| [x] IMP-01-1 ★ | The same fixture on two slates (team-key variants, no kick-off date) gets one identity; different fixtures keep their own (`tests/scripts/fixture-once.test.mjs`) |
| [x] IMP-01-2 ★ | `computeStats` counts it once: overall, by source, by sport, daily, prediction level; `duplicates` reported |
| [x] IMP-01-3 | Per-date summaries (`/api/dates`, Results) count it on one date; one slate on its own is unchanged |
| [x] IMP-01-4 | `accumulatorStats`: both tickets count and grade; the shared leg counts once |
| [x] IMP-01-5 | The slate dated on the kick-off date is preferred |
| [x] IMP-01-6 | Kept apart: different kick-off dates, reversed teams, another sport, slates more than 3 days apart |
| [x] IMP-01-7 | Stored history is not rewritten (dedupe on read; inputs unchanged) |
| [x] IMP-01-8 | A repeated entry on one slate does not create a second duplicate |
| [x] IMP-02-1 ★ | The kick-off is read from a saved Sports Mole preview (UK time → UTC) (`tests/scripts/kickoff-times.test.mjs`, fixture `tests/scripts/fixtures/sportsmole-blackburn-norwich.html`) |
| [x] IMP-02-2 | Summer time, whole hours, 12.30pm and 12am convert; a header with no time, no header or an impossible date gives null |
| [x] IMP-02-3 | `zonedToUtc` on both sides of the clock change, and in Johannesburg |
| [x] IMP-02-4 | The SportsMole scraper keeps the stated kick-off; an article without one stays TBD |
| [x] IMP-02-5 | football-data.org fills a missing kick-off, never overwrites a stated one, leaves an uncovered match as it was; report `kickoffs` |
| [x] IMP-02-6 | A stated UTC kick-off decides the status: tomorrow's match on today's slate is upcoming (`tests/ui/lib.test.js`) |
| [x] IMP-02-7 | `kickoffDay` names the day only when the kick-off is on another date than the slate |
| [x] IMP-02-8 | Regression: the merged extras and the slate match keep the stated kick-off (the merge dropped it) |
| [x] IMP-03-1 ★ | Settlement marks each unsettled tipped match with the result source that lists it, or none; settled and untipped matches are left alone; an unchanged mark keeps its first `checkedAt` (`tests/shared/coverage.test.mjs`) |
| [x] IMP-03-2 | Football is not marked when football-data.org was not asked; The Odds API covers basketball only when configured |
| [x] IMP-03-3 ★ | "No result source" only 48 h after kick-off (after the slate day when no time is stated); never for a listed, settled or unchecked match |
| [x] IMP-03-4 | Coverage per sport and competition, each fixture once, worst first |
| [x] IMP-03-5 | `settle` marks the slates and saves them; a second run with the same answer saves nothing (`tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-03-6 ★ | Not pending in `computeStats`, the per-date summary or daily rows; `noSource` and `coverage` served |
| [x] IMP-03-7 | Admin data quality: `noResultSource` and the competitions with gaps (`tests/server/admin.test.mjs`) |
| [x] IMP-03-8 | UI: status `no_source` 48 h on; not counted as pending in the KPIs (`tests/ui/lib.test.js`) |
| [x] IMP-03-9 | The Data sources page lists every competition with its gaps; says so when not reported or no gaps; badge label (`tests/ui/coverage.test.jsx`) |
| [x] IMP-03-10 | The admin data-quality panel shows the count and the competitions (`tests/ui/admin.test.jsx`) |
| [x] IMP-03-11 | "West Brom" and "Athletic Bilbao" match football-data.org's names (`tests/shared/identity.test.mjs`) |
| [x] IMP-03-12 | A match kicking off after the checked window stays unchecked; an earlier run's mark is taken back |
| [x] IMP-03-13 | The competition is read from the Sports Mole header and kept through the merge (`tests/scripts/kickoff-times.test.mjs`) |
| [x] IMP-03-14 | Regression: football-data.org's `dateTo` is exclusive; settlement asks for the day after the window |
| [x] IMP-03-15 | `settle` names an unlisted Sports Mole match's competition from its article, once |
| [x] IMP-04-1 ★ | Statarea: the saved page parses to upcoming matches with a 1 / X / 2 tip, competition and date; played matches and Double Chance tips are skipped (`tests/scripts/statarea.test.mjs`, fixture `tests/scripts/fixtures/statarea-predictions.html`) |
| [x] IMP-04-2 | The scraper keeps the slate date only, with provenance and no price or confidence; a failed request is an error report |
| [x] IMP-04-3 | Registered (robots and terms notes), slate source meta, kind `expert`, Data sources row |
| [x] IMP-04-4 | A Statarea tip joins the same fixture from another source; an unlisted match is added with its competition |
| [x] IMP-04-5 | Regression: a result pick is restated with the fixture's team names ("Aris" → "Aris Limassol", reversed listings flipped); "Man Utd to win" had named no fixture team and would have been graded void (`tests/scripts/pipeline.test.mjs` ING-06) |
| [x] IMP-05-1 | Statistics ask football-data.org for the slate date and the 3 days after in one request (`dateTo` exclusive) (`tests/scripts/stats-window.test.mjs`) |
| [x] IMP-05-2 ★ | A preview on today's slate for a match kicking off tomorrow gets its statistics (was: slate date only; 4 of 18 covered matches had them) |
| [x] IMP-05-3 | The provider's match must be on the stated kick-off date; an undated match prefers the slate date |
| [x] IMP-05-4 | A fetch run keeps a match's settlement mark (`resultSource`), which the next settle updates |
| [x] IMP-05-5 | Regression: form and head-to-head read the whole season list and keep the finished matches (`?status=FINISHED` returned 104 of 228 Championship results) |
| [x] IMP-05-6 | Regression: football sources stating different times on the same date (21:00 v 20:00 UTC) are one match, never two rows with the same id (React duplicate-key warning); other dates stay apart |
| [x] IMP-05-7 | An added match never takes an id already on the slate |
| [x] IMP-05-8 | Regression: `carryForward` folds an earlier run's row into the same fixture under its new id (`formerIds`), keeping a result; another date stays apart (Venezia v Sassuolo was on 2026-12-07 twice) |
| [x] IMP-05-9 | A saved slip leg keyed by the old id still finds and grades its match |
| [x] IMP-05-10 | Published tickets are rebuilt when a leg names no match on the slate or one ticket holds the same match twice (8 tickets did on 2026-12-07) |
| [x] IMP-06-1 | The seeded generator is reproducible, draws Poisson counts with the right mean, and builds 20 × 19 × 3 matches with Σα = 0; `fitDC` refuses empty input, negative goals, a bad date and a team playing itself (`tests/scripts/dixon-coles.test.mjs`) |
| [x] IMP-06-2 | A fit prices a fixture through the shared score matrix (ρ inside its bounds, 1X2 sums to 1); an unknown team is an error |
| [x] IMP-06-3 | A noisier copy of the market scores worse (negative skill, positive DM statistic); a fitted model runs through the harness walk-forward, abstaining during burn-in |
| [x] IMP-07-1 | The e2e server serves today's slate with built tickets (sizes 2–6 × 6 tickets; 8–30 not enough), yesterday's slate with settled matches, and a stand-in refresher (no child processes); `npm run e2e` 13/13 |
| [x] IMP-08-1 ★ | Chat: a question and a reply with `<script>`, `<img onerror>` and a `javascript:` link show the characters typed, inside bold, lists and citations; no element is created, no handler runs; the question is sent unchanged (`tests/ui/sec06.test.jsx`) |
| [x] IMP-08-2 | A conversation title with markup is text in the history list |
| [x] IMP-08-3 | Saved-accumulator names with markup are text in the builder's saved list, its name field and "editing" line, both compare tables, and the bet tracker |
| [x] IMP-08-4 | Server: the name and a renamed conversation title come back exactly as sent, as `application/json` with `nosniff` and a CSP whose `script-src` has no `'unsafe-inline'` (`tests/server/sec06.test.mjs`) |
| [x] IMP-09-1 ★ | `npm run build`: the main JS chunk is smaller than the 417.85 kB baseline (306.60 kB); 11 pages and the assistant are separate chunks; no "dynamically imported … but also statically imported" warning |
| [x] IMP-09-2 | No page behaves differently: `npm run e2e` 13/13 and the UI suite green; keys typed right after opening the command palette are not lost (it stays in the main chunk; `app.test.jsx` command palette) |
| [x] IMP-10-1 | `GET /api/auth/session`: 200 `{ user: null }` signed out (also after logout or with a forged cookie), the user signed in, `no-store`; the app uses it, so a visitor's console shows no failed request (`tests/server/auth.test.mjs`) |
| [x] IMP-10-2 | Regression: several tickets of one size and date in the BetPredict history are separate rows showing their ticket, with distinct expand labels and no duplicate-key warning; the CSV has a Ticket column (`tests/ui/tracker.test.jsx`, `tests/ui/csv.test.jsx`) |
| [x] IMP-10-3 | Secrets sweep (manual, recorded in BUILD_STATUS): `.env` never tracked or committed; real key values in no tracked file, `dist/` file or commit; no `OPENROUTER` in `dist/` |
| [x] IMP-10-4 | No-fake-data sweep (manual, recorded): no seeded randomness for displayed probabilities, no sample or placeholder content in `src/`; smoke of every page at 1280 and 375 px with 0 console errors |
| [x] IMP-11-1 | `nextDailyBuild`: the next 00:01 in the slate zone, today if not yet past, else tomorrow (`tests/server/auto-update.test.mjs`) |
| [x] IMP-11-2 | The updater wakes at 00:01 even when the hourly tick would come later, then returns to hourly; `status()` reports `dailyBuildAt` |
| [x] IMP-11-3 | The 00:01 tick sees yesterday's slate and runs fetch + settle (the fetch builds the new date's tickets) |
| [x] IMP-11-4 | A failed run (exit code or error) retries after 5 min; a locked skip keeps the normal interval |
| [x] IMP-11-5 | Overview accumulator panel: "N tickets posted <time>. New tickets are posted every day at midnight." with a `<time>` (`tests/ui/dashboard.test.jsx`) |
| [x] IMP-11-6 | No tickets for the date: "No tickets posted for this date." plus the schedule, never an invented time |
| [x] IMP-11-7 | Accumulators page shows the posted count and time and the midnight schedule (`tests/ui/accumulators.test.jsx`) |
| [x] IMP-11-8 | Admin Refresh line names the next daily ticket build (`tests/ui/admin.test.jsx`) |
| [x] IMP-12-1 | `summariseAccumulators` with `onlyMissing` asks only for tickets without a summary and keeps those already written (`tests/shared/accumulators.test.mjs`) |
| [x] IMP-12-2 | A later fetch on tickets posted with a failed AI report fills the missing summaries, keeps the tickets, legs and `builtAt`, adds `retriedAt`; without a key nothing is attempted (`tests/scripts/pipeline.test.mjs`) |
| [x] IMP-13-1 | An empty state's title is an h2 on its own and an h3 inside a titled panel; an untitled panel does not shift it (`tests/ui/components.test.jsx`) |
| [x] IMP-14-1 | `parseSoccerVital` on the saved 8 Dec page: page date, teams, competition, UTC kick-off, 1X2 tip, goals tip, predicted score, match link (`tests/scripts/soccervital.test.mjs`) |
| [x] IMP-14-2 | The day-page URL for a date (`?date=DD-MM-YYYY`) |
| [x] IMP-14-3 | Scrape keeps the local slate date's matches not yet kicked off (both overlapping UTC pages); tips: 1/X/2 → Match Result, O/U → Total Goals 2.5, score → Correct Score; no odds, no Double Chance |
| [x] IMP-14-4 | A page for another date is ignored; an HTTP error becomes the source report |
| [x] IMP-14-5 | Registered (`sv`) with robots, terms and the user's decision; enabled; labelled; on Data sources |
| [x] IMP-14-6 | SoccerVital tips join a fixture from another source and set its kick-off |
| [x] IMP-15-1 | Regression: on a match two sources cover, each tip's `sourceUrl` is its own source's page (`tests/scripts/soccervital.test.mjs`) |
| [x] IMP-15-2 | `parseSoccerVitalFinal`: a score only from a page that says FT; none for an upcoming page, HT or junk |
| [x] IMP-15-3 | `soccerVitalFinals`: only unsettled football matches with a SoccerVital page, ≥ 2 h 15 min after kick-off, within the page budget; a failed fetch is skipped |
| [x] IMP-15-4 | `settle` run settles a match from its SoccerVital page (`tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-24-1 | `soccerVitalFinals`: a match with no kick-off is read once its slate's local day is over, and for `SV_NO_KICKOFF_DAYS` (3) days only (`tests/scripts/soccervital.test.mjs`) |
| [x] IMP-24-2 | A page read for a match with no kick-off that does not say FT settles nothing |
| [x] IMP-24-3 | `settle` reads SoccerVital pages oldest slate first, within the same page budget, so the newest slate cannot use it up (`tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-24-4 | `parseStatareaFinals`: league scores from a recorded Statarea date page; competitions where extra time is possible (cups, knockouts, play-offs) skipped (`tests/scripts/statarea-results.test.mjs`) |
| [x] IMP-24-5 | `statareaFinals`: one date page per slate day that is over, only while unsettled tipped football remains, for 3 days; a failed fetch is logged and skipped |
| [x] IMP-24-6 | `markResultSources`: a match with a Statarea tip is listed by Statarea, except in a competition where extra time is possible (`tests/shared/coverage.test.mjs`); IMP-16-1's no-source example now uses a Sportskeeda tip |
| [x] IMP-24-7 | With `STATAREA_RESULTS=1`, `settle` settles a match only Statarea lists from its date page (off by default, nothing is fetched); a play-off match on the same page is not settled (`tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-24-8 | The Sources page names Statarea date pages (league matches only, when enabled) among the result sources (`tests/ui/coverage.test.jsx`) |
| [x] IMP-24-9 | `collectResults` takes a TheSportsDB score only for a finished event (`strStatus` FT); in-play (1H, 2H, HT), not started, AET, PEN and a missing status are rejected (`tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-24-10 | `unsettleSlate` removes the named fixture's result only, keeps an audit record (`resultRemoved`), and clears mixed-ticket legs that copied it (`tests/scripts/unsettle.test.mjs`) |
| [x] IMP-24-11 | The fixture date must agree (kick-off date, or the slate date); each team name given must be whole words of the stored name (accents ignored), so a different club sharing a word is not hit |
| [x] IMP-24-12 | `parseArgs` requires date (YYYY-MM-DD), home, away and reason; `--apply` is off by default |
| [x] IMP-24-13 | `run` scans every retained slate, saves only with `--apply`, and logs what it found or would remove |
| [x] IMP-24-14 | Statarea is a result source only with `STATAREA_RESULTS=1` (it states no match status): off by default, coverage does not count it and settle fetches no Statarea page (`tests/shared/coverage.test.mjs`, IMP-24-7 in `tests/scripts/settle-fresh.test.mjs`) |
| [x] IMP-24-15 | `parseOpenLigaMatches`: the "Endergebnis" of finished matchday games only, dated by the local kick-off date; every match listed as a fixture (`tests/scripts/openligadb.test.mjs`, recorded `fixtures/openligadb-uel2026.json`) |
| [x] IMP-24-16 | No score unless it is a 90-minute final: unfinished, knockout round, extra time or penalties recorded, no Endergebnis, or kick-off still ahead are all rejected |
| [x] IMP-24-17 | German place names become English, and the slate's own spellings of the 10 Dec Europa League matches find their scores |
| [x] IMP-24-18 | `openLigaResults`: one request per league with the `BetPredict/…` User-Agent; a failed league is recorded and the rest continue |
| [x] IMP-24-19 | Coverage marks a match OpenLigaDB lists as listed by OpenLigaDB |
| [x] IMP-24-20 | `collectResults` asks OpenLigaDB, and settle grades a Europa League match only it lists |
| [x] IMP-24-21 | The Data sources page names OpenLigaDB and shows its ODbL 1.0 attribution with a link (`tests/ui/coverage.test.jsx`) |
| [x] IMP-24-22 | A score's source travels through `put`, `lookup` (exact, reversed, name variant) into `result.source`; a score without one records none (`tests/scripts/openligadb.test.mjs`) |
| [x] IMP-24-23 | Each collector tags its scores: The Odds API, Manual override, TheSportsDB (`pipeline.test.mjs`, IMP-24-9), OpenLigaDB (IMP-24-20), SoccerVital (IMP-15-4) and Statarea (IMP-24-7) |
| [x] IMP-24-24 | The Results page has a "Score from" column, "Not recorded" for older results (`tests/ui/results-source.test.jsx`) |
| [x] IMP-16-1 | A football match with a SoccerVital page is marked `provider: 'SoccerVital'` (also without football-data.org) and is never "no result source" (`tests/shared/coverage.test.mjs`) |
| [x] IMP-17-1 | `extractTipLines` reads "Tip N - Market: Pick" and "Tip N - Goals - Over/Under 2.5 - Over 2.5 goals" (→ Total Goals / Over 2.5) as well as the older "Tip N: Market - Pick" (`tests/scripts/sportskeeda.test.mjs`) |
| [x] IMP-17-2 | `sportskeedaFootballLinks` finds articles in the news sitemap and the tag page, absolute or relative, once per fixture |
| [x] IMP-17-3 | The Barcelona v Manchester City article found via the sitemap gives 2-1 and three stated tips; a 404 article is skipped |
| [x] IMP-17-4 | One listing failing still scrapes; all listings failing is an error |
| [x] IMP-18-1 | `sportsMoleLinks` takes preview links with or without a competition segment, once per fixture (`tests/scripts/sportsmole.test.mjs`) |
| [x] IMP-18-2 | The Barcelona v Man City preview (under `/champions-league/preview/`) gives 3-2, its kick-off and competition; a 404 preview is skipped |
| [x] IMP-19-1 | `dropOtherDayMatches` removes games whose kick-off is on another local day (00:45 SAST next day counts as tomorrow), keeps undated ones, recounts (`tests/scripts/today-only.test.mjs`) |
| [x] IMP-19-2 | Posted tickets with an other-day leg are rebuilt and the new ones hold only that day's games |
| [x] IMP-19-3 | `visibleMatches`: today's slate lists only unfinished games except on Results; other days are whole (`tests/ui/lib.test.js`) |
| [x] IMP-19-4 | `buildAccumulators` with `now` never uses a game that has kicked off; undated games still can be |

## 4. Golden conversation ★ (`tests/server/golden-conversation.test.mjs`)

Drive `POST /api/assistant` (supertest) as a logged-in user, with the fixture slate from
`tests/fixtures.mjs` (≥ 8 open football matches across markets) and a **scripted model**. The
model emits only tool calls and short text. Every assertion checks server state and tool
output, never the model's prose.

| ID | User says | Scripted model action | Assert |
|---|---|---|---|
| [x] AI-E2E-01 | "Build me a 5-game football accumulator for today" | `get_fixtures`, then `build_accumulator {legs:5, sport:"football"}` | 5 legs, 5 distinct matches, all on the slate, all open |
| [x] AI-E2E-02 | (same response) | n/a | the returned slip's combined odds equal ∏ leg odds (CALC rules); `actions` lists the tools |
| [x] AI-E2E-03 | "Remove the third match" | `remove_selection {position:3}` | 4 legs; the removed match is gone; odds recomputed |
| [x] AI-E2E-04 | "Replace it with an over 1.5 goals pick" | `find_selections {market:"totals"}`, then `add_selection {selection_id}` (Over 1.5) | 5 legs; the new leg is Over 1.5 on a match not already in the slip |
| [x] AI-E2E-05 | (model tries a bogus id first) | `add_selection {selection_id:"fake"}` | tool error; slip unchanged; the loop recovers with the valid id |
| [x] AI-E2E-06 | "Set a R500 stake" | `set_stake {stake:500, currency:"R"}` | return = 500 × combined odds, 2 dp |
| [x] AI-E2E-07 | "Why these selections?" | `get_accumulator` and `get_match_predictions` | reply data cites only providers and consensus present on the slate |
| [x] AI-E2E-08 | "Save it as Weekend punt" | `save_accumulator {name}` | persisted for this user; `GET /api/accumulators` lists it with identical legs and odds |
| [x] AI-E2E-09 | (dashboard) | n/a | `GET` dashboard data, or a UI render, shows the saved accumulator |
| [x] AI-E2E-10 | "Make one with odds between 500 and 1000 using 2 legs" | `build_accumulator {legs:2, min_total_odds:500, max_total_odds:1000}` | not satisfiable, so a structured "cannot" result with the reason and the closest alternative; the slip is unchanged |

Also run AI-E2E-01..06 **logged out** (slip passed in the request body, no persistence), and
check that AI-E2E-08 returns "sign in required".

## 5. End-to-end journeys (Playwright, B17)

Run against `npm run build` and `npm run server`, with a seeded in-memory or test Redis and a
stubbed OpenRouter (env `OPENROUTER_BASE_URL` pointing to a local stub). Viewports: 375 × 812
and 1440 × 900.

| ID | Journey |
|---|---|
| [x] E2E-01 ★ | First visit: 18+ gate, then the dashboard loads with real fixture data and freshness |
| [x] E2E-02 ★ | Predictions: filter by sport, expand a match, add a selection; the slip counter is 1 |
| [x] E2E-03 ★ | Builder: add 3 legs, enter stake 100; combined odds and return match the computed values; save; it appears in the saved list |
| [x] E2E-04 ★ | Register, log in, import the local slip, log out, log back in; the saved accumulator is still there |
| [x] E2E-05 ★ | Assistant: "build a 3-leg accumulator", a card appears, Open builder shows the same legs |
| [x] E2E-06 | Admin: an admin logs in, toggles a source, sees the job list; a normal user gets 403 at `/admin` |
| [x] E2E-07 | Mobile 375 px: navigation drawer, assistant sheet and builder usable; no horizontal scroll |
| [x] E2E-08 ★ | Accumulators: sizes 2–30 listed, 6 pressed by default; 6 tickets for 6 selections, Ticket 3 shows a different ticket and sets `?ticket=3`; another size starts at ticket 1; 30 selections says "Not enough selections"; `?size=5&ticket=2` opens that ticket (`e2e/features.spec.mjs`) |
| [x] E2E-09 | Results: yesterday's settled matches (won, lost, void) with graded pick, score and result; pending not listed; Won / Lost / Void / Pending 1 each; today says "No settled matches" |
| [x] E2E-10 | Stale slate: browser clock two days ahead → "Today's slate is not published yet … 2 days ago" with "Check again"; no notice on a day picked from the history |
| [x] E2E-11 | Admin Refresh: "Refresh now" starts a run, the panel says it started and then "Last manual run finished at …"; the button is enabled again |
| [x] E2E-12 | 375 px: size picker, ticket switcher, a size without enough selections, Results and the stale notice, with no sideways scrolling (`e2e/mobile.spec.mjs`) |
| [x] E2E-13 | Performance at 1280 px: the hit-rate tables show n, won–lost and the 95% interval, and nothing reaches past its panel (`e2e/features.spec.mjs`) |
| [x] E2E-14 | Performance at 375 px: the same, with no sideways scrolling (`e2e/mobile.spec.mjs`) |
| [x] E2E-15 | Core Web Vitals (`e2e/vitals.spec.mjs`, project `vitals`): all 12 pages at 375 px with CPU 4x slower and a slow network keep LCP within `config/budgets.json` `webVitals.lcpMs` (4,000 ms) and CLS under `webVitals.cls` (0.1); a page over a ceiling gets one more load and is judged on the better one |

## 6. Manual smoke check (record the date and result in the iteration's entry in ENTERPRISE_PROGRESS.md)

```bash
npm run redis && npm run update     # slate fetched; check the per-source status in the output
npm run server & npm run dev        # http://localhost:5173
```

- [ ] The top bar shows **Live** (not Snapshot); `/api/health` is 200.
- [ ] Sources page: each source has a status and a timestamp; `Not configured` sources say which env var they need.
- [ ] The builder figures match a calculator for 3 legs.
- [ ] With `OPENROUTER_API_KEY` set: the assistant builds, edits and saves an accumulator from chat; without it, the "not configured" state shows.
- [ ] `grep -rE "sk-or-|OPENROUTER_API_KEY" dist/` finds nothing.
- [ ] Narrow the browser to 320 px: there are no broken layouts on Overview, Predictions, Builder and the assistant.

## 7. Recording results

After each iteration, record in its entry in `ENTERPRISE_PROGRESS.md` (until 2026-12-18 this went
in the BUILD_STATUS.md test log):
`<date> verify ✅/❌ <passed>/<total>, cov <stmts %>, build ok/fail; e2e <n/a|passed/total>; IDs ticked: …`.
When a test fails, record the ID, the symptom and the cause in that entry, then fix it. Do not skip, `.only`, `.skip` or lower thresholds to get green.
