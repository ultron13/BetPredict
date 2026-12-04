# Statistical goal/score models for football and deriving every market from one score matrix

Notation used throughout: home goals X, away goals Y, home rate lambda (λ), away rate mu (μ), score matrix P(i,j) = Pr(X=i, Y=j), truncated at N (N = 10 recommended; mass beyond 10 for λ,μ < 3 is about 1e-6, see worked example where sum = 0.999999).

## 1. Independent Poisson / Maher (1982) and Dixon & Coles (1997): definition, likelihood, constraints, fitting

### Takeaway
The workhorse is a log-linear double Poisson: log λ = γ + α_home + β_away, log μ = α_away + β_home (attack α, defence β, home effect γ), with one sum-to-zero/sum constraint on attack for identifiability, fitted by (time-weighted) maximum likelihood. Dixon & Coles add a 4-cell low-score correction τ(ρ) and exponential down-weighting exp(-ξ·age) of old matches; the τ correction leaves both marginals and the Over/Under 2.5 probability unchanged.

### Cited Findings
- Dixon–Coles parametrisation (as restated by Michels/Ötting/Karlis-style re-analysis): x_k ~ Pois(λ_k), y_k ~ Pois(μ_k), log λ_k = γ + α_i(k) + β_j(k), log μ_k = α_j(k) + β_i(k), with α attack, β defence (here β enters additively, so a "good" defence has a negative β), γ home effect — [Ruggeri/Palazzo et al., arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Identifiability constraint used in the original paper: Σ_{i=1..m} α_i = m (on the multiplicative scale; equivalent to Σ log-attack = 0 / mean attack = 1 conventions) — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Time-weighted pseudo-likelihood at time t: L_t = Π_{k: t_k < t} { τ_{λk,μk}(x_k,y_k) · e^{-λk} λk^{xk} · e^{-μk} μk^{yk} }^{exp(-ξ (t - t_k))}, ξ ≥ 0; parameters re-estimated by numerical maximisation at each time point; seasons split into half-weekly time points — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- τ function (exact): τ(0,0) = 1 − λμρ; τ(0,1) = 1 + λρ; τ(1,0) = 1 + μρ; τ(1,1) = 1 − ρ; τ = 1 otherwise; subject to max(−1/λ, −1/μ) ≤ ρ ≤ min(1/(λμ), 1). Marginals remain Pois(λ) and Pois(μ); ρ = 0 is independence — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- ξ was chosen by Dixon & Coles to maximise the out-of-sample outcome log score S(ξ) = Σ_k [δ_k^H log p_k^H + δ_k^D log p_k^D + δ_k^A log p_k^A], because the sequence of L_t is not a single likelihood — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Reported optimum ξ ≈ 0.0065 per half-week in Dixon & Coles 1997 — only confirmed via secondary source [artiebits blog](https://artiebits.vercel.app/blog/improving-poisson-model-using-time-weighting); not verified against the JRSS C paper text ([Lancaster eprint record](https://eprints.lancs.ac.uk/id/eprint/19492)).
- goalmodel (R) uses per-day weights w = exp(−ξ·t), "Good values of xi is usually somewhere between 0.001 and 0.003", example uses 0.0019 — [goalmodel GitHub](https://github.com/opisthokonta/goalmodel); [weights_dc docs](https://rdrr.io/github/opisthokonta/goalmodel/man/weights_dc.html)
- League-specific optimal ξ (per their time unit) re-estimated on 2014/15–2018/19 data for the DC model: England 0, France 0, Germany 0.0046, Italy 0.0053, Spain 0.0021 — [arXiv 2103.07272, Table](https://arxiv.org/pdf/2103.07272)
- goalmodel default parametrisation: λ1 = exp(μ + hfa + attack1 − defense2), λ2 = exp(μ + attack2 − defense1); dc = TRUE adds the τ correction and works with Poisson, negative binomial and CMP; also offers Rue–Salvesen adjustment (rs = TRUE) using Δ = (attack1 + defense1 − attack2 − defense2)/2 — [goalmodel GitHub](https://github.com/opisthokonta/goalmodel)
- "Any value of ρ does not modify the probability of the event Under 2.5 (and consequently Over 2.5)" — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Empirical motivation for dependence: across 9,130 matches of top-5 leagues 2014/15–2018/19, Pearson correlation between home and away goals = −0.085 (p < 0.001) — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Dixon & Coles 1997 publication: JRSS C 46(2), 265–280, "Modelling association football scores and inefficiencies in the football betting market" — [Lancaster eprints](https://eprints.lancs.ac.uk/id/eprint/19492)

### Inferences
- Implementation recipe (JS): parameters θ = {α_1..α_m, β_1..β_m, γ, ρ} on log scale with constraint Σα = 0 (drop one α and set it to −Σ others, or add penalty). Weighted log-likelihood ℓ(θ) = Σ_k w_k [log τ(x_k,y_k) + x_k log λ_k − λ_k + y_k log μ_k − μ_k] (the −log x! terms are constant and can be dropped). Maximise with L-BFGS (e.g. a JS port, or hand-written gradient ascent; gradients for the Poisson part are ∂ℓ/∂logλ_k = w_k(x_k − λ_k)). Clamp ρ inside the bound so all τ > 0.
- Per-day ξ = 0.0019 corresponds to half-life ln2/0.0019 ≈ 365 days; 0.0065 per half-week ≈ 0.00186 per day, consistent with goalmodel's example (own arithmetic).
- Maher (1982) is the ρ = 0, ξ = 0 special case (independent Poisson with attack/defence/home). I did not retrieve Maher's paper text; this statement relies on the shared parametrisation above.
- Algebraic check (own derivation, confirmed numerically): the τ adjustments change cell mass by p00·(−λμρ) + p01·(λρ) + p10·(μρ) + p11·(−ρ) = e^{−λ−μ}ρ(−λμ + λμ + λμ − λμ) = 0, so the DC matrix needs no renormalisation and every market that does not separate {0-0,1-0,0-1,1-1} from each other (Over/Under 2.5, totals ≥ 3, team totals) is ρ-invariant. ρ only moves 1X2, BTTS, correct score, AH lines and Over/Under 0.5/1.5.

### Gaps
- Maher (1982) original text (Statistica Neerlandica 36:109–118) not retrieved; his fitted home-advantage and attack/defence results not verified.
- Dixon & Coles' own reported ρ estimate and betting returns not verified from the primary text.

## 2. Alternative models: bivariate Poisson, diagonal inflation, overdispersion, Skellam, Weibull count, dynamic, Bayesian hierarchical

### Takeaway
Bivariate Poisson adds a shared component λ3 = Cov(X,Y) (positive correlation only) and a diagonal-inflation term to fix draw under-prediction; Weibull-count copula models fit goal counts better than Poisson; dynamic state-space models (Koopman & Lit) and Bayesian hierarchical models (Baio & Blangiardo) handle time variation and shrinkage. In head-to-head comparisons the simplest independent/bivariate Poisson models often perform best.

### Cited Findings
- Karlis & Ntzoufras (2003), "Analysis of sports data by using bivariate Poisson models", The Statistician 52:381–393; extended with an inflation factor for diagonal (draw) terms — [search summary of JSS/IDEAS](https://ideas.repec.org/a/jss/jstsof/v014i10.html)
- Bivariate Poisson construction: X = W1 + W3, Y = W2 + W3 with independent Wi ~ Pois(λi); marginals Pois(λ1+λ3), Pois(λ2+λ3), Cov(X,Y) = λ3; λ3 = 0 gives independence; it can only model positive correlation — [Karlis & Ntzoufras 2005 JSS bivpois paper](https://www.jstatsoft.org/index.php/jss/article/view/v014i10/v14i10.pdf)
- Diagonal-inflated model is motivated by draws being observed more often than the (bivariate) Poisson predicts; R package bivpois implements it — [JSS 2005](https://www.jstatsoft.org/index.php/jss/article/view/v014i10/v14i10.pdf); fitted inflation probabilities reported close to zero in a later application — [arXiv 2012.14949](https://arxiv.org/pdf/2012.14949)
- Boshnakov, Kharrat & McHale (2017), "A bivariate Weibull count model for forecasting association football scores", IJF 33(2):458–466: Weibull inter-arrival-time count process for each team's goals joined by a copula; improved fit vs Poisson-based models and positive betting returns; chi-squared goodness-of-fit shows Weibull count better than Poisson, especially for away goals — [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:33:y:2017:i:2:p:458-466); [Salford repository](https://salford-repository.worktribe.com/output/1395286/a-bivariate-weibull-count-model-for-forecasting-association-football-scores); [Countr vignette](https://search.r-project.org/CRAN/packages/Countr/vignettes/exampleFootball.pdf)
- Koopman & Lit (2015), JRSS A 178(1):167–186: bivariate Poisson with time-varying (state-space) attack/defence intensities, estimated by importance sampling; out-of-sample EPL 2010/11–2011/12 betting strategy gave "a significant positive return over the bookmaker's odds" — [EconPapers](https://econpapers.repec.org/RePEc:bla:jorssa:v:178:y:2015:i:1:p:167-186)
- Koopman & Lit (2019, IJF 35(2):797–809), score-driven models: the dynamic model for pairwise counts delivers the most precise forecasts, while the dynamic model for the difference in counts (Skellam-type) is most successful for betting — [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:35:y:2019:i:2:p:797-809)
- Baio & Blangiardo (2010), J. Applied Statistics 37(2):253–264: Bayesian hierarchical Poisson-log-normal model (Serie A 2007/08); the basic model over-shrinks extreme teams toward the mean, fixed by a mixture prior — [UCL preprint](https://discovery-pp.ucl.ac.uk/16040/1/16040.pdf); [EconPapers](https://econpapers.repec.org/RePEc:taf:japsta:v:37:y:2010:i:2:p:253-264)
- Ley, Van de Wiele & Van Eetvelde (2019, Statistical Modelling 19(1):55–73) compared ten weighted-ML strength models (Bradley–Terry, independent Poisson, bivariate Poisson) with time-depreciation weights on 17 EPL seasons; by RPS and log loss the best were independent and bivariate Poisson with the fewest parameters per team — [arXiv 1705.09575](https://arxiv.org/abs/1705.09575v2); [Statistical Modelling abstract](https://statmod.org/smij/Vol19/Iss1/Ley/Abstract.html)
- An alternative dependence structure (Mar-Co, conditional Poisson using the CDF of the opponent's goals) outperformed DC in cumulative RPS on 1X2 in four of five leagues (not France) and also on Over/Under markets — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- goalmodel supports negative binomial and Conway–Maxwell–Poisson (CMP) alternatives to Poisson, each combinable with the DC correction — [goalmodel GitHub](https://github.com/opisthokonta/goalmodel)

### Inferences
- Skellam (goal difference D = X − Y for independent Poisson): Pr(D=k) = e^{−(λ+μ)} (λ/μ)^{k/2} I_|k|(2√(λμ)) (standard result; I_k modified Bessel). For implementation it is simpler and exact (including ρ) to sum the matrix diagonals: Pr(D=k) = Σ_i P(i, i−k).
- Bivariate Poisson pmf for the JS engineer: P(x,y) = e^{−(λ1+λ2+λ3)} (λ1^x/x!)(λ2^y/y!) Σ_{k=0}^{min(x,y)} C(x,k) C(y,k) k! (λ3/(λ1λ2))^k (standard formula, consistent with the construction above). Since observed correlation is slightly negative (−0.085 above), λ3 often estimates near 0, which is why DC (allows ρ<0) or diagonal inflation is more common in practice.
- Recommended pragmatic choice for the app: DC model (Poisson + τ + time decay) as the core; the score matrix interface makes it trivial to swap in bivariate Poisson, NB, or Weibull-count later.

### Gaps
- Rue & Salvesen (2000, JRSS D) Brownian-motion dynamic model: search returned no primary source; only goalmodel's "rs" adjustment description is cited.
- No primary source retrieved quantifying overdispersion/underdispersion of goal counts (variance/mean ratios); only the Weibull-count goodness-of-fit evidence.
- Exact RPS numbers from Ley et al. and the optimal half-period value (often quoted as 390 days) were not verified.

## 3. Do xG-based inputs improve prediction over goals?

### Takeaway
Evidence is suggestive but not conclusive: shot- and xG-type statistics predict future results/goal ratios better than past goals in several studies, but I found no peer-reviewed head-to-head RPS comparison of an xG-fed Dixon–Coles vs goals-fed DC against closing odds.

### Cited Findings
- Mead, O'Hare & McMenemy (2023, PLoS One 18(4):e0282295): their xG model beat goals and shots for predicting the next match result (accuracy 0.5104 vs goals 0.4375, shots 0.474) and future goal ratio (MSE 0.2757 vs goals 0.3311); no RPS or bookmaker benchmark; table rows partially duplicated (possible table error) — [PMC10075453](https://pmc.ncbi.nlm.nih.gov/articles/PMC10075453/)
- Wheatcroft (IJF 2020, Over/Under 2.5): shots and corners provided a better basis for probabilistic forecasting than goals; ~0.8% average profit per bet over twelve years using only shots/corners (GAP ratings) — [LSE eprint 103712](https://eprints.lse.ac.uk/103712/)
- Wheatcroft (J. Sports Analytics 2021): forecasts built from predicted match statistics (shots, corners) via GAP and bivariate-Poisson attacking ratings are informative — [arXiv 2001.09097](https://ar5iv.arxiv.org/html/2001.09097)
- Bundesliga study (Frontiers 2025): pre-match RPS of xG-based model 0.199 vs EPV 0.194 (post-match xG RPS 0.148) — [Frontiers 2025](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2025.1713852/full) (figures from search summary; not independently fetched)

### Inferences
- Practical integration: fit the same DC likelihood with xG (non-integer) as the response via a Poisson quasi-likelihood (the Poisson log-likelihood x·logλ − λ is valid for non-integer x), or blend: response = w·goals + (1−w)·xG. goalmodel's Gaussian option exists for decimal scores but cannot be combined with DC except in two steps ([goalmodel](https://github.com/opisthokonta/goalmodel)). The blend weight should be tuned on out-of-sample RPS.

### Gaps
- No primary-source RPS/log-loss comparison of xG-input vs goals-input Poisson/DC models vs closing odds was found.

## 4. Exact market derivations from P(i,j) and worked example

### Takeaway
Every market is a sum over cells of P (for push/half-win lines, a settlement-weighted sum). For λ=1.6, μ=1.1, ρ=−0.1, N=10: P(H)=0.4777, P(D)=0.2726, P(A)=0.2497, P(Over 2.5)=0.5064, P(BTTS)=0.5443 (computed, script below).

### Cited Findings
- goalmodel exposes exactly these derived quantities from the scoreline matrix: predict_goals (score matrix), predict_result (1X2), predict_ou (over/under), predict_btts; p1x2/pbtts compute from expected goals; expg_from_probabilities inverts 1X2 to expected goals (ρ must be fixed since it is not jointly identifiable) — [goalmodel GitHub](https://github.com/opisthokonta/goalmodel)
- Over/Under 2.5 is invariant to ρ under DC — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272) (confirmed by my computation: 0.5064 for both ρ=0 and ρ=−0.1)
- RPS for r ordered outcomes: RPS = (1/(r−1)) Σ_{i=1}^{r−1} (Σ_{j=1}^{i} (p̂_j − e_j))²; for 1X2 r=3 with order H, D, A — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)

### Inferences (formula derivations — own, standard probability)
Let S = Σ P(i,j) (≈1; renormalise by S if truncation is coarse). Let T(k) = Σ_{i+j=k} P(i,j), D(k) = Σ_{i−j=k} P(i,j).
- 1X2: H = Σ_{i>j} P, D = Σ_{i=j} P, A = Σ_{i<j} P.
- Double chance: 1X = H + D, X2 = D + A, 12 = H + A.
- Draw no bet (home): win H, push D, lose A; conditional prob = H/(H+A); fair decimal odds = (1 − D)/H.
- Over/Under half line L = n + 0.5: Over = Σ_{k>n} T(k).
- Whole line L = n: win Σ_{k>n} T(k), push T(n), lose remainder; fair odds o solve o·win + push = 1 → o = (1 − push)/win.
- Quarter lines (e.g. 2.25 = half stake on 2.0, half on 2.5; 2.75 = half on 2.5, half on 3.0): expected return R(o) = 0.5·R_a(o) + 0.5·R_b(o) where R_line(o) = o·win + 1·push; fair odds solve R(o)=1 → o = (1 − 0.5·push_a − 0.5·push_b)/(0.5·win_a + 0.5·win_b). "Half-win" = one half wins, other pushes; "half-loss" = one half loses, other pushes.
- BTTS yes = Σ_{i≥1, j≥1} P = 1 − Σ_j P(0,j) − Σ_i P(i,0) + P(0,0).
- Correct score = P(i,j); "any other" = 1 − Σ listed.
- Team totals: home over n+0.5 = Σ_{i>n} Σ_j P(i,j) (row sums; DC marginals are exact Poisson so equals Poisson tail).
- Asian handicap home −h (bet wins if X − Y − h > 0): for half lines h = m+0.5: win = Σ_{k>m} D(k). Whole line h = m: win Σ_{k>m} D(k), push D(m). Quarter lines split as above (−0.25 = halves at 0 and −0.5; −0.75 = halves at −0.5 and −1.0). Positive handicaps (+h) for away = mirror: away +h wins if Y − X + h > 0.
- Winning margin, HT/FT etc. need additional models (HT not in a full-time matrix).

Worked example (computed with /tmp/claude-1000/s/456914428622/scratchpad/dc.mjs, Node, N=10):

| Quantity | ρ = 0 (indep. Poisson) | ρ = −0.1 (Dixon–Coles) |
|---|---|---|
| Σ P (truncation) | 0.999999 | 0.999999 |
| P(0-0), P(1-0), P(0-1), P(1-1) | 0.0672, 0.1075, 0.0739, 0.1183 | 0.0790, 0.0957, 0.0621, 0.1301 |
| P(Home) | 0.4896 | 0.4777 |
| P(Draw) | 0.2489 | 0.2726 |
| P(Away) | 0.2615 | 0.2497 |
| P(Over 2.5) / Under 2.5 | 0.5064 / 0.4936 | 0.5064 / 0.4936 |
| P(BTTS yes) | 0.5324 | 0.5443 |
| Double chance 1X / X2 / 12 | 0.7385 / 0.5104 / 0.7511 | 0.7503 / 0.5223 / 0.7274 |
| DNB home H/(H+A) | 0.6518 | 0.6568 |
| O/U 2.0: win / push / lose | 0.5064 / 0.2450 / 0.2487 | 0.5064 / 0.2568 / 0.2368 |
| AH home −1: win / push / lose | 0.2552 / 0.2344 / 0.5104 | 0.2552 / 0.2225 / 0.5223 |
| Fair odds AH 0 / −0.25 / −0.75 (home) | 1.5342 / 1.7884 / 2.3707 | 1.5226 / 1.8079 / 2.4251 |
| Home team over 1.5 | 0.4751 | 0.4751 |
| Top correct scores | 1-1 .1183, 1-0 .1075, 2-1 .0946 | 1-1 .1301, 1-0 .0957, 2-1 .0946 |

- Negative ρ inflates 0-0 and 1-1 (draws +0.0237) and BTTS (+0.0119 via 1-1), and deflates 1-0/0-1.

### Gaps
- No external source with this exact λ/μ/ρ example was found; numbers are own computation (reproducible with the script above).

## 5. Minimum data, promoted teams, cold start, shrinkage

### Takeaway
Published implementations use multi-season, time-decayed histories (half-life ≈ 1 year at ξ≈0.0019/day); promoted teams and sparse leagues are best handled with priors/shrinkage (Bayesian hierarchical) or by fitting across divisions. Concrete published minimum-sample thresholds were not found.

### Cited Findings
- Dixon & Coles re-fit at each half-week using all prior matches with exponential weights; RPS evaluation in the replication began only from the second season, using October–April matches (i.e. at least one full season of burn-in) — [arXiv 2103.07272](https://arxiv.org/pdf/2103.07272)
- Tsokos et al. fitted on the 20,000 most recent matches of the multi-league challenge database — [ar5iv 1807.01623](https://ar5iv.arxiv.org/html/1807.01623)
- Bayesian hierarchical model shrinks team effects toward a common mean, with over-shrinkage of extreme teams needing a mixture prior — [Baio & Blangiardo preprint](https://discovery-pp.ucl.ac.uk/16040/1/16040.pdf)
- expg_from_probabilities in goalmodel recovers expected goals from 1X2 probabilities (e.g. from market odds), useful as an informative prior/cold-start input — [goalmodel GitHub](https://github.com/opisthokonta/goalmodel)

### Inferences
- Cold start recipe: (a) include previous-division matches in the fit so promoted teams are connected to the league (goal model is identified across leagues if teams overlap via cup/promotion); (b) else apply a ridge/Gaussian prior on α, β (penalty Σ(α²+β²)/(2σ²)), i.e. MAP estimate, with promoted-team prior mean set to the historic average of promoted teams (typically below league mean); (c) optionally derive initial λ, μ from market 1X2 odds via expg_from_probabilities.
- With 20 teams × 38 matches, each team has 38 observations for 2 parameters; one season is the practical minimum, two-to-three seasons with decay preferable (inference, consistent with the burn-in used above).

### Gaps
- No primary study giving a quantitative minimum number of matches/seasons per league was found.
- No primary source on the empirical strength of promoted teams (e.g. average attack/defence offsets) was retrieved.

## 6. Reported accuracy: RPS / log-loss vs bookmakers

### Takeaway
Typical 1X2 RPS values for good models are ≈0.20–0.21 on large multi-league data; bookmaker closing odds remain a strong benchmark that statistical models rarely beat consistently, though several papers report positive betting returns. Exact closing-odds RPS figures from the primary literature were not retrieved here.

### Cited Findings
- 2017 Soccer Prediction Challenge (multi-league): test RPS — baseline (home advantage only) 0.2261; constant strengths BT 0.2128; hierarchical Poisson log-linear (INLA) 0.2047 (best); submitted TVC 0.2087 — [Tsokos et al., ar5iv 1807.01623](https://ar5iv.arxiv.org/html/1807.01623)
- Challenge winner: Team OH (Hubáček, Šourek, Železný) with gradient boosted trees on relational features; Constantinou 2nd — [Hubáček et al.](https://ida.fel.cvut.cz/papers/hubacek2019learning.html); [Machine Learning editorial](https://link.springer.com/article/10.1007/s10994-018-5747-8) (winning RPS value of 0.2063 not verified)
- Ley et al. compared their Poisson models against bookmakers over 17 EPL seasons (numbers not retrieved) — [arXiv 1705.09575](https://arxiv.org/abs/1705.09575v2)
- Positive betting returns vs bookmaker odds were reported for Koopman & Lit (2015) dynamic bivariate Poisson ([EconPapers](https://econpapers.repec.org/RePEc:bla:jorssa:v:178:y:2015:i:1:p:167-186)) and Boshnakov et al. (2017) Weibull-count ([EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:33:y:2017:i:2:p:458-466)); Wheatcroft (2020) ~0.8% per bet on O/U 2.5 ([LSE](https://eprints.lse.ac.uk/103712/))
- RPS has known limitations as a scoring rule for football forecasts; log loss (ignorance) is argued to be preferable — [Wheatcroft, arXiv 1908.08980](https://arxiv.org/pdf/1908.08980)

### Inferences
- For the app, report both RPS and log loss on a rolling out-of-sample basis and compare against de-margined closing odds (normalise implied probabilities 1/o by their sum) as the benchmark; a well-built DC model should land near the 0.20–0.21 RPS range on top leagues and slightly worse than closing odds.

### Gaps
- Specific published RPS/log-loss of bookmaker closing odds (e.g. Pinnacle) vs DC on the same matches were not retrieved within the search budget.
- Profit claims are from single papers/periods and should not be read as persistent edges (analytics only).
