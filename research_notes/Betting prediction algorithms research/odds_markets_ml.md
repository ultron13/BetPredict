# Bookmaker odds as probability information, market efficiency, and ML for football outcome prediction

Scope: (A) converting decimal odds into probabilities (margin removal, biases, consensus, closing odds, two-way markets, implied goal rates), and (B) which modelling approaches match or beat the market. This is analytics only: Kelly staking is mentioned only as theory, and there is no staking advice.

Notation: decimal odds o_i, raw implied probability π_i = 1/o_i, booksum B = Σπ_i, overround (margin) M = B − 1, n outcomes, fair probability p_i with Σp_i = 1.

---

## A1. Margin removal methods: formulas, accuracy, worked example

### Takeaway
Basic proportional normalisation (π_i/B) is the least accurate standard method because it ignores the favourite-longshot bias. Shin's method (Štrumbelj 2014, IJF) and the power method (Clarke, Kovalchik & Ingram 2017) are the evidence-backed defaults; the power method matched or beat Shin in Clarke et al.'s three datasets. For the 1.80 / 3.60 / 4.50 example, Shin, power, odds-ratio and additive all move about 0.7 to 1.1 percentage points of probability from the longshots to the favourite, compared with proportional.

### Cited Findings
**Formulas (as implemented in the R package `implied`, which documents each method):**
- Basic / multiplicative: p_i = π_i / Σπ. The package says this method tends to be the least accurate of the methods it offers — [implied vignette (CRAN)](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd)
- Additive: p_i = π_i − (Σπ − 1)/n. It can produce negative probabilities when there are many outcomes or longshots, and the package warns when this happens — [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd)
- Margin Weights Proportional to the Odds (Buchdahl, "wpo"): fair odds = n·o_i / (n − M·o_i), i.e. p_i = (n − M·o_i)/(n·o_i) — [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd); [Buchdahl, football-data.co.uk](https://www.football-data.co.uk/wisdom_of_crowd_bets)
- Odds ratio (Cheung 2015): OR = p_i(1 − π_i) / [π_i(1 − p_i)], with OR chosen numerically so that Σp_i = 1 — [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd); [Cheung 2015](https://www.sportstradingnetwork.com/article/fixed-odds-betting-traditional-odds/)
- Power (also called "logarithmic" in `implied`): p_i = π_i^(1/k) in `implied`'s parameterisation (equivalently π_i^k with k > 1), with k found numerically so that Σp_i = 1 — [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd)
- Jensen–Shannon method: chooses p by minimising the binomial-KL Jensen–Shannon distance between p_i and π_i, subject to Σp = 1 — [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd)
- Shin: assumes a fraction z of the money comes from insiders and that the bookmaker maximises expected profit. z is estimated jointly with p, using the iterative procedure of Jullien & Salanié (1994). With two outcomes z has an analytical solution, and Shin becomes equivalent to the additive method — [mberk/shin (GitHub)](https://github.com/mberk/shin); [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd); [Shin 1992, Economic Journal](https://doi.org/10.2307/2234526); [Jullien & Salanié 1994](https://doi.org/10.2307/2235458)
- Shin closed form for p given z (the standard Jullien–Salanié/Štrumbelj form, which is what `mberk/shin` solves): p_i(z) = [√(z² + 4(1−z)·π_i²/B) − z] / [2(1−z)]. z is found by solving Σp_i(z) = 1 with a 1-D root-find; bisection on z ∈ [0, 0.4) is enough. This formula is from my own derivation and implementation in the worked example below, not quoted from a fetched page, so verify it against the `mberk/shin` source before shipping. The same repo's defaults are useful for an implementation: max_iterations 1000 and a convergence threshold of 1e-12 on Δz — [mberk/shin](https://github.com/mberk/shin)
- `mberk/shin` is a Rust implementation with a Python fallback and returns `iterations` and `delta` for convergence diagnostics — [mberk/shin](https://github.com/mberk/shin)

**Comparative accuracy evidence:**
- Štrumbelj (2014), "On determining probability forecasts from betting odds", IJF 30(4): 934–943. Shin's procedure gives the best results overall, ahead of both basic normalisation and regression-based approaches. I saw this only through secondary summaries; I could not fetch the full text — [Search summary citing Štrumbelj via arXiv 1802.08848](https://arxiv.org/pdf/1802.08848); [PyPI shin](https://pypi.org/project/shin/0.1.0/)
- Shin's advantage is that it builds the favourite-longshot bias into the model — [arXiv 1802.08848](https://arxiv.org/pdf/1802.08848)
- Clarke, Kovalchik & Ingram (2017), "Adjusting bookmaker's odds to allow for overround", American Journal of Sports Science 5(6): 45–49. The power method never produces probabilities outside [0, 1], allows for the favourite-longshot bias, universally outperforms the multiplicative method, and outperforms or matches Shin on three large datasets from three different sports — [Science Publishing Group](https://www.sciencepublishinggroup.com/article/10.11648/j.ajss.20170506.12); [Swinburne PDF](https://researchbank.swinburne.edu.au/file/2069085d-5d5a-4f9c-9f1c-0c52472396cb/1/PDF%20(Published%20version).pdf)
- The power method comes from Vovk & Zhdanov (2009) and Clarke (2016) — [Science Publishing Group abstract](https://www.sciencepublishinggroup.com/article/10.11648/j.ajss.20170506.12)

**Worked example: 1.80 / 3.60 / 4.50.** I computed these with a Node.js script using bisection root-finding. They are my own calculations, not quoted from a source.

| Method | p(Home) | p(Draw) | p(Away) | Fair odds H / D / A | Parameter |
|---|---|---|---|---|---|
| Raw 1/o | 0.55556 | 0.27778 | 0.22222 | 1.80 / 3.60 / 4.50 | B = 1.05556, M = 5.556% |
| Proportional | 0.52632 | 0.26316 | 0.21053 | 1.900 / 3.800 / 4.750 | — |
| Additive | 0.53704 | 0.25926 | 0.20370 | 1.862 / 3.857 / 4.909 | M/n = 0.018519 |
| Margin ∝ odds (Buchdahl wpo) | 0.53704 | 0.25926 | 0.20370 | same as additive | algebraically identical to additive: (n − M·o)/(n·o) = 1/o − M/n |
| Shin | 0.53427 | 0.26024 | 0.20549 | 1.872 / 3.843 / 4.866 | z = 0.027923 |
| Power (p = π^k) | 0.53744 | 0.25842 | 0.20415 | 1.861 / 3.870 / 4.898 | k = 1.056407 |
| Odds ratio (Cheung) | 0.53308 | 0.25997 | 0.20695 | 1.876 / 3.847 / 4.832 | OR = 1.094863 |

### Inferences
- Every FLB-aware method moves about 0.7 to 1.1 percentage points from the longshots to the favourite, compared with proportional. Power moves the most and odds-ratio the least. For value detection, that difference is the same size as a typical edge threshold, so the choice of method matters.
- "Margin weights proportional to odds" is identical to additive for any n. Implementing both is redundant.
- JS implementation: every non-closed-form method is a 1-D monotone root-find (z, k or OR) on Σp − 1 = 0. Bisection with 100–200 iterations is robust. Use Newton only if speed matters. Clamp additive outputs at 0, or prefer power/Shin when Σπ is large or n > 3.
- Recommended default for 1X2: Shin or power. Keep proportional only as a baseline. Clarke et al. favour power slightly; Štrumbelj favours Shin over normalisation, but the fetched summary does not show that he tested power.

### Gaps
- I could not fetch the full text of Štrumbelj (2014). His exact log-loss/Brier gains per method, and whether he tested power or odds-ratio, are unverified.
- I did not obtain Cheung's original article or any head-to-head accuracy test of odds-ratio against Shin and power.

---

## A2. Favourite-longshot bias (FLB) and reverse FLB

### Takeaway
Standard FLB (longshots overpriced, favourites underpriced) is well documented in fixed-odds football 1X2 markets. Reverse FLB, or no FLB, appears for draw odds, on Betfair exchanges/in-play, in Asian handicap markets, and in some US-sports prediction markets.

### Cited Findings
- Cain, Law & Peel (2000) found FLB in UK football betting, similar to horse racing. A review concludes that significant "positive" FLB exists in football betting markets — [Erasmus MA thesis review](https://thesis.eur.nl/pub/18697/MA_Thesis_StefanvanderLee_333124.pdf)
- Deschamps & Gergaud (2007) found FLB for home and away odds, but a reverse FLB for draw odds — [Erasmus thesis](https://thesis.eur.nl/pub/18697/MA_Thesis_StefanvanderLee_333124.pdf)
- Using Betfair exchange data on 1,004 EPL matches, pre-match and in-play mispricing was explained by a reverse FLB (favourite bias) — [Angelini, De Angelis & Singleton (IJF 2022) PDF](https://cris.unibo.it/retrieve/8c5e3d3d-d36f-4279-b566-da91767d1a5c/information_efficiency_angelini_de_angelis_singleton.pdf)
- Hegarty & Whelan compared the 1X2 and Asian handicap markets for the same matches. The 1X2 market shows strong FLB, while Asian handicap bets show none. Their model explains this: monopolistic bookmakers set odds with FLB and competitive bookmaking markets do not. They describe Asian handicap odds as efficient in a forecasting sense — [CEPR DP17949](https://repec.cepr.org/repec/cpr/ceprdp/DP17949.pdf); [VoxEU column](https://cepr.org/voxeu/columns/forecasting-soccer-matches-betting-odds-tale-two-markets); [UCD WP24_03](https://www.ucd.ie/economics/t4media/WP24_03.pdf)
- Borghesi (2012) found a significant reverse FLB in NFL prediction-market contracts — [IDEAS record](https://ideas.repec.org/a/buc/jpredm/v6y2012i2p12-21.html)
- Kaunitz et al. regressed realised frequency on consensus probability over 10 years of closing odds from 32 bookmakers. Slope and intercept were 1.003 / −0.034 for home, 1.081 / −0.057 for draw and 1.012 / −0.037 for away, with R² = 0.999 for home. In other words, the margin-inclusive consensus overstates the true probability by a near-constant 3.4–5.7 points — [Kaunitz, Zhong & Kreiner 2017, arXiv 1710.02824](https://arxiv.org/abs/1710.02824)

### Inferences
- FLB is the reason proportional de-margining is biased. Shin, power and odds-ratio exist mainly to absorb it.
- The best method may differ by market type. For low-margin, competitive Asian handicap or exchange markets, simple normalisation may lose very little.

### Gaps
- I did not access Hegarty & Whelan's numeric return-by-odds-band tables (the VoxEU page returned 403).

---

## A3. Market consensus, closing odds, CLV, Pinnacle, Kaunitz et al.

### Takeaway
The cross-bookmaker average (or median) closing price is an extremely well-calibrated probability forecast. Kaunitz et al. showed that comparing individual bookmakers' prices against this consensus found persistent mispricings, and that bookmakers then limited their accounts. A sharp-book (Pinnacle) or consensus closing line is the standard efficient benchmark in practice, although I found little peer-reviewed validation that is specific to Pinnacle.

### Cited Findings
- Kaunitz, Zhong & Kreiner (2017), arXiv 1710.02824, used closing odds from January 2005 to June 2015 from 32 bookmakers, including Pinnacle, bet365 and William Hill. The consensus probability is p_cons = 1/mean(Ω), where Ω is the set of odds for that result across at least 3 bookmakers — [arXiv 1710.02824](https://arxiv.org/abs/1710.02824)
- Their margin-adjusted estimate is p_real ≈ p_cons − α, with estimated α = 0.034 for home, 0.057 for draw and 0.037 for away. The rule flags a bet when max(Ω) > 1/(p_cons − 0.05); α = 0.05 was chosen after sweeping 0.01 to 0.1 — [arXiv 1710.02824](https://arxiv.org/abs/1710.02824)
- Kaunitz et al. results:

  | Setting | Bets | Accuracy | Return |
  |---|---|---|---|
  | 10-year historical closing-odds simulation | 56,435 | 44.4% (expected 45.9%) | +3.5% |
  | Random-bet bootstrap baseline | — | 38.9% | −3.32% |
  | 6-month minute-by-minute simulation | 6,994 | 47.6% | +9.9% |
  | Paper trading (about 30% of flagged odds had already moved) | 407 | — | +5.5% |
  | 5 months of real money | 265 | 47.2% | +8.5% |
  | Paper trading and real money combined | 672 | — | +6.2% |

  Bookmakers then "began to severely limit our accounts" — [arXiv 1710.02824](https://arxiv.org/abs/1710.02824)
- Specialist low-margin books such as Pinnacle run low margins. Informed bettors prefer permissive books, so the final odds at those books may predict better than the closing odds at restrictive books — [Nottingham repository](https://nottingham-repository.worktribe.com/OutputFile/919024); [CORE 480339927](https://core.ac.uk/download/480339927.pdf)
- A non-peer-reviewed Substack analysis of football-data.co.uk odds found Pinnacle closing odds well calibrated for a long period, but claims they became less reliable as a predictor in roughly the past two years — [networked.substack.com](https://networked.substack.com/p/a-view-from-the-pinnacle). This is a blog source and should be treated as low confidence.
- Bookmaker odds can be pooled into a "bookmaker consensus model" — [Bunker, Yeung & Fujii 2024, arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- Forrest, Goddard & Simmons (2005), "Odds-setters as forecasters: the case of English football", IJF 21(3): 551–564. Bookmakers' forecasting expertise improved during a period when competition likely raised the cost of imprecise odds; the paper compares odds against a statistical model — [Salford repository](https://salford-repository.worktribe.com/output/1472154/odd-setters-as-forecasters-the-case-of-english-football); [Lancaster record](https://www.research.lancs.ac.uk/portal/en/publications/oddssetters-as-forecasters-the-case-of-the-football-betting-market(afb1122c-9b1b-4459-9e25-55253332743a).html)

### Inferences
- CLV as an evaluation metric: for each prediction or flagged value, compute CLV = o_taken / o_close,fair − 1, where o_close,fair is the de-margined consensus or sharp closing price. Equivalently, compare the model's probability with the closing fair probability. Positive mean CLV is a lower-variance proxy for skill than realised P&L. This is standard practitioner methodology; I found no peer-reviewed paper that formally validates CLV, so treat it as a practitioner convention.
- For an app: store opening and closing odds per bookmaker and compute the de-margined median/mean consensus. Report model log-loss/RPS against the closing consensus as the benchmark.

### Gaps
- I found no peer-reviewed study that directly establishes Pinnacle's closing odds as the most efficient benchmark, or that validates CLV statistically. The claim is widespread among practitioners but not confirmed here.
- I did not fetch opening-versus-closing efficiency quantification for football from a primary source.

---

## A4. Two-way markets and implied goal expectancies (λ)

### Takeaway
For two-outcome markets (O/U, BTTS, Asian handicap), Shin is equivalent to additive and has a closed form. Power and odds-ratio still differ. Implied goal rates λ_home and λ_away can be recovered by numerically minimising the distance between model-implied and de-margined market probabilities for 1X2 plus O/U 2.5. An independent Poisson model cannot match market draw probabilities, so a Dixon–Coles ρ or similar draw correction is needed.

### Cited Findings
- With two outcomes, Shin's z has an analytical solution and Shin equals the additive method — [mberk/shin](https://github.com/mberk/shin); [implied vignette](https://rdrr.io/cran/implied/f/vignettes/introduction.Rmd)
- Asian handicap markets show no FLB and are close to efficient in the forecasting sense — [CEPR DP17949](https://repec.cepr.org/repec/cpr/ceprdp/DP17949.pdf)
- Wheatcroft (2020), IJF 36(3): 916–932, used GAP ratings (shots and corners as inputs) on the O/U 2.5 market across ten European leagues. He reported about 0.8% average profit per bet over 12 years and 68,672 bets, using level-stakes value betting with BetBrain odds. The 0.8% figure comes via a secondary summary and should be checked against the paper — [LSE Research Online](https://researchonline.lse.ac.uk/id/eprint/103712); [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:36:y:2020:i:3:p:916-932)

**Implied-λ worked example.** These are my own calculations: a Node.js grid search with targets from the power-method 1X2 above (0.53744 / 0.25842 / 0.20415) and O/U 2.5 odds 1.90 / 1.95, proportionally de-margined to p(Over) = 0.5065.
- Independent Poisson best fit: λ_H = 1.700, λ_A = 0.975. Fitted H/D/A/Over = 0.5440 / 0.2401 / 0.2158 / 0.5002, sum of squared errors 5.5e-4. The draw is under-fitted by about 1.8 points, which is the classic Poisson draw deficit.
- Dixon–Coles fit (with ρ adjustment τ on the 0-0, 0-1, 1-0 and 1-1 cells): λ_H = 1.72, λ_A = 0.98, ρ = −0.09. Fitted H/D/A/Over = 0.5374 / 0.2586 / 0.2040 / 0.5064, sum of squared errors 5.2e-8, an essentially exact fit.
- RPS of these power-method probabilities, by outcome (my own calculation): 0.1278 if home wins, 0.1653 if draw, 0.4611 if away. This shows the RPS scale for a single match.

### Inferences
- Algorithm for JS:
  1. De-margin each market: Shin or power for 1X2; any two-way method for O/U.
  2. Minimise Σ_m w_m (p_model,m(λ_H, λ_A, ρ) − p_market,m)², or use KL divergence, with Nelder–Mead or a coarse grid followed by local refinement.
  3. Build the score matrix up to 10 goals each.
  4. Use the resulting score matrix to price every derived market consistently: correct score, BTTS, Asian handicap and totals.
- For a two-way market with odds a and b, p_a = 1/a − (1/a + 1/b − 1)/2 is simultaneously the additive and the Shin result.

### Gaps
- I did not verify which public library (for example penaltyblog) exposes an "implied goal expectancy" solver. Its docs page did not show one.

---

## B1. 2017 Soccer Prediction Challenge and Open International Soccer Database results

### Takeaway
Using goals-only data (216,000+ matches, 52 leagues, 35 countries), the best models were gradient-boosted trees or k-NN on soccer-specific rating features (pi-ratings, Berrar ratings), with RPS around 0.205–0.215 on the 206-match test set. Bookmaker odds (RPS 0.2020) beat every challenge entry. Later work using CatBoost on pi-ratings (RPS 0.1925) is reported to beat the odds figure, but the comparison may not be on identical test sets.

### Cited Findings
- Berrar, Lopes & Dubitzky (2019), "Incorporating domain knowledge in machine learning for soccer outcome prediction", Machine Learning 108: 97–126. They built a recency feature set and a rating feature set. Their k-NN on the rating features was, in their words, the top-ranking model of the 2017 challenge, and XGBoost "slightly improved" on it after the deadline — [Springer DOI](https://link.springer.com/article/10.1007/s10994-018-5747-8); [mlanthology](https://mlanthology.org/mlj/2019/berrar2019mlj-incorporating)
- Dataset: the Open International Soccer Database, with over 216,000 matches from 52 leagues and 35 countries and goals as the only match statistic. Entries were evaluated by average RPS on 206 future matches — [Bunker, Yeung & Fujii 2024, arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- RPS formula: RPS = (1/(r−1)) Σ_{i=1}^{r−1} (Σ_{j=1}^{i} (p_j − a_j))², with r = 3. It lies in [0, 1] and lower is better — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- Table 1.2 of Bunker et al. (RPS_avg / accuracy):

  | Approach | Source | RPS_avg | Accuracy |
  |---|---|---|---|
  | CatBoost + pi-ratings | Razali et al. | 0.1925 | 0.5582 |
  | TabNet + pi-ratings | Razali et al. | 0.1956 | 0.5582 |
  | **Bookmaker odds** | — | **0.2020** | 0.5194 |
  | Elo ordered logit | Robberechts & Davis | 0.2035 | — |
  | XGBoost + Berrar ratings | Berrar et al. | 0.2054 | 0.5194 |
  | XGBoost + pi-ratings | Hubáček, Šourek & Železný | 0.2063 | 0.5243 |
  | Double Poisson | Hubáček et al. (subset) | 0.2082 | — |
  | Hybrid Bayesian Network + pi-ratings | Constantinou ("Dolores") | 0.2083 | 0.5146 |
  | Bradley–Terry / INLA | Tsokos et al. | 0.2087 | — |
  | Berrar ratings alone | Hubáček et al. | 0.2101 | — |
  | k-NN + ratings | Berrar et al. | 0.2149 | 0.5049 |

  [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- **Conflict on attribution.** Bunker et al. say XGBoost on Berrar ratings (0.2054) was obtained after the challenge, and that k-NN (0.2149) was Berrar's best in-competition result. Berrar's own abstract calls k-NN the top-ranking challenge model. A search summary of the primary paper instead pairs 0.2054 with k-NN and 0.2149/fifth place with XGBoost — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669) vs [Springer abstract](https://link.springer.com/article/10.1007/s10994-018-5747-8). This needs checking against the original paper.
- "Bookmaker predictions also outperformed the top-performing submissions from the 2017 Soccer Prediction Challenge." Baboota & Kaur could not beat bookmaker odds even with gradient boosting and engineered features — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- Constantinou's Dolores combined dynamic modified pi-ratings (which emphasise result over goal margin and add a form factor) with a hybrid Bayesian network. It used 4 rating inputs and scored RPS 0.2083 — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669); [QMRO accepted manuscript](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/38063/1/Constantinou%20Dolores%20A%20model%202018%20Accepted.pdf)
- A 2024 follow-up on the 2023 challenge (Machine Learning 113) concludes that "relatively simple learning algorithms perform remarkably well" and that the key is how domain knowledge is incorporated — [Springer s10994-024-06625-9](https://link.springer.com/article/10.1007/s10994-024-06625-9)
- Bunker et al. conclude that gradient-boosted trees (CatBoost/XGBoost) on pi-ratings or Berrar ratings are state of the art on goals-only data. On richer datasets, Random Forests have matched or beaten GBTs, and CatBoost beat CNNs in a Greek Super League study — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)

### Inferences
- Typical 1X2 numbers: RPS ≈ 0.19–0.21 and accuracy ≈ 50–56% on broad multi-league data, with bookmaker odds at about 0.202 / 52% on the same test. A model that cannot reach the market's RPS on the same matches has no informational edge.
- Practical strategy for this app: use pi-ratings, Elo or Berrar-style ratings as features, a calibrated GBT (CatBoost) or ordered logit, and the de-margined market as both the benchmark and an optional feature.

### Gaps
- The Razali et al. CatBoost 0.1925 result may not use the same 206-match test as the odds figure of 0.2020. I could not confirm this.

---

## B2. Beating the market: decorrelation, profitability studies, LLMs

### Takeaway
Accuracy alone does not beat the market. Hubáček et al. show that profitability requires a model that is decorrelated from the bookmaker. Reported positive returns (Kaunitz et al.'s cross-book consensus; Wheatcroft's O/U GAP model; Hubáček's NBA model) are small, and practical frictions such as account limits erode them. 2026 LLM studies on the World Cup show LLMs roughly matching, but not reliably beating, closing odds.

### Cited Findings
- Hubáček, Šourek & Železný (2019), "Exploiting sports-betting market using machine learning", IJF 35(2): 783–796. They trained models that also reduce correlation with bookmaker odds instead of maximising accuracy alone, used CNNs on player-level statistics, and allocated bets by portfolio theory. This gave positive cumulative profits on NBA seasons 2007–2014 — [IDEAS/RePEc](https://ideas.repec.org/a/eee/intfor/v35y2019i2p783-796.html); [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:35:y:2019:i:2:p:783-796)
- Hubáček & Šír (2023), "Beating the market with a bad predictive model", IJF 39(2): 691–719. The key idea is to change the training objective so the model is explicitly decorrelated from the market — [arXiv 2010.12508](https://arxiv.org/abs/2010.12508v1); [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:39:y:2023:i:2:p:691-719)
- If the goal is to "beat the house", betting odds should not be used as a model feature. If the goal is purely predictive accuracy, including odds makes sense — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)
- Angelini & De Angelis (2019), "Efficiency of online football betting markets", IJF 35(2): 712–721. They applied a forecast-based efficiency test to top tiers of eleven European leagues using average odds. The literature shows mixed evidence on efficiency, and their keywords include FLB — [IDEAS](https://ideas.repec.org:443/a/eee/intfor/v35y2019i2p712-721.html); [EconPapers](https://econpapers.repec.org/RePEc:eee:intfor:v:35:y:2019:i:2:p:712-721). They did not analyse the draw outcome — [Elaad, Reade & Singleton via search summary](https://ideas.repec.org/p/rdg/emxxdp/em-dp2019-10.html)
- LLM-SoccerArena (arXiv 2607.24573, 2026) tested 7 LLMs, including GPT-5.5 and Claude Opus 4.8, on all 104 matches of the 2026 World Cup plus 15 tournament questions. Web access improved the Brier score by only 0.023 — [arXiv 2607.24573](https://arxiv.org/abs/2607.24573). A search snippet adds that the market baseline was a de-margined cross-bookmaker median, and that no model version reliably beat closing odds after correction; this is unverified from the abstract.
- WorldCup Arena (arXiv 2608.04008): six frontier LLMs with web search averaged 63.9% match-outcome accuracy, about the same as backing the bookmaker's favourite, which is mostly what they did (search snippet) — [arXiv 2608.04008](https://arxiv.org/abs/2608.04008)
- Other 2026 World Cup LLM benchmarks: WC2026-Agents (4 models plus a bookmaker, 104 matches, contamination-free) and WorldCupArena, which found no reliable gain from adding search (search snippet) — [arXiv 2607.17765](https://arxiv.org/abs/2607.17765); [arXiv 2607.18084](https://arxiv.org/pdf/2607.18084)
- Deep learning on football results is relatively sparse. LSTM/RNN studies on the EPL exist, TabNet reached RPS 0.1956, and CatBoost beat CNNs in a Greek league study — [arXiv 2403.07669](https://arxiv.org/pdf/2403.07669)

### Inferences
- Strategy hierarchy for an analytics app:
  1. The de-margined consensus closing odds are the benchmark.
  2. A rating plus GBT model is used to match it and to flag disagreements.
  3. Edge claims are evaluated by RPS/log-loss difference against the closing consensus and by CLV, not by hit rate.
- Kelly (f* = (b·p − q)/b) is relevant only as theory. Hubáček's portfolio approach is the academic counterpart.

### Gaps
- I did not verify the full results of Hubáček 2019 (exact profit %, accuracy against the bookmaker); the IDA page fetch failed.
- I did not access Bunker & Thabtah (2019) or a systematic review of feature importance (xG, rest days, travel). The only feature-importance-type evidence collected is that ratings, and odds where allowed, dominate. Specific findings on xG, rest or travel remain a gap.
- The 2026 LLM papers were seen only in abstract or snippet form, so their quantitative comparisons with closing odds are unverified.
- I did not retrieve log-loss figures for closing odds on major leagues (commonly cited values are about 0.95–1.00 nats for 1X2, but I did not source them).
