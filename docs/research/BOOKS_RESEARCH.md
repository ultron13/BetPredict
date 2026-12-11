# What openly available books and papers add for BetPredict (M-03)

The owner asked (2026-12-11) for research "on a global scale from all books about algorithms,
predictions, science, maths, economics, programming, software architecture". Not every book
is open. O'Reilly Learning's membership agreement forbids automated and AI use (M-02,
`OREILLY_ALGORITHMS.md`). This report therefore uses only books their authors or publishers
put online for free, and open primary papers. Each source's licence or access terms are
recorded; everything below is in our own words. Read 2026-12-11.

It builds on `ALGORITHMS_RESEARCH.md` (2026-12-04, papers and package docs) and
`MODEL_WIRING.md` (M-01), and does not repeat them.

## Sources read

| Field | Source | Licence / access | Read |
|---|---|---|---|
| Bayesian inference, sports | Allen Downey, *Think Bayes 2*, ch. 8 "Poisson Processes" (the World Cup problem), https://allendowney.github.io/ThinkBayes2/chap08.html | CC BY-NC-SA 4.0 | §8.1–8.7 |
| Forecasting | Hyndman & Athanasopoulos, *Forecasting: Principles and Practice* 3e, ch. 5 (§5.5, 5.8–5.10) and §12.5, https://otexts.com/fpp3/ | "Free to read online", © OTexts; no reuse licence found | the sections listed |
| Sports statistics, econometrics | Koopman & Lit, "A dynamic bivariate Poisson model for analysing and forecasting match results in the English Premier League", Tinbergen Institute DP 12-099/III (2012), https://papers.tinbergen.nl/12099.pdf; later JRSS A 178(1), 2015 | open working paper; no terms stated | pp. 1–6 (model, §2.2–2.3), 16–20 (Table 3, §4 set-up) |
| Forecast combination | Wang, Hyndman, Li & Kang, "Forecast combinations: an over 50-year review", arXiv:2205.04216 | arXiv non-exclusive licence | §1–2.1 in full; later sections only via an automated summary (marked below) |
| Statistics, monitoring | Henzi & Ziegel, "Valid sequential inference on probability forecast performance", arXiv:2103.08402 (v3, 2022) | arXiv non-exclusive licence | §1–3.2 in full; §4–5 only via an automated summary |
| Economics, numerical methods | QuantEcon, *Intermediate Quantitative Economics with Python*, "A First Look at the Kalman Filter", https://python.quantecon.org/kalman.html | CC BY-SA 4.0 | the lecture |
| Software architecture, reliability | Beyer et al. (Google), *Site Reliability Engineering*, ch. 4 "Service Level Objectives" and ch. 6 "Monitoring Distributed Systems", https://sre.google/sre-book/ | CC BY-NC-ND 4.0 | both chapters |
| Communicating uncertainty | Claus Wilke, *Fundamentals of Data Visualization*, ch. 16 "Visualizing uncertainty", https://clauswilke.com/dataviz/visualizing-uncertainty.html | CC BY-NC-ND 4.0 | §16.1–16.2 in full; §16.4 via an automated summary |

**Tried, but not usable:**
- **Gelman et al., *Bayesian Data Analysis*:** the author's site returned HTTP 403.
- **Hastie, Tibshirani and Friedman, *The Elements of Statistical Learning*:** free PDF from the
  authors with Springer's permission. Its table of contents couldn't be extracted.
- **MacKay, *Information Theory, Inference, and Learning Algorithms*:** free online, © CUP, read
  online under normal copyright. Only the contents page was read.
- **Murphy, *Probabilistic Machine Learning*:** CC BY-NC-ND drafts. The tables of contents are
  images.
- **CEPR DP17949 on the favourite–longshot bias:** HTTP 403.

Nothing below relies on these. The favourite–longshot bias has no new evidence here.

## Findings by field

**Dynamic team strength (Koopman & Lit, read directly).**
- **The model:** each team's attack and defence follow their own AR(1) process from week to
  week, with home advantage constant. Results are bivariate Poisson, and fitting uses a
  state-space form with importance sampling.
- **Out-of-sample test:** EPL 2010/11–2011/12, re-estimated weekly on a rolling 7-season
  window, compared with Diebold–Mariano.
  - Time-varying strengths beat time-invariant ones clearly (DM −3.49, Table 3, model (e)).
  - The score-dependence parameter γ made no significant difference out of sample (DM −0.63
    for γ = 0, model (b)), although it was significant in sample.
- **Betting:** §4 bets only when expected value exceeds a threshold, and reports a positive
  return over the bookmaker's odds. We didn't read the return figures and don't rely on them.
  BetPredict never bets.
- **For BetPredict:**
  - Our fit is static strengths with exponential time-decay weights (ξ). That is a cheap
    stand-in for dynamics, so a dynamic-strength challenger is worth a backtest.
  - Adding a bivariate-Poisson γ to the Dixon–Coles ρ is not worth it.

**Tracking a drifting state (QuantEcon, Kalman filter).**
- Each period has two steps. The prediction step passes the estimate forward and adds
  process noise Q. The update step corrects it by the "surprise", weighted by the gain.
  A larger Q makes it react faster to recent results.
- This is the standard way to run AR(1) strengths online. Match results aren't Gaussian, so
  football needs an approximation: a Poisson-likelihood update per match, as in score-driven
  or "online" Dixon–Coles updates. That is our inference, not the lecture's.

**Bayesian shrinkage (Think Bayes, ch. 8).**
- A gamma prior on a team's scoring rate is updated by Poisson goals. The predictive for the
  next match mixes Poisson distributions over the posterior, so uncertainty about the rate
  widens the outcome distribution.
- **For BetPredict:** we abstain for teams with under 6 matches in the window. A prior from
  similar teams (for example, last season's promoted sides) would forecast them with honest
  uncertainty instead, the way `fitDC`'s ridge prior already allows.

**Evaluating forecasts (FPP3 §5.8–5.10).**
- Evaluate on held-out data, not residuals.
- Use rolling-origin ("time-series") cross-validation.
- Score whole distributions with proper scores, and report skill against a benchmark.

Our A8 backtest already does all three. The walk-forward refits and the held-out season match
the book. Nothing to change, and that agreement is evidence the method is sound.

**Combining forecasts (Wang et al.; FPP3 §12.5).**
- The "forecast combination puzzle": a plain equal-weight average is very hard to beat.
  Estimated weights tend to lose because estimating them adds error (§1–2.1, read directly).
- The review also covers trimmed and time-varying weights, and says linear pools can be
  mis-calibrated. That part came from the automated summary, not a full read.
- **For BetPredict:** test a 50/50 pool of the model and the market as a third candidate. It
  may beat the market where the model alone doesn't. It is also the simplest version of
  ALGORITHMS_RESEARCH.md roadmap #7.

**Monitoring a live model (Henzi & Ziegel; SRE ch. 4 and 6).**
- Henzi & Ziegel turn any proper score into an "e-value" per outcome. Multiplied together,
  these form a test martingale, so you can check after every match whether forecast A
  dominates B. Stopping when the product reaches 1/α (20 for α = 0.05) keeps the false-alarm
  rate at α, at any stopping time (§3.2, read directly).
  - Re-running a fixed-sample test as data arrives does not have that property: the paper
    reports rejection rates up to 0.15 at a nominal 0.05.
- The SRE book adds:
  - set a few explicit service level objectives (SLOs);
  - watch latency, traffic, errors and saturation;
  - alert on symptoms ("no predictions published for a match day") rather than causes;
  - make every alert actionable.
- **For BetPredict:**
  - Once a league's gate is on, an e-value monitor on settled matches can turn the league off
    automatically, as soon as the market is shown to beat the model on live data. The weekly
    refit then doesn't have to catch it.
  - A small set of pipeline SLOs makes "the site is healthy" measurable: slate freshness,
    settlement lag and model-file age.

**Showing probabilities to people (Wilke §16.1–16.2).**
- People read counts of discrete things better than areas or bars. Show "6 in 10" as ten
  marks, six of them filled. For distributions, use a handful of quantile dots, not a smooth
  curve. Don't make people judge significance from error bars.
- **For BetPredict:** show the 1X2 probabilities as frequency grids. Accumulators already say
  "1 in N" (ALGORITHMS_RESEARCH.md).

## Ranked changes (appended to PROMPT_MODEL.md as M-30..M-35)

Ranked by value to users and safety, given the M-01 gate. Each item can be tested without
the owner's files.

| Rank | Item | Why | How to test |
|---|---|---|---|
| 1 | **M-30 Live e-value monitor:** per gated league, a test martingale of Brier or log-score e-values, model vs market, on settled matches. Reaching 20 turns the league off and says why | Henzi & Ziegel; SRE "alert on symptoms". Protects users between weekly refits | Synthetic sequences: under H0 (the model is no worse than the market), the false-alarm rate is ≤ α over many runs. A clearly worse model is caught within a reasonable n. The gate reads the monitor |
| 2 | **M-31 Model–market pool as a backtest candidate:** an equal-weight linear pool, with its own verdict | Combination puzzle (Wang et al.). Could show useful probabilities where the model alone fails | `backtestDivision` on synthetic leagues: the pool is never worse than the worse of its two parts. A test with a noisy market and a weaker model shows the pool beating both |
| 3 | **M-32 Dynamic strengths as a challenger:** an online score-driven or Kalman-style update of attack and defence between weekly refits, compared with tuned ξ in the backtest | Koopman & Lit Table 3 (dynamic beats static); QuantEcon Kalman | The `syntheticLeague` `change` option already moves a team's attack. Dynamic beats static ξ = 0 after the change, and never adopt it unless it beats tuned ξ |
| 4 | **M-33 Prior instead of abstaining for sparse teams:** shrink teams with few matches toward a prior (for example the mean of promoted sides), rather than giving no forecast | Think Bayes ch. 8; `fitDC`'s ridge prior | Backtest coverage rises (fewer skipped) without a significantly worse log loss on the synthetic league with promoted teams |
| 5 | **M-34 Pipeline SLOs** in `/api/health` and the admin panel: slate age, settlement lag, model-file age, with thresholds | SRE ch. 4 and 6 | Unit tests on the thresholds; the health payload carries them; an e2e check of the admin panel |
| 6 | **M-35 Frequency framing:** 1X2 probabilities shown as a 10- or 20-mark grid with "x in 10" text, where probabilities exist | Wilke §16.1 | Component tests (counts round to sum to 10; screen-reader text); e2e |

**Not recommended, with the evidence:**
- **A bivariate-Poisson γ on top of Dixon–Coles ρ:** no out-of-sample gain in Koopman & Lit,
  Table 3.
- **Estimated combination weights instead of equal weights:** the combination puzzle (Wang et
  al.).
- **Re-running a fixed-sample significance test daily as a live check:** it inflates false
  alarms (Henzi & Ziegel, §1).
