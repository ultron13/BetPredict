# Ralph task: research, then put the fitted model on the site safely

Follow the iteration protocol in `PROMPT.md` §0 (branch, orient, baseline, tests first,
implement, `npm run verify`, record in `BUILD_STATUS.md` and `TEST.md`, commit, `npm run
loop:ship`, stop) and its rules in §3 and §4. This file replaces PROMPT.md's backlog for this
loop only. **One item per iteration**, the first unfinished one below.

**Reference material:** read every `.md` file in the repo that bears on the item, not only
`BUILD_STATUS.md`: at least `README.md`, `ROADMAP.md`, `PROMPT.md`, `TEST.md`,
`docs/research/*.md` (above all `ALGORITHMS_RESEARCH.md`), `docs/vercel/*.md`,
`docs/VERCEL_*.md`, `VERCEL.md` and `RALPH_LP.md`. Cite what you relied on.

## The owner's request (2026-12-11)

> Suggest a way to do this: the model doesn't make predictions on the site yet. Hold that
> until a backtest on real files says "model beats the market" for a league. Connecting it
> also needs the site's team names matched to the file's names. And since the live site
> can't read files on your computer, the fitted model would have to be stored where
> production can read it. Before implementing it, do proper research on the best approach.
> Also research the algorithms in O'Reilly Learning (https://learning.oreilly.com/home2/),
> using the browser where the owner is already logged in (Brave, or Chrome) through our
> browser tools.

## Fixed rules for this loop (in addition to PROMPT.md §4)

- **football-data.co.uk:** Claude never fetches it and never runs `npm run history:load`
  (owner decision 2026-12-11). Real backtest verdicts exist only after the owner runs
  `npm run history:load` and `npm run backtest`. Until a league's verdict is "model beats the
  market", the model must not change what that league shows: the gate defaults to off.
- **Production data:** writing fitted models (or anything else) to production Redis or Blob
  needs a fresh backup and the owner's approval line in `docs/vercel/PRODUCTION_APPROVAL.md`.
  The loop never writes that file. Build and test against local Redis.
- **O'Reilly Learning:**
  - Before automating anything, read O'Reilly's terms of service and the site's robots.txt.
    Record what they say about automated access and AI use, with the date checked.
  - If they forbid automated reading, stop that item and mark it `BLOCKED` with the reason
    under "Needs the user". Don't work around it.
  - Use only the owner's existing logged-in browser session. Never copy, export or store its
    cookies or tokens. Never sign up, never log in with credentials.
  - If the browser can't be driven without that (the Playwright MCP server failed to connect
    this session; the `agent-browser` skill or a Chrome/Brave started with remote debugging by
    the owner are the options), record what the owner needs to do and mark it `BLOCKED`.
  - Summarise in your own words with citations (book, author, chapter or section, URL). Short
    quotes only; never copy passages, code listings or figures into the repo.
- Never fabricate results, never loosen tests, lint or CI, never place bets, never sign up for
  services or add paid keys. Commit only named files; never `.env*`, `.vercel/`,
  `public/data/**`, `data/**`, `.claude/`, `RALPH_LP.md` or `VERCEL.md`.

## Before the first item (iteration 1 only)

Commit this file on the loop branch with M-01. Record the baseline in `BUILD_STATUS.md` under
`## Loop 6: model on the site (PROMPT_MODEL.md)`: tests, coverage, `npm run e2e`, and what
the site shows for model predictions today.

## Items (priority order)

- **M-01 ★ Research: how to wire the model.** Write `docs/research/MODEL_WIRING.md`. Compare
  options with evidence (repo code, Vercel docs, the research file) and recommend one for each:
  1. **Storage production can read:** for example fitted parameters in Redis through
     `scripts/lib/store.mjs`, a private Vercel Blob, a small committed JSON of fitted
     parameters (derived statistics only, never raw CSVs), or fitting on Vercel from files
     kept in Blob. Weigh size, freshness, cost on Hobby, the backup, and the
     production-approval rule.
  2. **Team-name matching** between slate names and football-data.co.uk names: reuse
     `shared/identity.mjs` (`sameTeam`), an alias table, how unmatched names fail safely,
     and how to measure the match rate.
  3. **The gate:** per league, from the backtest verdict; what happens when it's stale.
  4. **What users see** when the model is on, off or abstaining, and how it is labelled.
  5. **Refits:** who runs them, how often, and where the verdict is stored.

  Then split the recommendation into implementation items M-10, M-11 and so on, appended
  below. *Done when:* the document exists with sources and the items are listed.
- **M-02 Research: O'Reilly Learning algorithms.** Under the rules above, find the material most
  relevant to this app, for example:
  - football and sports forecasting, Poisson and Dixon–Coles;
  - Bayesian and hierarchical models;
  - rating systems (Elo, Glicko);
  - probability calibration and proper scoring rules;
  - backtesting and leakage;
  - model monitoring.

  Write `docs/research/OREILLY_ALGORITHMS.md`:
  - what each source recommends, in your own words, with citations;
  - how it compares with `ALGORITHMS_RESEARCH.md`;
  - a ranked list of concrete changes for BetPredict, each with how to test it on synthetic
    or existing data.

  Append the worthwhile ones as items M-20, M-21 and so on. *Done when:* the document exists,
  or the item is `BLOCKED` with the terms or browser finding recorded.
- **M-03 Research: openly available books across fields (owner, 2026-12-11).** The owner
  asked for the M-02 research "on a global scale from all books about algorithms,
  predictions, science, maths, economics, programming, software architecture".
  - **Sources:** books that are legally free to read online (author or publisher sites,
    Creative Commons or similar), plus the primary papers they build on. Record each source's
    licence or access terms and the date read.
  - **Not allowed:** pirated copies, books behind a login (O'Reilly included, per M-02), or
    copying passages. Summarise in your own words, with short quotes at most.
  - **Scope:** what each field offers BetPredict:
    - forecasting and evaluation;
    - Bayesian and hierarchical models;
    - information theory and scoring;
    - statistical learning;
    - betting-market economics and efficiency;
    - algorithms and numerical methods;
    - software architecture and reliability for running models;
    - showing uncertainty to users.
  - **Output:** `docs/research/BOOKS_RESEARCH.md`, with sources and a ranked list of concrete
    changes, each with how to test it on synthetic or existing data. Compare it with
    `ALGORITHMS_RESEARCH.md` and `MODEL_WIRING.md`, and append the worthwhile changes as items
    M-30 and on.
  - *Done when:* the document exists with sources and the items are appended.
- **M-10 onwards:** the implementation items M-01 added, then the algorithm items M-02 and M-03 added,
  in the order they were added. Each one needs its own tests first. Each must keep the gate
  off by default and must not change what any league shows without a real "model beats the
  market" verdict.

## Items added by M-01 (docs/research/MODEL_WIRING.md)

- **M-10 Names and divisions.** `shared/models/fduk-names.mjs`: league label → division
  patterns (from the real labels in MODEL_WIRING.md §2), football-data.co.uk team aliases,
  `resolveFixture(match, fits)` → `{ div, home, away }` or a reason. Unlabelled matches are
  placed only when exactly one division has both teams; cups and European competitions are
  skipped; ambiguity resolves to nothing. Widen `history:load`'s default divisions with EC,
  E2, E3 and I2. *Done when:* tests on the real labels and the cases above.
- **M-11 `npm run model:fit`.** `scripts/model-fit.mjs`: per division, the A8 backtest, then a
  final fit on all results to date with the tuned ξ; writes `config/models/football-dc.json`
  (parameters, ξ, fit date, verdict kind and text, backtest numbers, credit).
  `shared/models/dc-file.mjs` validates it. Reads downloaded files only. *Done when:* tests on
  synthetic league files; bad files rejected.
- **M-12 Gate and dispatch.** `modelPredict` for football uses the validated file. It returns
  probabilities only when the verdict kind is `model`, the fit is ≤ 14 days old and both
  teams resolve. Otherwise it stays unavailable with the specific reason. *Done when:* tests
  show no file or "market stays" leaves the slate unchanged; stale or unresolved stays off;
  on gives score-matrix probabilities with provenance.
- **M-13 Labels and credit.** The match panel says where model probabilities come from (fit
  date, backtest skill, football-data.co.uk credit), and the Sources page credits the site.
  *Done when:* component tests and an e2e journey with a fixture model file.
- **M-14 Match-rate report and runbook.** `npm run model:names` (the share of covered fixtures
  that resolve, and the names that don't) and the owner's weekly steps in README and
  `docs/OPERATIONS.md`. *Done when:* tests, and the docs updated.

## Items added by M-03 (docs/research/BOOKS_RESEARCH.md), after M-10..M-14

- **M-30 Live e-value monitor.** Per gated league, a test martingale of Brier or log-score
  e-values (Henzi & Ziegel, arXiv:2103.08402) on settled matches, model vs market. Reaching
  1/α = 20 turns the league's gate off, with the reason shown. *Done when:* synthetic tests
  show the false-alarm rate ≤ α under H0 and a clearly worse model is caught; the gate reads
  the monitor.
- **M-31 Model–market pool.** An equal-weight linear pool as a backtest candidate with its own
  verdict and gate. *Done when:* synthetic tests show the pool is never worse than the worse
  of its parts and beats both in the noisy-market case.
- **M-32 Dynamic strengths challenger.** An online score-driven or Kalman-style update of
  attack and defence between refits, compared with tuned ξ in the backtest and adopted only if
  it wins. *Done when:* synthetic tests with `syntheticLeague`'s `change` option.
- **M-33 Prior instead of abstaining.** Shrink teams with few matches toward a prior instead of
  giving no forecast. *Done when:* backtest coverage rises without significantly worse log
  loss on synthetic leagues.
- **M-34 Pipeline SLOs.** Slate age, settlement lag and model-file age with thresholds, in
  `/api/health` and the admin panel. *Done when:* unit and e2e tests.
- **M-35 Frequency framing.** 1X2 probabilities shown as "x in 10" grids where they exist.
  *Done when:* component and e2e tests.

## Completion

The loop is complete when:
- every item is done or `BLOCKED` with its reason recorded under "Needs the user";
- `npm run verify` and `npm run e2e` are green;
- `BUILD_STATUS.md`'s Loop 6 section has a before/after table.

Then:
1. Make `rm -f .claude/ralph-loop.local.md` the last tool call.
2. End the final message with `<promise>Project IMPROVED</promise>`, with no tool call after it.

Never output the promise unless all of that is true.
