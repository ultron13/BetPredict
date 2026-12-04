# Aggregating Tipster/Model/Market Predictions and Rigorously Evaluating Probabilistic Sports Forecasts

Scope note: written for a JS engineer replacing "4 of 5 sources pick Home" and "accuracy = won/(won+lost)" with probability-based aggregation and proper evaluation. Worked numbers below were computed by the researcher (pure Python, reproducible from the formulas shown). Citation convention: links to pages actually read/searched during research are primary; a small number of canonical references are given as DOI links from bibliographic knowledge and are marked "(DOI, not fetched)" so the writer can verify them.

---

## A1. Turning categorical tipster picks into probabilities (confusion rates, naive Bayes, Dawid-Skene)

### Takeaway
A categorical pick is a noisy signal whose informativeness is described by a per-source confusion matrix P(pick = j | true outcome = k); combining picks with a prior (ideally the de-vigged market probability) via Bayes' rule yields a probability, and Dawid-Skene EM can estimate the confusion matrices even before outcomes are known. But naive Bayes assumes sources are conditionally independent given the outcome, which tipsters who copy the favourite violate, so the safest practical form is a regression of outcome on market log-odds plus pick indicators (stacking), which measures only the information *beyond* the market.

### Cited Findings
- Dawid & Skene (1979), "Maximum Likelihood Estimation of Observer Error-Rates Using the EM Algorithm", JRSS Series C 28:20-28, presents a model allowing individual error-rates to be estimated for polytomous responses even when the true response is unavailable; EM is "a slow but sure way" of obtaining the MLE — [IDEAS/RePEc](https://ideas.repec.org/a/bla/jorssc/v28y1979i1p20-28.html); [EconPapers](https://econpapers.repec.org/RePEc:bla:jorssc:v:28:y:1979:i:1:p:20-28)
- Stan's user guide implements the Dawid-Skene "data coding" model; with unit-vector priors and optimisation it reproduces the Dawid-Skene EM answer (useful reference implementation of the likelihood) — [Stan User's Guide: data coding models](https://mc-stan.org/docs/2_32/stan-users-guide/data-coding-models.html)
- Raykar et al. (JMLR 2010, "Learning from crowds") note the E-step equation used in learning-from-crowds is exactly Dawid & Skene's Eq. (2.7) — [JMLR PDF](https://jmlr2020.csail.mit.edu/papers/volume11/raykar10a/raykar10a.pdf)
- EM convergence depends on initialisation; multiple starts are advised — [typeset.io summary of Dawid & Skene](https://typeset.io/papers/maximum-likelihood-estimation-of-observer-error-rates-using-3l7nmfvsxg)
- Open-source reference implementation of the Dawid-Skene estimator — [GitHub dallascard/dawid_skene](https://www.github.com/dallascard/dawid_skene)
- Forrest & Simmons (2000, IJF 16(3):317-331) studied newspaper tipsters on English football; later literature summarises their finding that tipsters' forecasts performed poorly against betting markets but *did improve market forecasts when used in conjunction* (i.e., in a regression including market odds) — [IDEAS](https://ideas.repec.org/a/eee/intfor/v16y2000i3p317-331.html); summary via [Brown & Reade accepted manuscript (UEA)](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf)

### Formulas (implementation-ready)
Outcomes k ∈ {H, D, A}. Source s emits pick c_s ∈ {H, D, A}.

1. **Confusion matrix with Dirichlet smoothing** (from settled history):
   `π_s[k][j] = (n_s[k][j] + α) / (Σ_j' n_s[k][j'] + 3α)`, where n_s[k][j] = #matches with true outcome k where s picked j; α≈1 (Laplace) or larger for thin histories.
   Simpler one-parameter version ("symmetric accuracy" a_s): `π_s[k][k] = a_s`, `π_s[k][j≠k] = (1−a_s)/2`.

2. **Naive-Bayes posterior** given prior q (e.g., de-vigged market probabilities):
   `P(Y=k | picks) ∝ q_k · Π_s π_s[k][c_s]`; compute in log space: `logp_k = log q_k + Σ_s log π_s[k][c_s]`, then softmax.
   Worked example (researcher computed): market q = (0.45, 0.28, 0.27), one tipster with a = 0.50 picks H → unnormalised (0.45·0.5, 0.28·0.25, 0.27·0.25) = (0.225, 0.070, 0.0675) → posterior (0.620, 0.193, 0.186). Note how large the shift is from a single 50%-accurate tipster: this is precisely the double-counting risk described next.

3. **Dawid-Skene EM** (unknown truth, e.g. for pending matches or to pool unlabelled data):
   - E-step: `T_i[k] ∝ ρ_k · Π_s π_s[k][c_{is}]` (ρ = class prior; can be per-match market q_i).
   - M-step: `π_s[k][j] = Σ_i T_i[k]·1[c_{is}=j] / Σ_i T_i[k]`; `ρ_k = mean_i T_i[k]`.
   - For settled matches T_i is just the one-hot outcome, so EM collapses to counting (step 1). DS matters only when many matches are unsettled.

4. **Why to condition on the market**: a tipster's raw accuracy confounds skill with "picking the favourite". A tipster who always picks the market favourite has accuracy ≈ market-favourite hit rate (~50% in football 1X2), yet adds zero information beyond the market. Naive Bayes with prior = market would then double-count. Remedy: estimate the confusion conditional on market (e.g., separate π for "pick = market favourite" vs "pick ≠ favourite"), or use stacking:
   `log(P(Y=k)/P(Y=ref)) = β_k0 + β_k1 · log(q_k/q_ref) + Σ_s γ_{s,k} · 1[c_s = k]` (multinomial logit), fitted by penalised (ridge/L2) maximum likelihood on settled data; γ_s ≈ 0 means source s adds nothing beyond the market. This is the Forrest & Simmons style "tipsters in conjunction with odds" test.

### Inferences
- For this app, Dawid-Skene EM is optional; with settled outcomes, smoothed confusion counts suffice. The key design decision is the prior (market) and the dependence correction (A4).
- With ~5 sources and < a few hundred settled picks each, a full 3×3 confusion matrix (6 free params/source) is badly overfit; use the 1-parameter symmetric accuracy with Beta shrinkage (A2), or a 2-parameter "agree-with-favourite / disagree" model.

### Gaps
- No published football-specific benchmark found comparing Dawid-Skene vs naive Bayes vs stacked logit for tipster aggregation; recommend the app backtest all three.

---

## A2. Track-record weighting with shrinkage (Beta-Binomial empirical Bayes)

### Takeaway
Raw hit rates from small samples are dominated by noise (a 7/10 tipster's 95% interval spans roughly 0.40-0.89); shrink every hit rate toward a pooled baseline with a Beta prior whose strength κ is estimated from the between-source spread (method of moments or marginal likelihood), and weight by the shrunken estimate, never the raw one.

### Cited Findings
- Small-n binomial estimates have poor interval coverage; Brown, Cai & DasGupta recommend Wilson or Jeffreys intervals for n ≤ 40 — illustrating how uncertain small-sample hit rates are — [Project Euclid, Statistical Science 16(2):101-133](https://projecteuclid.org/euclid.ss/1009213286)
- Brown & Reade (EJOR 2019), studying the OddsPortal community of amateur tipsters, found the crowd contains information not in market prices but that the wisdom "appears to stem from the whole crowd, rather than experienced or skilled tipsters"; filtering by experience or past accuracy did not improve betting returns — [UEA eprint](https://ueaeprints.uea.ac.uk/67529); [accepted manuscript](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf); [EconPapers](https://econpapers.repec.org/RePEc:eee:ejores:v:272:y:2019:i:3:p:1073-1081)

### Formulas
- Prior: hit-rate θ_s ~ Beta(μκ, (1−μ)κ), μ = pooled baseline (e.g., 0.50 for binary, or the market-favourite hit rate for 1X2), κ = prior "pseudo-matches".
- Posterior mean: `θ̂_s = (x_s + μκ) / (n_s + κ)`; posterior is Beta(x_s+μκ, n_s−x_s+(1−μ)κ), so credible intervals come free.
- Empirical-Bayes κ by method of moments across S sources: compute p_s = x_s/n_s, observed variance V = var(p_s), expected sampling variance E = mean(μ(1−μ)/n_s); between-source variance τ² = max(V − E, ε); then `κ = μ(1−μ)/τ² − 1`. Alternative: maximise the Beta-Binomial marginal likelihood `Σ_s [log B(x_s+μκ, n_s−x_s+(1−μ)κ) − log B(μκ,(1−μ)κ)]` over (μ, κ) by grid search.
- Worked examples (μ = 0.5; researcher computed):

| record | raw | κ=50 | κ=200 |
|---|---|---|---|
| 7/10 | 0.700 | 0.533 | 0.510 |
| 60/100 | 0.600 | 0.567 | 0.533 |
| 550/1000 | 0.550 | 0.548 | 0.542 |

- Prior strength guidance: if true skill spread among tipsters is small (e.g., SD of true hit rate ≈ 0.03 around 0.5), then τ² ≈ 0.0009 and κ ≈ 0.25/0.0009 − 1 ≈ 277 — i.e. a tipster needs several hundred picks before the data outweigh the prior. This is consistent with Brown & Reade's finding that past accuracy does not identify better tipsters.
- Weight for log-odds pooling: convert θ̂_s into a log-likelihood ratio `w_s = log(θ̂_s / ((1−θ̂_s)/(K−1)))` (K = 3 outcomes); w_s → 0 when θ̂_s → 1/K.

### Inferences
- Display "60% (95% CrI 47–72%, n=50)" rather than "60%". Rank by posterior mean or, better, by lower credible bound.
- Shrink toward the *market-favourite hit rate*, not 50%, for 1X2 picks; otherwise favourite-pickers look skilled.

### Gaps
- No published estimate of the between-tipster skill variance τ² for football found in this session; the app should estimate it from its own data.

---

## A3. Forecast combination: linear vs logarithmic pooling, extremising, BMA, stacking, and combining tipsters with market odds

### Takeaway
A weighted linear average of calibrated forecasts is provably under-confident (uncalibrated and not sharp), so either pool in log-odds space or recalibrate the pool (beta-transformed linear pool / extremising with a fitted exponent). Empirically, betting odds and prediction markets strongly outperform tipsters; tipsters' marginal value over the market is small and must be estimated, not assumed — so the market should be the base, with tipsters as small adjustments.

### Cited Findings
- **Linear pool is miscalibrated**: "any non-trivial weighted average of two or more distinct, calibrated probability forecasts is necessarily uncalibrated and lacks sharpness"; Ranjan & Gneiting propose the beta-transformed linear pool (BLP), fitted by ML, with the plain linear pool as the special case α=β=1 — [Ranjan & Gneiting 2010, JRSS-B 72(1):71-91 (EconPapers)](https://econpapers.repec.org/RePEc:bla:jorssb:v:72:y:2010:i:1:p:71-91); [Gneiting & Ranjan 2013, EJS](https://projecteuclid.org/journals/electronic-journal-of-statistics/volume-7/issue-none/Combining-predictive-distributions/10.1214/13-EJS823.pdf)
- **Extremising — two reasons** (Baron, Mellers, Tetlock, Stone & Ungar 2014, Decision Analysis 11(2):133-145): (1) compression of the probability scale at the ends, so random error pushes the *mean* toward 0.5 (does not affect the median or, arguably, the mean of log-odds); (2) each forecaster discounts for their own partial information, so even median/log-odds aggregates are under-confident when forecasters hold different evidence. Transformation `t(p) = p^a / (p^a + (1−p)^a)`; Table 1 (Good Judgment year-1, binary questions): optimal a = 2.43 (mean, experts; Brier 0.148 vs 0.187 untransformed), 1.78 (median, experts; 0.160 vs 0.176), 3.08 (mean, non-experts; 0.139 vs 0.196), 2.34 (median, non-experts; 0.153 vs 0.184); leave-one-question-out SDs 0.03–0.09 — [Wharton PDF](https://faculty.wharton.upenn.edu/wp-content/uploads/2015/07/2015---two-reasons-to-make-aggregated-probability-forecasts_1.pdf); [INFORMS](https://pubsonline.informs.org/doi/fpi/10.1287/deca.2014.0293)
- Baron et al. note the companion Satopää et al. (2014) paper averages log-odds and then extremises — [Wharton PDF](https://faculty.wharton.upenn.edu/wp-content/uploads/2015/07/2015---two-reasons-to-make-aggregated-probability-forecasts_1.pdf)
- Satopää et al. use a logistic model to derive an aggregator that extremises the average log-odds; Satopää, Pemantle & Ungar (JASA 2016) show the optimal amount of extremising depends on how much forecasters' information overlaps (more overlap → less extremising) — [arXiv 1406.2148](https://arxiv.org/abs/1406.2148v3); [ar5iv HTML](https://ar5iv.labs.arxiv.org/html/1406.2148); Satopää & Ungar argue non-trivial weighted averages are always sub-optimal — [arXiv 1506.06405](https://arxiv.org/abs/1506.06405v2)
- **Markets vs tipsters**: Spann & Skiera (2009, J. Forecasting 28(1):55-72) find prediction markets and betting odds about equally accurate and both "strongly outperform tipsters" (German Bundesliga) — [IDEAS](https://ideas.repec.org/a/jof/jforec/v28y2009i1p55-72.html); secondary summaries report correct-pick rates on 678 common games of 54.28% (prediction market), 53.69% (betting odds), 42.63% (tipsters) — [Graham Kendall summary](https://graham-kendall.com/blog/?p=490); the 53.69% figure is also cited by [Brown & Reade](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf). (Exact figures are from secondary sources; verify against DOI 10.1002/for.1091.)
- **Tipsters add a little to odds**: Forrest & Simmons (2000) — tipsters poor alone, improve market forecasts in conjunction (see A1) — [IDEAS](https://ideas.repec.org/a/eee/intfor/v16y2000i3p317-331.html)
- **Crowd of amateurs**: Brown & Reade (2019) — amateur crowd has information not in prices; it comes from the whole crowd, not from selecting skilled tipsters — [UEA](https://ueaeprints.uea.ac.uk/67529)
- **Crowd valuations**: Peeters (2018, IJF 34(1):17-29) uses Transfermarkt crowd player valuations to forecast international matches; a later paper reports the valuation-based model outperformed Elo and FIFA-ranking models — [IDEAS](https://ideas.repec.org/a/eee/intfor/v34y2018i1p17-29.html); [arXiv 2411.09085 (secondary)](https://www.arxiv.org/pdf/2411.09085); replication data at [EUR repository](https://datarepository.eur.nl/articles/dataset/Replication_data_Peeters_2018_Int_J_Forecasting/8072294)
- **Market baseline extraction**: Štrumbelj (2014, IJF 30(4):934-943) shows Shin-model implied probabilities predict outcomes better than basic normalisation (inverse odds divided by their sum) — [Springer citing paper](https://link.springer.com/article/10.1007/s10479-022-04722-3); [shin PyPI implementation](https://pypi.org/project/shin/0.1.0/)
- Survey of combination methods (linear/log pools, stacking, 50-year review) — [Wang et al., "Forecast combinations: an over 50-year review", arXiv 2205.04216](https://arxiv.org/pdf/2205.04216)

### Formulas
For K outcomes, sources i=1..m with probability vectors p_i, weights w_i ≥ 0, Σw_i = 1:
- **Linear opinion pool**: `p_k = Σ_i w_i p_{ik}`.
- **Logarithmic (geometric) pool**: `p_k ∝ Π_i p_{ik}^{w_i}` = softmax(Σ_i w_i log p_{ik}). Generalised/extremised log pool: drop Σw=1, i.e. `p_k ∝ exp(a · Σ_i w_i log p_{ik})` with a > 1 extremising.
  Worked example (researcher computed): three forecasts (0.50,0.30,0.20), (0.60,0.25,0.15), (0.45,0.30,0.25), equal weights → linear (0.517, 0.283, 0.200); log pool (0.518, 0.285, 0.198). Differences are small when sources broadly agree; they grow when one source is near 0.
- **Binary extremising (Baron et al.)**: `t(p) = p^a/(p^a+(1−p)^a)` ≡ logit t = a·logit p. Multiclass analogue: `p_k ∝ p̄_k^a`. Fit a by minimising Brier/log loss on held-out settled matches; expect a ≈ 1.5–2.5 only if sources hold *different* information — for tipsters who mostly echo the market, a should be ≈ 1 (Satopää-Pemantle-Ungar).
- **Beta-transformed linear pool (binary)**: `p = B_{α,β}(Σ w_i p_i)`, B = Beta CDF; fit (w, α, β) by ML.
- **Bayesian model averaging**: weights ∝ prior × marginal likelihood `w_i ∝ π_i · Π_t p_{i,t}(y_t)`; in practice this concentrates on one source quickly (it assumes one model is true) — a known weakness versus stacking; [Hoeting et al. 1999 BMA tutorial (DOI, not fetched)](https://doi.org/10.1214/ss/1009212519).
- **Stacking**: choose w on the simplex to maximise held-out log score `Σ_t log Σ_i w_i p_{i,t}(y_t)` (Yao, Vehtari, Simpson & Gelman 2018, Bayesian Analysis; [DOI, not fetched](https://doi.org/10.1214/17-BA1091)). Solve with exponentiated-gradient or EM for mixture weights (EM update: `w_i ← mean_t [w_i p_{i,t}(y_t) / Σ_j w_j p_{j,t}(y_t)]`).
- **Market de-vig**: decimal odds o_k, r_k = 1/o_k, booksum B = Σ r_k. Normalisation `q_k = r_k / B`. Shin: find z ∈ [0,1) such that `q_k = (sqrt(z² + 4(1−z) r_k²/B) − z) / (2(1−z))` sums to 1 (solve z by bisection). (Shin formula as implemented in common packages; verify against Štrumbelj 2014.)

### Inferences
- Recommended pipeline: base = Shin-devigged market q (or model if no odds); add the model and tipsters via a ridge-penalised multinomial logit on log-odds (A1 eq. 4), refit walk-forward; report the fitted tipster coefficients — if ≈ 0, say so in the UI.
- Do not extremise market-anchored combos by default: market prices already aggregate information, so the Baron/Satopää rationale (independent private information) is weak; fit a and accept a ≈ 1 if that is what the data say.

### Gaps
- Could not access full text of Spann & Skiera 2009 or Forrest & Simmons 2000 to confirm exact effect sizes of combining tipsters with odds.
- No evidence found from 2020-2026 specifically quantifying incremental value of free web tipsters over sharp closing odds; treat as unknown and test.

---

## A4. Correlated / herding sources: detection and discounting

### Takeaway
Dependent sources carry the information of fewer independent ones; positive dependence sharply lowers the value of adding sources, so "4 of 5 agree" may be worth ~1.5 independent opinions if the 5 copy the market favourite. Measure dependence from pick-agreement and residual correlation, compute an effective number of sources, and discount.

### Cited Findings
- Clemen & Winkler (1985, Operations Research 33(2):427-442): a set of dependent sources is equivalent to a smaller number of independent sources; upper bounds on precision from dependent sources "tend to be remarkably low"; positive dependence "can have a serious detrimental effect on the precision and value of the information" — [IDEAS](https://ideas.repec.org/a/inm/oropre/v33y1985i2p427-442.html); [INFORMS](https://pubsonline.informs.org/doi/fpi/10.1287/opre.33.2.427)
- Satopää, Pemantle & Ungar: optimal extremisation depends on information overlap among forecasters — [arXiv 1406.2148](https://arxiv.org/abs/1406.2148v3)

### Formulas (standard results; the n_eff formula is the classical equicorrelated-mean result, consistent with Clemen & Winkler's equivalent-number concept)
- For m unbiased signals with equal variance and common pairwise correlation ρ, the mean's variance equals that of `n_eff = m / (1 + (m−1)ρ)` independent signals. Example: m=5, ρ=0.6 → n_eff = 5/3.4 ≈ 1.47. Upper bound as m→∞ is 1/ρ.
- General version: with correlation matrix R of source residuals, `n_eff = (1ᵀ R⁻¹ 1)` (precision of the GLS mean relative to one source); optimal combination weights ∝ R⁻¹1 (Bates-Granger/Clemen). With small samples shrink R toward identity (e.g., R_shrunk = λR + (1−λ)I).
- Detecting herding with categorical picks:
  - Market-copy rate: `fav_s = share of s's picks equal to the market favourite`. Compare with market-favourite base rate; fav_s ≈ 1 ⇒ source is the market.
  - Pairwise agreement corrected for chance: Cohen's κ_{st} = (p_o − p_e)/(1 − p_e) where p_e uses each source's marginal pick distribution. Better: compute κ *conditional on market favourite* (agreement on non-favourite picks is the informative signal).
  - Residual correlation: encode pick indicators minus market probability, `e_{s,t,k} = 1[c_{s,t}=k] − q_{t,k}`, correlate across matches.
  - Stacking automatically discounts redundancy: duplicate sources split one coefficient.

### Inferences
- UI: show "Sources: 4 of 5 pick Home (≈1.6 independent; 3 of them always back the favourite)" next to the calibrated probability.
- Treat the model and the market as separate high-weight sources, and tipsters as a cluster.

### Gaps
- Exact Clemen-Winkler formulas not read (full text not fetched); the n_eff expressions above are standard textbook results rather than quoted from that paper.

---

## A5. Presenting "source agreement" honestly vs probability

### Takeaway
Agreement counts are not probabilities: 4/5 = 80% "consensus" can coexist with a 45% calibrated home probability. Show the calibrated probability as the headline, with the market-implied probability alongside, and present agreement as a secondary, dependence-adjusted descriptor.

### Cited Findings
- Spann & Skiera's numbers (tipsters ~43% correct vs ~54% for odds on the same games) show raw tipster majority is a weaker signal than market probability — [Graham Kendall summary](https://graham-kendall.com/blog/?p=490); [IDEAS](https://ideas.repec.org/a/jof/jforec/v28y2009i1p55-72.html)
- Linear-average aggregates are under-confident, and consensus *direction* is not a calibrated probability without transformation — [Baron et al. 2014](https://faculty.wharton.upenn.edu/wp-content/uploads/2015/07/2015---two-reasons-to-make-aggregated-probability-forecasts_1.pdf); [Ranjan & Gneiting 2010](https://econpapers.repec.org/RePEc:bla:jorssb:v:72:y:2010:i:1:p:71-91)

### Inferences (design recommendations)
- Headline: "Home 52% (market 49%, model 55%)". Secondary: "Agreement 4/5 (effective ≈1.6)". Tooltip: calibration status (reliability of this probability bucket over last N settled).
- Never label agreement share as "confidence %" or "probability".
- Display uncertainty on every rate (A2/B3 intervals) and suppress rankings when n < ~100.

### Gaps
- No empirical UX study on how bettors interpret "x of y sources" displays was found.

---

## B1. Proper scoring rules: Brier, log loss, RPS — formulas, worked 1X2 example, and the RPS vs ignorance debate

### Takeaway
Use the log score (ignorance) as the primary metric, report Brier and RPS for comparability with the football literature; all three are proper. For forecast (0.5, 0.3, 0.2) and outcome draw: RPS = 0.145, multi-category Brier = 0.78, log loss = 1.204 nats (ignorance 1.737 bits).

### Cited Findings
- Constantinou & Fenton (2012, JQAS 8(1)) argue earlier football studies used inadequate scoring rules because they ignore the ordinal scale (H > D > A) and propose the Rank Probability Score; the paper is largely responsible for RPS's popularity in football — [EconPapers](https://econpapers.repec.org/RePEc:bpj:jqsprt:v:8:y:2012:i:1:n:12); [QMUL repository](https://qmro.qmul.ac.uk/xmlui/handle/123456789/10783)
- Wheatcroft (arXiv 2019; JQAS 2021, 17(4):273-287, DOI 10.1515/jqas-2019-0089) compares RPS (non-local, distance-sensitive), Brier (non-local, distance-insensitive) and ignorance (local, distance-insensitive) in two simulation experiments; ignorance outperforms both, casting doubt on the value of non-locality and distance sensitivity in football; ignorance is the only local proper score and links to KL divergence — [arXiv 1908.08980](https://arxiv.org/abs/1908.08980); [ar5iv](https://ar5iv.labs.arxiv.org/html/1908.08980); [LSE Research Online (open access)](https://researchonline.lse.ac.uk/id/eprint/111494); [IDEAS](https://ideas.repec.org/a/bpj/jqsprt/v17y2021i4p273-287n1.html)
- Gneiting & Raftery (2007, JASA 102:359-378) is the standard reference on strictly proper scoring rules (log, Brier/quadratic, CRPS/RPS) — [DOI, not fetched](https://doi.org/10.1198/016214506000001437)
- Epstein (1969, J. Applied Meteorology) introduced the RPS — [DOI, not fetched](https://doi.org/10.1175/1520-0450(1969)008%3C0985:ASSFPF%3E2.0.CO;2)

### Formulas (orientation: lower is better)
Forecast p = (p_1..p_K), outcome one-hot o.
- **Brier (multi-category, Brier 1950 original)**: `BS = Σ_k (p_k − o_k)²` ∈ [0, 2]. Some papers divide by K; state which.
- **Log loss / ignorance**: `LS = −ln p_y` (nats); `IGN = −log2 p_y` (bits). Clamp p_y ≥ ε (e.g., 1e-6) in code, but report how many clamps occurred — a 0 probability on a realised outcome is a genuine infinite penalty.
- **RPS** (K ordered categories): cumulative `F_i = Σ_{k≤i} p_k`, `O_i = Σ_{k≤i} o_k`; `RPS = (1/(K−1)) Σ_{i=1}^{K−1} (F_i − O_i)²` ∈ [0, 1].

Worked example, p = (H 0.5, D 0.3, A 0.2), outcome D, o = (0,1,0):
- F = (0.5, 0.8, 1.0); O = (0, 1, 1). RPS = ½[(0.5−0)² + (0.8−1)²] = ½(0.25 + 0.04) = **0.145**.
- Brier = 0.5² + 0.7² + 0.2² = 0.25 + 0.49 + 0.04 = **0.78** (÷3 = 0.26 if normalised).
- Log loss = −ln 0.3 = **1.204** nats; ignorance = **1.737** bits.
- Uniform benchmark (1/3 each), outcome D: RPS = ½[(1/3)² + (1/3)²] = 0.111; i.e., this forecast scores *worse* than uniform on RPS for this draw — a single-match score is noise; only averages over many matches mean anything.

JS sketch:
```js
const rps = (p, y) => { let F=0,O=0,s=0; for (let i=0;i<p.length-1;i++){F+=p[i];O+=(i===y?1:0);s+=(F-O)**2;} return s/(p.length-1); };
const brier = (p, y) => p.reduce((s,pk,k)=>s+(pk-(k===y?1:0))**2,0);
const logLoss = (p, y, eps=1e-6) => -Math.log(Math.max(p[y], eps));
```

### Inferences
- Report mean score with a standard error (score differences are per-match iid-ish), and a skill score vs market (B4).
- Order H, D, A for RPS (draw in the middle) — order matters.

### Gaps
- Did not retrieve exact numerical results of Wheatcroft's simulations (only abstract-level conclusions).

---

## B2. Calibration: reliability diagrams, ECE, Murphy decomposition, recalibration

### Takeaway
Check calibration per outcome class with reliability diagrams and ECE (binned), decompose Brier into reliability − resolution + uncertainty, and recalibrate only with enough held-out data: Platt/beta calibration (2–3 parameters) for hundreds of matches; isotonic only with roughly ≥1000 calibration points.

### Cited Findings
- Isotonic regression "is more prone to overfitting, and thus performs worse than Platt Scaling, when data is scarce"; calibration maps must be fit on an independent validation set — [Niculescu-Mizil & Caruana 2005, ICML (mirror)](https://www.bdi.enhance.weon.website/www.cs.cornell.edu/_alexn/papers/calibration.icml05.crc.rev3.pdf)
- scikit-learn guidance: sigmoid (Platt) preferable when the calibration curve is sigmoid and calibration data are limited; isotonic for non-sigmoid curves when data are plentiful — [scikit-learn calibration docs](https://scikit-learn.org/0.23/modules/calibration.html). (Recent scikit-learn docs also warn isotonic is not advised with far fewer than ~1000 calibration samples — recalled, not re-verified this session.)
- Beta calibration (Kull, Silva Filho & Flach, AISTATS 2017): logistic calibration's family excludes the identity map so can *un*-calibrate a calibrated model; beta calibration is as easy to fit as logistic and outperforms it for several classifiers — [PMLR v54](https://proceedings.mlr.press/v54/kull17a.html); [EJS extended version](https://projecteuclid.org/euclid.ejs/1513306867); [betacal package](https://reframe.github.io/betacal)
- Murphy (1973) vector partition of the probability score — [DOI, not fetched](https://doi.org/10.1175/1520-0450(1973)012%3C0595:ANVPOT%3E2.0.CO;2)

### Formulas
- **Reliability diagram (per class k)**: bin forecasts p_{t,k} into B bins (10 equal-width, or equal-count when n small); plot mean forecast f̄_b vs observed frequency ō_b with Wilson intervals on ō_b.
- **ECE**: `ECE = Σ_b (n_b/N) · |ō_b − f̄_b|`. Biased upward for small n_b; report with bin count and use equal-mass bins. Classwise ECE = average over k.
- **Murphy decomposition (binary, per class; bins b)**: `BS = (1/N)Σ_b n_b(f̄_b − ō_b)² − (1/N)Σ_b n_b(ō_b − ō)² + ō(1−ō)` = REL − RES + UNC (exact when forecasts take only bin values; otherwise small within-bin terms). Lower REL = better calibration; higher RES = better discrimination.
- **Platt scaling (binary)**: `p' = σ(A·logit(p) + B)`, fit A, B by log loss. Multiclass analogue ("temperature/vector scaling"): `p'_k ∝ exp(a·log p_k + b_k)`.
- **Beta calibration**: `p' = σ(a·ln p − b·ln(1−p) + c)`; identity at a=b=1, c=0.
- **Isotonic**: pool-adjacent-violators on (p, y) sorted by p.
- Sample-size rule of thumb (inference from the above): ≥ ~200–300 settled matches for 1–3-parameter maps; ≥ ~1000 for isotonic; always fit on data not used to score.

### Inferences
- Bookmaker probabilities in football have a documented favourite-longshot bias; recalibrating market q with a 1-parameter power map `q'_k ∝ q_k^a` is a cheap, well-posed first step.

### Gaps
- No single authoritative minimum-n for ECE reliability found; ECE bin-count sensitivity should be shown in the UI.

---

## B3. Confidence intervals for hit rates, sample sizes, multiple comparisons, comparing forecasters

### Takeaway
Use Wilson (or Jeffreys) intervals for every hit rate: 30/50 gives Wilson 95% CI [0.462, 0.724] — consistent with a coin flip. Distinguishing a 55% from a 50% tipster needs ~616 picks (one-sided α=0.05, 80% power) or ~783 (two-sided). Control false discoveries with Benjamini-Hochberg when ranking many sources, and compare two forecasters with a Diebold-Mariano test on per-match score differences.

### Cited Findings
- Brown, Cai & DasGupta (2001): the Wald interval's coverage problems are persistent; recommend Wilson or equal-tailed Jeffreys for n ≤ 40 and Wilson, Jeffreys or Agresti-Coull for larger n; Wilson has closed form, Jeffreys does not — [Project Euclid](https://projecteuclid.org/euclid.ss/1009213286); [PDF](https://projecteuclid.org/download/pdf_1/euclid.ss/1009213286)
- Agresti & Coull (1998, The American Statistician) "Approximate is better than 'exact'" — [DOI, not fetched](https://doi.org/10.1080/00031305.1998.10480550)
- Diebold & Mariano (1995, JBES 13(3):253-263) test the null of equal accuracy of two forecasts using the loss differential; valid for non-Gaussian, serially and contemporaneously correlated differentials — [EconPapers](https://econpapers.repec.org/RePEc:bes:jnlbes:v:13:y:1995:i:3:p:253-63)
- Harvey, Leybourne & Newbold (1997, IJF 13(2):281-291) small-sample modification, implemented in R `forecast::dm.test` — [R docs](https://search.r-project.org/CRAN/refmans/forecast/html/dm.test.html)
- Diebold's own retrospective: the DM test was intended for comparing *forecasts*, not models (caution when models are estimated on overlapping data) — [NBER w18391](https://www.nber.org/papers/W18391)
- Benjamini & Hochberg (1995, JRSS-B) false discovery rate procedure — [DOI, not fetched](https://doi.org/10.1111/j.2517-6161.1995.tb02031.x)

### Formulas and worked numbers (researcher computed for x=30, n=50, z=1.95996)
- **Wilson**: `center = (p̂ + z²/2n)/(1 + z²/n)`, `half = z/(1+z²/n) · sqrt(p̂(1−p̂)/n + z²/4n²)`. 30/50 → **[0.4618, 0.7239]**.
- **Clopper-Pearson (exact)**: `[BetaInv(α/2; x, n−x+1), BetaInv(1−α/2; x+1, n−x)]` → **[0.4518, 0.7359]** (conservative).
- **Jeffreys**: equal-tailed quantiles of Beta(x+½, n−x+½) → **[0.4617, 0.7270]**.
- **Wald (do not use)**: p̂ ± z·sqrt(p̂(1−p̂)/n) → [0.4642, 0.7358].
- One-sided exact binomial test of H0 θ=0.5 for 30/50: P(X≥30) = **0.101** → not significant.
- **Sample size to detect θ1 = 0.55 vs θ0 = 0.50**: `n = [(z_α√(θ0(1−θ0)) + z_β√(θ1(1−θ1)))/(θ1−θ0)]²`. One-sided α=0.05, power 0.8 → **616**; two-sided α=0.05, power 0.8 → **783**. (For 1X2 picks, θ0 should be the market-favourite or source-specific baseline, not 0.5.)
- **Benjamini-Hochberg** for S sources with p-values sorted p_(1) ≤ … ≤ p_(S): find largest i with `p_(i) ≤ (i/S)·q` (q = target FDR, e.g. 0.10); declare sources 1..i "skilled". Without it, among 20 no-skill tipsters ~1 will look significant at α=0.05.
- **Diebold-Mariano on scores**: d_t = S_A(t) − S_B(t) (e.g., log loss per match), `DM = d̄ / sqrt(γ̂_0/T)` for one-step-ahead independent matches (add Newey-West autocovariances up to lag h−1 for multi-step). HLN correction: `DM* = DM · sqrt((T + 1 − 2h + h(h−1)/T)/T)`, compare to t_{T−1}. Same-day matches share information; consider clustering by matchday (use matchday-mean d as the unit).

### Inferences
- With typical app histories (dozens to low hundreds of picks per source), almost no tipster ranking is statistically meaningful; the UI should say so.

### Gaps
- Agresti-Coull and BH references given via DOI only (not fetched).

---

## B4. Hit rate vs ROI vs closing-line value; skill relative to the market

### Takeaway
Hit rate is meaningless without the odds: backing 1.30 favourites yields high hit rates and losses; backing 4.00 outsiders yields low hit rates and possibly profit. Evaluate (1) probability skill relative to the market via a skill score on proper scores, (2) ROI with a bootstrap/standard-error interval, and (3) closing-line value as a lower-variance proxy for edge.

### Cited Findings
- Spann & Skiera: tipsters' 42.63% hit rate vs odds 53.69% on the same games, and returns (no-fee) of −0.19% for tipsters vs 13.49% for betting-odds strategy and 16.20% for prediction-market strategy — showing hit rate and return need separate reporting (secondary summary) — [Graham Kendall summary](https://graham-kendall.com/blog/?p=490); [IDEAS](https://ideas.repec.org/a/jof/jforec/v28y2009i1p55-72.html)
- Brown & Reade's OddsPortal tipsters are ranked by betting return, not accuracy — [UEA](https://ueaeprints.uea.ac.uk/67529/4/Accepted_manuscript.pdf)
- Shin-devigged market probabilities are a better baseline than naive normalisation — [Štrumbelj 2014 via citing paper](https://link.springer.com/article/10.1007/s10479-022-04722-3)

### Formulas
- **Skill score vs market**: `SS = 1 − S̄_forecast / S̄_market` (S = Brier, RPS or log loss on the same matches); SS > 0 ⇒ better than market. For log loss the difference `S̄_market − S̄_forecast` (nats/match) is the mean log-likelihood ratio; test with DM (B3).
- **Expected value of a pick at decimal odds o under probability p**: `EV = p·o − 1`. A pick's "required hit rate" to break even is 1/o; compare hit rate against mean(1/o_t) over picks, i.e. `excess hit = hit rate − mean(1/o)` (de-vigged version uses q).
- **ROI** with flat stakes: `ROI = Σ(o_t·1[win_t] − 1)/n`; standard error ≈ sd(returns)/√n; at odds ~2.0, sd ≈ 1, so ±1.96/√n: with n=500, ±8.8 pp — ROI estimates need thousands of bets.
- **Closing-line value**: `CLV_t = o_taken / o_close − 1` (or in probability: `q_close − 1/o_taken` after de-vig). Average CLV > 0 indicates beating the market's final assessment; much lower variance than ROI. (Inference; no academic citation retrieved for CLV-as-skill-proxy in this session.)

### Inferences
- Replace "accuracy" with a panel: hit rate [Wilson CI], break-even hit rate, ROI [CI], log-loss skill vs market [DM p-value], mean CLV. Categorical-only tipsters can be scored with ROI/CLV at the odds available at pick time, and with log loss once converted to probabilities via A1.

### Gaps
- No peer-reviewed source on closing-line value as a skill metric retrieved; flagged as practitioner knowledge.

---

## B5. Backtesting methodology: walk-forward, leakage, survivorship

### Takeaway
Evaluate strictly out-of-sample with rolling-origin (walk-forward) refits: at each matchday, fit weights/calibration only on matches settled before kickoff, predict, then advance. The main leakage risks are using closing odds or post-match-updated ratings as inputs for pre-match predictions, fitting calibration on the scoring set, and evaluating only tipsters still active.

### Cited Findings
- Calibration maps must be fit on independent data, otherwise biased — [Niculescu-Mizil & Caruana 2005](https://www.bdi.enhance.weon.website/www.cs.cornell.edu/_alexn/papers/calibration.icml05.crc.rev3.pdf)
- DM tests were designed for comparing genuine out-of-sample forecasts, and misuse on in-sample model comparison is a documented abuse — [Diebold, NBER w18391](https://www.nber.org/papers/W18391)
- Brown & Reade's finding that past-performance filtering doesn't improve returns is itself a walk-forward result (select on past, evaluate on future) — [UEA](https://ueaeprints.uea.ac.uk/67529)

### Procedure (implementation)
1. Sort matches by kickoff. Choose initial window W (e.g., first 300 matches) — no scoring there.
2. For each subsequent matchday d: training set = matches with `settledAt < kickoff(d)`; fit (a) Beta shrinkage κ, (b) source weights/stacking coefficients, (c) calibration map; predict d using only inputs timestamped before kickoff (pick time, odds at pick time). Store predictions immutably.
3. Score stored predictions; aggregate by season; report mean ± SE, skill vs market, DM test.
4. Leakage checklist: odds snapshot timestamp ≤ prediction timestamp (use opening/at-pick odds for inputs, closing odds only for CLV evaluation); Elo/ratings recomputed without the match itself; no lineup/news after prediction time; de-vig parameters not fitted on future; hyperparameters (κ, α, extremising a) tuned only inside the training window (nested).
5. Survivorship: include tipsters who stopped posting or were deleted; include voided/postponed matches explicitly as excluded with counts; never evaluate a source only over its "active streak".
6. Selection: if you pick the "best source" from many, evaluate the selection rule walk-forward (or apply BH), not the winner's in-sample record.

### Inferences
- The app's existing settlement data can support this directly if each prediction stores `createdAt` and the odds snapshot used; without timestamps, backtests of tipsters are unverifiable.

### Gaps
- No single academic paper on sports-betting backtest leakage was retrieved; the checklist is synthesised from general forecasting-evaluation practice and the cited calibration/DM cautions.
