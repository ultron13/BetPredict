# Putting the fitted model on the site (M-01)

Research for the owner's request of 2026-12-11. The fitted Dixon–Coles model (A7) and its
backtest against the closing market (A8) exist, but the site shows no model probabilities.
This document asks how to connect them safely, and recommends one answer to each question.
Checked on 2026-12-11 against the repo at `00010db`, the live site, and local Redis.

## Summary

- **Recommendation:** fit on the owner's machine and store the fitted parameters as a small
  JSON file in the repo (`config/models/football-dc.json`). That file holds derived statistics
  only, never the raw CSVs. It reaches production through the usual pull request, CI and deploy.
  - Production already reads a bundled config file this way: `config/excluded-matches.json`.
  - This needs no production data write, so no backup or approval line.
  - It is versioned and reviewable, and a bad fit rolls back with git.
- **The gate:** per league, the model shows only when the backtest verdict is "model beats the
  market" and the fit is at most 14 days old. Otherwise the league shows what it shows today.
- **Names:** match the site's leagues and teams to football-data.co.uk's with a small,
  tested table. If a match isn't certain, the model gives no forecast rather than guess. A
  report measures the match rate.
- **Expect modest reach.** Only about 7.5 % of the site's football fixtures are in leagues
  football-data.co.uk covers (38 of 505 over 5 days, about 7.5 %; details below). The model can at best
  fill those, and only in leagues where it beats the market.

## What exists today

| Piece | Where | State |
|---|---|---|
| Fit | `scripts/lib/models/dixon-coles.mjs` `fitDC` | done (A7), about 25 ms per fit |
| Walk-forward, ξ tuning, verdict | `scripts/lib/models/dc-walkforward.mjs` | done (A7/A8) |
| Backtest command | `npm run backtest` (`scripts/backtest.mjs`) | done; reads downloaded files only |
| Data | `npm run history:load` → `data/football-data-uk/` (git-ignored) | built; the owner runs it (decision 2026-12-11) |
| Hook in the slate | `modelPredict(fix, sport, dateISO)` in `scripts/lib/providers.mjs`, called twice in `scripts/lib/slate.mjs` | returns `status: 'unavailable'` for every sport |
| Display | `probs` / `probsSource` and `forecasts.model` on each match (`makeForecasts`) | `probsSource` is `market` when there are market odds, else `model`, else `unavailable` |

The live slate on 2026-12-11 has 276 matches: 275 have `probsSource: unavailable` and 1 has
`market` (The Odds API key is not set). Any league the model covers will therefore show the
model's probabilities as its only probabilities.

## 1. Where production reads the fitted model from

Production runs as one Vercel Function (`api/index.mjs`) with a read-only file system. The
nightly fetch builds slates there. It cannot read `data/football-data-uk/`, which exists only
on the owner's machine and is git-ignored on purpose.

| Option | For | Against |
|---|---|---|
| **A. Committed JSON** `config/models/football-dc.json` (parameters, ξ, fit date, verdict, backtest numbers) | Same path as `config/excluded-matches.json`, which `scripts/lib/exclusions.mjs` reads from its own folder and production applies (log of 2026-12-11 05:06 UTC: "excluded by config/excluded-matches.json"). Review and CI validate it before production sees it. Rollback with git. No production data write, so no approval line each time (`docs/vercel/OWNER_ACTIONS.md` OA-4, `PROMPT.md` §4). Size about 2 KB per league. | A refit becomes a pull request and a deploy; `npm run loop:ship` already automates that. The repo is **public** (`gh repo view`: PUBLIC), so the fitted strengths are public. These are derived statistics, which the 2026-12-11 decision allows when credited. |
| B. Redis key, e.g. `model:dc:{div}` through `scripts/lib/store.mjs` (the research's original plan, ALGORITHMS_RESEARCH.md roadmap #6) | Fresh without a deploy. Tiny next to Upstash's 256 MB (`docs/VERCEL_DATABASE.md`). | Every publish is a production data write: a backup plus the owner's approval line each time, under this project's rules. Not reviewed or tested before it is live. It also rides on the daily backup. |
| C. Private Vercel Blob (`betpredict-backups` exists, `docs/VERCEL_DATABASE.md`) | No deploy needed. | The same approval rule as B, one more dependency on the hot path, and Blob operation limits on Hobby. |
| D. Fit on Vercel from CSVs kept in Blob | Fully automatic. | Copies the raw files into the cloud, against the decision to keep them private. Vercel would still not download them (Claude and the app on Vercel must not fetch the site unprompted). Rejected. |

**Recommendation: A.** It is the only option that fits the existing approvals. It also puts a
review and the CI gate in front of anything that changes what users see. B can replace it
later if weekly deploys become a burden; the reader would be the same function behind a
different loader.

## 2. Matching the site's names to football-data.co.uk's

There are two problems: which division a match is in, and which team each name is.

**Divisions.** The site's league labels come from several sources and disagree in format.
Today's slate has "France Ligue 2", "FRANCE - LIGUE 2" and "Ligue 1", and 54 of 128 football
matches have no league at all. Over 5 days of local slates (505 distinct fixtures):

- 302 have no league;
- 38 are in a league football-data.co.uk covers. This was recounted in M-10 with the real
  label table; an early rough count said 58, because it also took in National League North
  and South:

  | Division | Fixtures |
  |---|---|
  | I2 (Serie B) | 10 |
  | EC (National League) | 10 |
  | E1 (Championship) | 5 |
  | SC0 (Scottish Premiership) | 5 |
  | E2 (League One) | 3 |
  | SP2 (Segunda División) | 2 |
  | E0 (Premier League) | 1 |
  | P1 (Primeira Liga) | 1 |
  | T1 (Süper Lig) | 1 |
- 82 are cups, play-offs or European competitions, and 83 are in leagues it doesn't cover.

The site's matches fall mostly in lower English divisions, not the top five leagues.
`history:load`'s default division list (E0, E1, SC0, SP1, D1, I1, F1, N1, P1) should grow to
include EC, E2, E3, I2 and SP2 (done in M-10).

**Recommendation for divisions:**
- A tested table from league label to division, written as patterns.
- A match with no league label is placed only by team: both teams must be found in one, and
  only one, fitted division.
- Cups and European competitions are skipped. Teams from different leagues aren't comparable
  in a per-league fit.

**Teams.** `shared/identity.mjs` already has `teamKey`, `sameTeam` and `TEAM_ALIASES`. They
are conservative by design: "when in doubt two entries stay separate". football-data.co.uk
uses short forms such as "Man United", "Nott'm Forest" and "Ath Madrid".
- **Not verified:** these spellings come from memory of the site's files. Claude cannot check
  them without fetching the site. They are verified on the first real files.
- **Recommendation:**
  - Each team name in the slate is matched against the team names in that division's fit.
  - An alias table extends `TEAM_ALIASES`, and `sameTeam` makes the comparison.
  - A name that matches no fitted team, or more than one, means the model gives no forecast.
  - A wrong match would put one club's strength on another, so failing safe is the rule.
- **Measuring the match rate:** `npm run model:names` lists, for the retained slates, how many
  fixtures in covered leagues resolve, and the names that don't. The aliases are then extended
  until the rate is reported, never guessed.

## 3. The gate

The research says the backtest "decides whether the model may move away from the market"
(ALGORITHMS_RESEARCH.md, roadmap #10; PROMPT.md A8).

**Recommendation:** each division in the JSON carries its verdict kind. The model is used
for a division only when all of these hold:

1. **Verdict:** `verdict` is `model` ("model beats the market": positive log-loss skill and
   Diebold–Mariano p < 0.05 on the held-out season, at least 200 matches).
2. **Freshness:** `fitDate` is at most 14 days before the slate date. The backtest refits
   weekly, so the fit on the site is never much staler than the backtest assumed. A missed
   refit turns the league off rather than serving stale strengths.
3. **Validity:** the file passes schema validation (version, fields, finite numbers). If it
   doesn't, the model is off everywhere and the fetch log says why.

With no file, or a file whose divisions all say "market stays", every slate stays exactly as
it is today. A test pins that.

## 4. What users see

- **Model on:** the match shows the model's 1X2 probabilities. They are the headline when no
  market price exists, which is nearly always today. Where market odds exist they stay the
  headline, and the model sits beside them in `forecasts.model`.
  - **Label:** "BetPredict model (Dixon–Coles), fitted {date} on football-data.co.uk results;
    beat the closing market in a backtest of {n} matches (log-loss skill {x} %)".
  - **Credit:** the Sources page credits football-data.co.uk.
- **Off or abstaining:** exactly as now: "No fitted model yet…" with the existing reasons.
  When the gate is the cause, the reason says which part (no verdict, market stays, stale fit,
  team not matched).
- **Not shown:** no stake suggestions and no "value" flags. Analytics only, as in the
  research's Kelly note.

## 5. Refits, and who runs them

The football-data.co.uk decision means the app's own job downloads the files, on the owner's
machine. Claude never runs it. Weekly, the owner runs:

```bash
npm run history:load    # new results (once a day per file at most)
npm run backtest        # verdict per division, report in data/football-data-uk/
npm run model:fit       # final fit per division on all results to date, with the tuned ξ;
                        # writes config/models/football-dc.json with verdicts
```

Then the JSON goes out through a pull request (`npm run loop:ship` or by hand). CI checks the
schema, and the merge deploys it. The verdict lives in the same file as the parameters, so a
fit and its evidence travel together.

## Implementation items (appended to PROMPT_MODEL.md)

| Item | Scope | Tests |
|---|---|---|
| M-10 | `shared/models/fduk-names.mjs`: league label → division patterns (from the real labels above), football-data.co.uk team aliases, `resolveFixture(match, fits)` → `{ div, home, away }` or a reason; wider `history:load` defaults (EC, E2, E3, I2) | label table on the real labels; aliases; unlabelled matches placed only when one division has both teams; cups skipped; ambiguity → none |
| M-11 | `npm run model:fit` (`scripts/model-fit.mjs`): per division, backtest (A8) then a final fit with the tuned ξ; writes `config/models/football-dc.json`; `shared/models/dc-file.mjs` validates the schema | synthetic league files → file written; schema rejects bad files; nothing fetched |
| M-12 | Gate and dispatch: `modelPredict` for football reads the validated file. Probabilities only when verdict = model, fit ≤ 14 days old and both teams resolve; otherwise unavailable with the specific reason | no file → slate unchanged; "market stays" → unchanged; stale → off; unresolved → off; on → probs from the score matrix with provenance |
| M-13 | UI label and credit (match panel, Sources page); e2e with a fixture model file | component tests; e2e journey |
| M-14 | `npm run model:names` match-rate report and the owner's weekly runbook in README and `docs/OPERATIONS.md` | report on synthetic fits + saved slate fixtures |

## Sources

- Repo, 2026-12-11:
  - `scripts/lib/providers.mjs` (`modelPredict`), `scripts/lib/slate.mjs`,
    `scripts/lib/exclusions.mjs`, `shared/identity.mjs`;
  - `scripts/lib/models/*.mjs`, `scripts/backtest.mjs`, `vercel.json`, `api/index.mjs`.
- Docs:
  - `docs/research/ALGORITHMS_RESEARCH.md` (roadmap #6 and #10, the data section);
  - `docs/VERCEL_DATABASE.md` (Upstash 256 MB, Blob store and its limits);
  - `docs/vercel/OWNER_ACTIONS.md` (OA-4, approvals);
  - `PROMPT.md` (§4 rules; A6–A8);
  - `BUILD_STATUS.md` (football-data.co.uk decision, A6–A8 notes).
- Live data:
  - `https://betpredict-xi.vercel.app/api/slate` on 2026-12-11 (276 matches; `probsSource` counts; football league labels);
  - local Redis, 5 retained slates, 505 distinct football fixtures (league-to-division counts above).
- Production log, 2026-12-11 05:06 UTC: `config/excluded-matches.json` applied by the
  function, so a file in `config/` reaches production.
