# Accumulator Mathematics, Free Historical Sports Data, and Statistical Models in Node.js (ESM)

Research date: 2026-12-04. Analytics only: nothing here is staking advice. Lines marked **[derivation]** are standard probability algebra written out by the researcher, not quotes from a source. Lines marked **[verified locally]** were checked by running code (Node v20.20.2) or by querying the npm registry or GitHub API on 2026-12-04.

---

## (A1) Combined probability, how margin compounds, and EV of an n-leg accumulator compared with singles

### Takeaway
Under independence, a parlay's true probability is the product of its legs' probabilities, and the bookmaker's per-leg margin multiplies too. With per-leg expected return (1−m), an N-leg accumulator returns (1−m)^N. At m = 5%, five legs give an effective margin of about 22.6%, compared with 5% for singles. US state data shows parlay hold is roughly 2.5–4× the hold on straight bets.

### Cited Findings
- Whelan (UCD economist): "the expected return from a one unit bet is 1−m where m represents the bookmaker's margin. The expected return on an N-leg accumulator is (1−m)^N and that falls as N gets bigger." — [Whelan, Why Bookmakers Love Multi-Leg Bets](https://finemarginskarlwhelan.substack.com/p/why-bookmakers-love-multi-leg-bets)
- Worked example: decimal odds of 1.9 per leg (5% margin) give an expected payout of about 77c on a $1 five-leg accumulator. Spreading the same $1 as 20c singles on each match gives an expected 95c. — [Whelan via search summary of finemarginskarlwhelan.substack.com](https://finemarginskarlwhelan.substack.com/p/why-bookmakers-love-multi-leg-bets)
- In Whelan's course materials, Colorado figures show a parlay margin of 17.5% against 6.7% for other bets. US state reports overall put average loss rates on parlays at about 4× those on regular bets. — [Whelan, ECON30580 Basics of Betting Markets (PDF)](https://www.karlwhelan.com/Teaching/BettingMarkets/3.Basics.pdf); [Whelan, The Parlay Puzzle](https://www.karlwhelan.com/sports-betting-parlay-puzzle/)
- Overround and implied-probability normalisation are covered in [Mathematics of bookmaking (Wikipedia)](https://en.wikipedia.org/wiki/Mathematics_of_bookmaking). A 1X2 margin is defined via normalised implied probabilities in [arXiv 2008.05417](https://arxiv.org/pdf/2008.05417).
- Practitioner blogs quote about 26.5% combined margin for 6 legs at 5% (= 1−0.95^6) and about 28% for 5 legs. These are consistent with the formula but are not peer-reviewed. — [Sharp Bets Club](https://sharpbetsclub.substack.com/p/the-accumulator-trap-how-multi-leg-bets); search summary
- Industry blogs put SGP hold at 15–25% or 20–35%, with no underlying data. Treat these as unverified. — [Sharp Football Analysis SGP page](https://www.sharpfootballanalysis.com/sportsbook/same-game-parlay-sites/); [statz.ai](https://statz.ai/nfl/betting/same-game-parlays-and-correlation)

### Inferences
- **[derivation] Independence.** Let leg i have true probability p_i and decimal odds O_i. Then P(acca) = ∏ p_i, the acca's odds are O = ∏ O_i, and EV per unit = ∏(p_i O_i) − 1. Define each leg's "price efficiency" r_i = p_i·O_i, which equals 1−m_i for a fair-probability bettor. Then acca EV + 1 = ∏ r_i. Value compounds multiplicatively in both directions: legs with r_i > 1 multiply edge, and legs with r_i < 1 multiply margin.
- **[derivation] Two margin conventions.** They differ, so the app should label which one it uses.
  - (a) Payout-based, r = 1−m: 5 legs at 5% give 1−0.95^5 = **22.62%** and 10 legs give **40.13%** [verified locally].
  - (b) Overround-based, book sum Σ1/O = 1+k with proportional margin: r = 1/(1+k). Five legs at k = 5% give 1−1.05^−5 = **21.65%**.
- **[derivation] Variance of the acca return.** With unit stake, return R ∈ {O−1 with prob P, −1}. Var(R) = O²·P(1−P). With P = ∏p_i and O ≈ ∏(r_i/p_i), Var grows roughly like ∏(1/p_i). This exponential growth in variance is why the outcome distribution is extremely skewed: the median result is a total loss whenever P < 0.5.
- **[derivation] Singles compared with an acca.** At equal total stake split across N singles, expected return is the average of the r_i. For the acca it is ∏ r_i. With all r_i < 1, the product is below the average (by the AM–GM inequality, since product ≤ min ≤ mean when every r_i ≤ 1).

### Gaps
- No peer-reviewed empirical study of retail *accumulator* returns in European/UK books was found. The Whelan/US-state data cover US parlays.
- Whelan's Parlays.pdf date wasn't confirmed (the page footer shows only 2026). PDF: http://www.karlwhelan.com/Papers/Parlays.pdf

---

## (A2) Correlation between legs: same-game parlays, deriving joint probabilities from a score matrix, and cross-match correlation

### Takeaway
For legs within one match (e.g. Home win + Over 2.5, or BTTS + Over 2.5), the joint probability should be read straight off a single scoreline matrix. Multiplying the marginals is wrong because the legs share the same goals. How bookmakers price SGPs is opaque: no peer-reviewed SGP-pricing paper was found. For legs in different matches, no rigorous evidence of meaningful correlation was found, and independence is the standard modelling assumption.

### Cited Findings
- Dixon & Coles (1997), JRSS C 46(2):265–280, fit a parametric model to English 1992–95 league/cup data. Their τ correction applies to the low scores 0-0, 0-1, 1-0 and 1-1 via a dependence parameter ρ, because 0-0 and 1-1 occur more often than independence predicts. — [Bristol research portal](https://research-information.bris.ac.uk/en/publications/modelling-association-football-scores-and-inefficiencies-in-the-f/); [arXiv 2307.02139 (extension of DC)](https://arxiv.org/pdf/2307.02139)
- The original DC model assumes team effects are constant over time, which is a noted limitation that motivates time-varying extensions. — [arXiv 2307.02139](https://arxiv.org/pdf/2307.02139)
- Karlis & Ntzoufras (2003) bivariate Poisson: a shared component λ_C induces positive covariance between home and away goals, and the model reduces to independent Poisson when λ_C = 0. The diagonal-inflated variant handles excess draws. It can capture **only positive** dependence. — [arXiv 2103.07272](https://pdf.arxiv.org/pdf/2103.07272); [Marra & Radice, Generalised joint regression for count data (arXiv 1908.00823)](https://ar5iv.labs.arxiv.org/html/1908.00823)
- Copula models with Poisson margins are more flexible than bivariate Poisson because they permit negative correlation. With discrete margins, however, the copula is **not unique**. — [Marra & Radice (UCL repo PDF)](https://discovery-pp.ucl.ac.uk/10101339/1/Marra_Article_GeneralisedJointRegressionForC.pdf); [Stat. Comput. 2020, s11222-020-09953-7](https://link.springer.com/article/10.1007/s11222-020-09953-7)
- Estimates of home–away goal correlation differ "depending on the championship, period of time and statistical tool considered." — [arXiv 2103.07272 via search summary](https://pdf.arxiv.org/pdf/2103.07272)
- Bookmaker SGP correlation models are described as opaque, with bet builders carrying larger margins than standard bets. A single 3-leg test slip across 6 books found a 2.35 percentage-point spread in the "correlation premium". This is anecdotal. — [gamblerfy bet builder guide](https://gamblerfy.com/guides/bet-builder-and-same-game-parlay-explained/); [Sharp Football Analysis](https://www.sharpfootballanalysis.com/sportsbook/same-game-parlay-sites/)
- A practitioner guide notes that positively correlated legs priced as independent would offer value, which is why books adjust SGP prices. — [search summary of bettingtracker/betbank pages](https://www.bettingtracker.net/en/blog/parlay-betting-complete-guide)

### Inferences
- **[derivation] Joint probability from one score matrix.** Let P(x,y) be the truncated scoreline matrix, Poisson or DC-adjusted, for x,y = 0..G. Any same-match leg set is an event A ⊆ {(x,y)}, and P(A) = Σ_{(x,y)∈A} P(x,y). Examples:
  - P(Home & O2.5) = Σ_{x>y, x+y≥3} P(x,y)
  - P(BTTS & O2.5) = Σ_{x≥1,y≥1,x+y≥3} P(x,y)
  - P(Draw & U2.5) = P(0,0) + P(1,1)

  Some leg pairs are mutually exclusive, such as Draw & Home −1 AH win. Some imply each other, for example a 2+ goal home win implies Home win. A score-matrix intersection gets all of these right by construction.
- **[derivation] Size of the error from multiplying marginals.** Suppose λ_H = 1.8 and λ_A = 0.9. Home win and Over 2.5 are positively associated because home goals push up both events. The joint probability therefore exceeds the product of the marginals, so the naïve product *understates* the combined probability. For Away win + Under 2.5 the association is ambiguous. The app should always compute same-match legs from the matrix and never multiply them.
- **[derivation] DC τ function.** This is the standard form from the paper; the formula itself was not fetched in this session. τ(0,0) = 1−λμρ, τ(0,1) = 1+λρ, τ(1,0) = 1+μρ, τ(1,1) = 1−ρ, and τ = 1 otherwise. P(x,y) = τ·Pois(x;λ)·Pois(y;μ). Fitted ρ is typically small and negative. Renormalise after truncation.
- **Cross-match correlation.** Plausible channels are shared weather, a league-wide shift in scoring (e.g. COVID-era home advantage, see [arXiv 2008.05417](https://arxiv.org/pdf/2008.05417)), and model error common to all legs, such as a mis-estimated home-advantage parameter. This is an argument rather than measured evidence. *Model-parameter* correlation, where all legs share a fitted home effect, is probably a bigger issue in practice than true outcome correlation. It can be captured by sampling parameters from the fit's posterior or Hessian-based covariance inside the Monte Carlo.

### Gaps
- No peer-reviewed paper on how bookmakers price SGPs or bet builders was found. No empirical estimate of outcome correlation between *different* football matches in the same round was found.
- Measured football (soccer) Home/Over correlations were not sourced. The only "measured" correlation found was an NFL QB/WR yardage figure (+0.55) from an operator site, which is not usable as evidence.

---

## (A3) Gaussian copula for correlated binary legs, Monte Carlo, variance, and P(success)

### Takeaway
To impose a cross-leg correlation on binary legs with known marginals p_i, threshold a latent multivariate normal. The joint success probability is a multivariate normal CDF, which is easiest to estimate in JS by Monte Carlo with a Cholesky factor. With discrete margins the copula is not unique, so ρ is a modelling choice, not an identifiable parameter.

### Cited Findings
- Copulas permit positive and negative dependence. With discrete margins the copula isn't unique. — [Marra & Radice, arXiv 1908.00823](https://ar5iv.labs.arxiv.org/html/1908.00823); [Stat. Comput. 2020](https://link.springer.com/article/10.1007/s11222-020-09953-7)

### Inferences
- **[derivation] Gaussian copula for binary legs.**
  - Model: Z ~ N(0, Σ) with unit diagonal, and leg i wins iff Z_i ≤ Φ⁻¹(p_i). Each marginal is then exactly p_i.
  - Joint win probability: P(all win) = Φ_n(Φ⁻¹(p_1),…,Φ⁻¹(p_n); Σ).
  - Pairwise: P(i ∧ j) = Φ_2(Φ⁻¹(p_i), Φ⁻¹(p_j); ρ_ij), and the binary (phi) correlation is (P(i∧j) − p_i p_j)/√(p_i(1−p_i)p_j(1−p_j)). That phi correlation is always smaller in magnitude than the latent ρ.
- **[derivation] Monte Carlo in JS.**
  1. Compute L = chol(Σ).
  2. Draw Z = L·ε with ε ~ N(0, I) via Box–Muller and a *seeded* PRNG such as mulberry32 or a xorshift generator, so tests are deterministic.
  3. Count the hits.

  The standard error of the estimate P̂ is √(P(1−P)/S). For P = 0.02 and S = 10⁵, the SE is about 0.00044. Relative error grows like 1/√(PS), so long-shot accas need importance sampling or many more samples.
- **[derivation] Number of winning legs K = Σ I_i.**
  - E[K] = Σ p_i.
  - Var[K] = Σ p_i(1−p_i) + 2Σ_{i<j}(P(i∧j) − p_i p_j). Positive correlation widens the distribution and *raises* P(all win) above ∏p_i.
  - Under independence, K is Poisson-binomial. Its exact PMF comes from O(n²) dynamic programming (convolve one leg at a time), which is useful for "k-of-n" system bets, the analytic counterpart of Trixie/Yankee-style bets.
- **[derivation] Same-match legs inside an acca.** Collapse each match's legs into one composite event whose probability comes from that match's score matrix. Treat the composites as the copula's "legs". Different matches are then independent, or linked by a small ρ for sensitivity analysis.
- **JS building blocks.** Φ and Φ⁻¹ are in jStat (`jStat.normal.cdf/inv`), simple-statistics (`cumulativeStdNormalProbability`, `probit`) and `@stdlib/stats-base-dists-normal-cdf/quantile`; see section C2. No npm library was found for a multivariate normal CDF (Genz algorithm), so Monte Carlo is the practical route.

### Gaps
- No empirical calibration of a cross-match ρ for football accumulators was found.
- No maintained npm package for the multivariate normal CDF (Genz) was confirmed. This wasn't searched exhaustively.

---

## (A4) Leg-selection heuristics, the favourite–longshot issue, risk tiers, and Kelly (theory only)

### Takeaway
Maximising combined probability and maximising EV are different objectives. Picking the highest-probability legs maximises P(win) but does nothing for EV, since each leg still carries margin. Whelan's expected-utility analysis argues that combining legs is only rational for an edge-holding bettor when per-leg win probabilities are above roughly 1/3, and then only for 2 legs at p in [1/3, 1/2]. For displaying risk, combined-probability bands and "1-in-N" framing are more honest than tier labels. Kelly for parlays belongs in theory notes only.

### Cited Findings
- Whelan, "The Parlay Puzzle: Expected Utility and Multi-Leg Betting":
  - Parlay variance "often offsets" the higher expected return from compounding an edge.
  - Place separate bets when per-leg win probability is below 1/3, and combine at most two legs between 1/3 and 1/2.
  - These thresholds are largely independent of risk aversion and edge size.
  - Typical 5-leg parlays cannot be justified by having an edge.

  — [karlwhelan.com summary](https://www.karlwhelan.com/sports-betting-parlay-puzzle/); [PDF](http://www.karlwhelan.com/Papers/Parlays.pdf)
- Thorp, "The Kelly Criterion in Blackjack, Sports Betting, and the Stock Market" (Handbook of Asset and Liability Management, 2006; 1997 conference version): sizing matters as much as finding positive-expectation bets. — [Gwern PDF](https://www.gwern.net/doc/statistics/decision/2006-thorp.pdf); [Oxy 1997 version](https://sites.oxy.edu/lengyel/M330/thorp/paper.htm); [RePEc](https://ideas.repec.org/h/wsi/wschap/9789814293501_0054.html)
- Kelly background: [Kelly criterion (Wikipedia)](https://www.wikipedia.org/wiki/Kelly_criterion)

### Inferences
- **[derivation] Why high-probability legs carry poor price value.** For a leg with p = 0.85, a 5% margin moves fair odds from 1.176 to about 1.118. The absolute payout shrinks while the margin share stays the same. Stacking many such legs keeps P(win) "reasonable" (0.85^5 ≈ 0.44) but EV ≈ (0.95)^5 − 1 ≈ −22.6%, exactly as for long-shot legs. Favourite–longshot bias in retail books (Snowberg & Wolfers, cited in the search summary but not fetched) may make favourites *relatively* better priced than longshots. That reduces the per-leg margin but does not remove it.
- **Better "risk tier" framing for the UI:**
  - (i) Show the combined probability P and its frequency equivalent "1 in ⌈1/P⌉".
  - (ii) Define bands on P, e.g. ≥50%, 25–50%, 10–25%, 2–10% and <2%, rather than on leg count or on labels like "safe/risky".
  - (iii) Always show the model-vs-market comparison: implied acca probability ∏(1/O_i) against model ∏p_i (or the copula estimate), and the compounded margin.
  - (iv) Show an uncertainty interval for P from parameter uncertainty (bootstrap or Hessian), because small P is extremely sensitive to per-leg calibration error. A 2-percentage-point overestimate on each of 5 legs at p = 0.6 inflates P by about 18% relative (0.62^5/0.6^5 ≈ 1.18).
- **[derivation] Kelly, theory note only.**
  - Single binary bet with decimal odds O and win probability p: f* = (pO − 1)/(O − 1).
  - Treated as one bet, a parlay has O = ∏O_i and p = ∏p_i, so f* = (∏p_iO_i − 1)/(∏O_i − 1). This is small even with an edge because the denominator is huge.
  - Simultaneous Kelly over singles and combinations requires maximising E[log wealth] over all outcome states (2^n of them). Fractional Kelly (c·f*, c < 1) trades growth for lower variance (Thorp, above).
  - Per the user's constraints, the app should present this as theory only.

### Gaps
- No academic source was found that validates specific "risk tier" thresholds. The bands proposed above are researcher suggestions.
- The Snowberg–Wolfers favourite–longshot paper was not fetched.

---

## (B) Free and legally usable historical data sources (licence and terms, as of Dec 2026)

### Takeaway
For a football accumulator model in Node, **football-data.co.uk** is the backbone:
- Free CSV results back to 1993/94, plus closing odds including Pinnacle.
- robots.txt allows generic crawlers but blocks AI-training bots by name.
- No formal licence is published.

Complement it with **openfootball (CC0)** for fixtures/results and **Club Elo** for ratings. **StatsBomb (now hudl/open-data)** is fine for research with attribution and logo. Avoid FBref, Understat and Sports-Reference scraping: they are Cloudflare-protected or restricted by robots/terms. **Sackmann's tennis_atp/tennis_wta repos returned 404 from the GitHub API on 2026-12-04.** Free odds APIs, The Odds API and football-data.org, do **not** include historical odds on their free tiers.

### Cited Findings
**Football**
- **football-data.co.uk**
  - Coverage: "32 seasons results | 27 seasons betting odds | 27 seasons match stats". Full-time/half-time results for up to 22 European divisions back to 1993/94. Match stats (shots, corners, fouls, cards, referees) since 2000/01. Odds from up to 10 bookmakers since 2000/01. Average and maximum prices for 1X2, totals and Asian handicap since 2005/06. "Extra leagues" include China, Japan, Russia and others. — [football-data.co.uk/data.php](https://www.football-data.co.uk/data.php) [fetched]
  - Closing-odds columns append "C" to the bookmaker/Max/Avg code, e.g. **B365CH**. By the same rule: PSCH/PSCD/PSCA (Pinnacle closing), AvgCH, MaxCH, and B365C>2.5 / AvgC<2.5 for totals. The notes give no date for when closing odds were added and no formal terms of use. — [football-data.co.uk/notes.txt](https://www.football-data.co.uk/notes.txt)
  - robots.txt: `User-agent: * / Disallow:` (all allowed), but GPTBot, ChatGPT-User, Google-Extended, Anthropic-AI and Claude-Web are disallowed from `/`. — [football-data.co.uk/robots.txt](https://www.football-data.co.uk/robots.txt) [verified locally]
- **openfootball/football.json**: "Free open public domain football data in JSON incl. English Premier League, Bundesliga, Primera División, Serie A and more - No API key required". The licence is **CC0-1.0**, the repo is not archived, and the last push was 2026-12-03. — [GitHub openfootball/football.json](https://github.com/openfootball/football.json) [verified via GitHub API]
- **StatsBomb open data** has moved: GitHub API `statsbomb/open-data` now redirects to **hudl/open-data**, last pushed 2026-11-12, with licence SPDX "NOASSERTION" (custom). Terms: if you publish research or analysis based on the data, "please state the data source as StatsBomb and use our logo". Certain leagues are "freely available for public use for research projects". A LICENSE.pdf exists but was not read. — [github.com/statsbomb/open-data](https://github.com/statsbomb/open-data) [verified via GitHub API]
- **football-data.org free tier**: 12 competitions, 10 calls/minute, no history listed for Free (the paid "ML Pack Light" has 10 seasons). Odds come only in a paid add-on (€15/mo) on top of a paid plan. — [football-data.org/pricing](https://www.football-data.org/pricing)
- **Club Elo**: the fetched page showed no API documentation or terms. A request to `http://api.clubelo.com/2024-08-01` timed out or returned nothing within 15 s from this environment. — [clubelo.com/API](http://clubelo.com/API) [attempted]
- **FBref**: robots.txt and pages are behind a Cloudflare "Just a moment..." challenge, which signals that automated access is not welcome. — [fbref.com/robots.txt](https://fbref.com/robots.txt) [verified locally]

**Odds APIs**
- **The Odds API Starter (free)**: 500 credits/month. Historical odds are "Available on paid usage plans" only. Historical featured markets go back to June 2020 with 5-minute snapshots (10-minute before September 2022). Props and period markets go back to May 2023. — [the-odds-api.com](https://the-odds-api.com/)

**Tennis**
- **Jeff Sackmann.** On 2026-12-04 the GitHub API returned **404** for `JeffSackmann/tennis_atp`, `tennis_wta` and `tennis_slam_pointbypoint`, while `tennis_MatchChartingProject` returned 200. The Match Charting Project licence is "Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License … Attribution is required. Non-commercial use only." — [MCP README](https://github.com/JeffSackmann/tennis_MatchChartingProject) [verified via GitHub API + raw README]
  - Mirrors exist, e.g. the Hugging Face "tennis-sackmann-archive" (licence tag cc-by-nc-sa-4.0) and forks such as YDBev/tennis_atp. A GitHub issue noted the original repo had not been updated with 2024 matches. — [HF archive](https://huggingface.co/datasets/Aneeshers/tennis-sackmann-archive); [YDBev fork](https://www.github.com/YDBev/tennis_atp); [awesome-public-datasets issue](https://github.com/awesomedata/awesome-public-datasets/issues/278)

**Cricket**
- **Cricsheet**: 23,541 matches. Main data is JSON, legacy data YAML, plus experimental CSV/XML. Licensing: "the XML match data alone is available under the Creative Commons Attribution 4.0 International License". Most other Cricsheet data, including the People and Venue registers, is under the **Open Data Commons Attribution License (ODC-By)**. — [cricsheet.org](https://cricsheet.org/); [cricsheet.org/downloads](https://cricsheet.org/downloads/); [cricsheet.org/licensing](https://cricsheet.org/licensing/); [cricsheet.org/register](https://cricsheet.org/register/)

**US sports**
- **nflverse-data**: licence **CC-BY-4.0**, "Automated nflverse data repository", last pushed 2026-11-28. — [github.com/nflverse/nflverse-data](https://github.com/nflverse/nflverse-data) [verified via GitHub API]
- **Retrosheet**:
  - The notice says recipients "are free to make any desired use" of the data. The one requirement is the attribution statement: "The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at 'www.retrosheet.org'."
  - robots.txt disallows `/boxesetc/` and `/gamelogs/` for all crawlers, so bulk-download the published zip files rather than crawling those paths.

  — [retrosheet.org/notice.txt](https://www.retrosheet.org/notice.txt); [retrosheet.org/robots.txt](https://www.retrosheet.org/robots.txt) [verified locally]
- **basketball-reference.com**: robots.txt disallows `/basketball/`, `/dump/`, `/play-index/*.cgi?*`, `*/gamelog/`, `*/splits/`, `*/on-off/`, `*/lineups/`, `*/shooting/` and `/req/` for all agents, and blocks GPTBot and AhrefsBot entirely. Game-log scraping is therefore disallowed. — [basketball-reference.com/robots.txt](https://www.basketball-reference.com/robots.txt) [verified locally]

### Inferences
- **Compliant automated download plan for Node:**
  - (1) Fetch football-data.co.uk season CSVs (`/mmz4281/{season}/{div}.csv`, path pattern from the site's data pages) with a polite, identifying non-AI User-Agent, low frequency and caching. Robots allow generic agents. Because no licence exists, keep raw files private and publish only derived stats with attribution.
  - (2) openfootball JSON via raw.githubusercontent (CC0, no restrictions).
  - (3) Cricsheet zips with attribution (ODC-By).
  - (4) nflverse release assets (CC-BY-4.0).
  - (5) Retrosheet zips with the required notice.
- **Non-commercial constraint**: Sackmann tennis (CC BY-NC-SA 4.0) is incompatible with a commercial app, and derivatives must be share-alike. Even a "free" app with ads or upsells is likely commercial use. The original ATP/WTA repos also appear to be gone or private as of 2026-12-04 (inferred from the 404s), so mirrors' provenance and licence should be checked before use.
- **Pinnacle closing odds (PSCH/PSCD/PSCA)** in football-data.co.uk are the best free market benchmark for calibration and closing-line-value analysis. The Odds API's free tier cannot supply history.

### Gaps
- Not fetched or verified this session: Understat terms, FBref/Sports-Reference data-use policy (the page body was stripped by the Cloudflare challenge), eloratings.net terms (no robots.txt content returned), the official NHL API (api-web.nhle.com has no robots.txt and is undocumented), API-Football free-tier limits, Club Elo API format and terms (request timed out), and the StatsBomb LICENSE.pdf wording.
- The football-data.co.uk start date for closing odds is not stated in notes.txt. It is commonly believed to be 2019/20 but is unverified here.

---

## (C1) Fitting Poisson / Dixon–Coles by maximum likelihood in JavaScript

### Takeaway
A 20-team, 3-season Poisson model (1,140 matches, 42 parameters) fits in about 78 ms in plain Node with a hand-written analytic gradient and Adam, with no dependencies [verified locally]. The analytic gradients are trivial (observed minus expected goals). Dixon–Coles adds one parameter ρ, best handled by a 1-D line search or by including its gradient. Library optimisers exist but are small and mostly unmaintained.

### Cited Findings
- **fmin** (Ben Frederickson): "Unconstrained function minimization in Javascript" (Nelder–Mead, conjugate gradient, gradient descent with line search). v0.0.4, BSD-3-Clause, last publish/push 2024-10-29. — [npm fmin](https://www.npmjs.com/package/fmin); [github benfred/fmin](https://github.com/benfred/fmin) [verified npm/GitHub API]
- **optimization-js**: v1.5.0, MIT, last modified 2022-05-12 (stale). — [npm optimization-js](https://www.npmjs.com/package/optimization-js) [verified npm]
- **ml-levenberg-marquardt** (mljs): v5.1.0, MIT, modified 2026-07-31, repo pushed 2026-10-22 (active). Designed for least-squares curve fitting, not likelihood maximisation. — [npm](https://www.npmjs.com/package/ml-levenberg-marquardt); [github mljs/levenberg-marquardt](https://github.com/mljs/levenberg-marquardt) [verified]
- No npm package named `lbfgs` or `@stdlib/optimize` exists (404 on the registry). — [npm registry query, 2026-12-04] [verified locally]
- In IEEE-754 doubles, n! overflows to Infinity at n = 171. Number.EPSILON = 2.22e-16 and Number.MIN_VALUE = 5e-324. — [verified locally]; see [MDN Number](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number)
- **Benchmark** (Node 20):
  - Setup: synthetic 20 teams × 3 seasons double round-robin = 1,140 matches. Log-linear Poisson λ_home = exp(μ+h+a_i−d_j), λ_away = exp(μ+a_j−d_i). Sum-to-zero constraint by centring. Adam, lr 0.01, stop at gradient norm < 1e-3.
  - Result: converged in 335 iterations / **77.9 ms**. Home advantage estimated at 0.217 (true 0.25). Mean absolute error in attack parameters was 0.070, which reflects sampling noise from 1,140 matches.

  — [verified locally]
- DC model reference and time-constancy limitation — [Bristol portal](https://research-information.bris.ac.uk/en/publications/modelling-association-football-scores-and-inefficiencies-in-the-f/); [arXiv 2307.02139](https://arxiv.org/pdf/2307.02139). Combining historical data with bookmaker odds is covered in [arXiv 1802.08848](https://arxiv.org/pdf/1802.08848).

### Inferences
- **[derivation] Log-likelihood.** For match k (home i, away j, goals x, y), with λ = exp(μ+h+a_i−d_j) and ν = exp(μ+a_j−d_i):

  ℓ = Σ_k w_k[ x log λ − λ − lgamma(x+1) + y log ν − ν − lgamma(y+1) + log τ_ρ(x,y,λ,ν) ]

  w_k = exp(−ξ·age_k) is Dixon–Coles time-decay weighting.
- **[derivation] Gradients for the Poisson part.** Let r_H = x−λ and r_A = y−ν. Then:
  - ∂ℓ/∂a_i += w r_H; ∂ℓ/∂d_j −= w r_H
  - ∂ℓ/∂a_j += w r_A; ∂ℓ/∂d_i −= w r_A
  - ∂ℓ/∂h += w r_H; ∂ℓ/∂μ += w(r_H + r_A)

  The lgamma term is constant in the parameters, so precompute it or drop it. The Hessian of the Poisson part is −Σ w λ·(design outer products), which is negative semidefinite, so the Poisson part of the problem is concave and has a unique optimum given the identifiability constraint. Newton/IRLS therefore converges in under 10 iterations. A 42×42 solve is trivial in JS (Cholesky on a Float64Array).
- **[derivation] DC ρ term.** The derivative of log τ with respect to ρ is −λν/(1−λνρ) for (0,0), λ/(1+λρ) for (0,1), ν/(1+νρ) for (1,0), and −1/(1−ρ) for (1,1). Constrain ρ so that every τ > 0. Practical recipe: profile-likelihood or golden-section search on ρ ∈ [−0.2, 0.2], with the Poisson parameters refit by Newton at each ρ. Alternatively, run fmin's Nelder–Mead on (ρ, ξ) only.
- **[derivation] Numerical stability.**
  - Compute Poisson PMFs as exp(x·logλ − λ − lgamma(x+1)), or by recurrence p_0 = e^{−λ}, p_{x+1} = p_x·λ/(x+1). The recurrence is stable for λ < 10.
  - Never compute factorials directly (overflow at 171).
  - Sum log-likelihoods, not products.
  - Truncate score matrices at G = 10 for football: P(X > 10 | λ = 3) is about 2.9e-4. Renormalise the matrix to sum to 1.
  - Use log-sum-exp for any mixture.
  - Clamp λ in exp() to avoid overflow from wild optimiser steps.
- **Compute cost.** O(matches × iterations): 1,140 × 335 ≈ 4×10⁵ inner updates in 78 ms. Several leagues × 5–10 seasons stays well under 1 s per league, so fitting on demand is feasible. A nightly job plus a Redis cache keyed by `{league}:{fitDate}:{ξ}:{modelVersion}` with a TTL until the next fixture day is sufficient. Store θ as JSON along with the log-likelihood and convergence diagnostics.
- **Deterministic tests.**
  - Use a seeded LCG/mulberry32 PRNG for synthetic data, as in the benchmark.
  - Assert parameter recovery within a tolerance (e.g. |ĥ−h| < 0.1 for about 1,000 matches).
  - Assert that the gradient norm at the optimum is below a threshold.
  - Assert that each score matrix sums to 1 ± 1e-9.
  - Snapshot fitted θ on a frozen CSV fixture, compared with toBeCloseTo.

### Gaps
- Not done: a head-to-head speed and accuracy comparison of fmin Nelder–Mead against hand-written Newton on real football-data.co.uk data, and checking whether any npm package provides L-BFGS under a different name (e.g. inside larger ML packages).

---

## (C2) JS statistics libraries and calibration (logistic and isotonic regression)

### Takeaway
- **@stdlib** (Apache-2.0, very active) is the most rigorous choice for lgamma, distribution PDFs/CDFs/quantiles and special functions. Install individual packages to keep the size small; the umbrella `@stdlib/stats` unpacks to about 42 MB.
- **simple-statistics** (ISC, v8.0.0, published Oct 2026) is small, maintained and has a normal CDF/probit.
- **jStat** (MIT) has a broad distribution API but no npm release since 2022.
- For calibration, `ml-logistic-regression` exists but is stale (2022). No maintained npm isotonic-regression package was found under the obvious names. Hand-writing PAV (pool-adjacent-violators) is about 30 lines and easy to test.

### Cited Findings
- **simple-statistics**:
  - v8.0.0, ISC, npm modified 2026-10-28, repo pushed 2026-12-01, about 3.5k stars, unpacked size about 1.40 MB.
  - Description: "simple statistics for node & browser javascript".

  — [npm simple-statistics](https://www.npmjs.com/package/simple-statistics); [GitHub](https://github.com/simple-statistics/simple-statistics) [verified]
- **jStat**: v1.9.6, last npm publish 2022-11-21, repo (MIT) pushed 2026-02-28, about 1.8k stars, unpacked size about 0.71 MB. — [npm jstat](https://www.npmjs.com/package/jstat); [GitHub jstat/jstat](https://github.com/jstat/jstat) [verified]
- **stdlib**:
  - `@stdlib/stats` v0.4.1 (modified 2026-06-05), unpacked size about 42.3 MB.
  - Monorepo stdlib-js/stdlib (Apache-2.0) pushed 2026-12-04, about 6k stars.
  - Per-function packages: `@stdlib/math-base-special-gammaln` v0.3.1 (2026-02-08) and `@stdlib/stats-base-dists-poisson-pmf` v0.2.3 (2026-02-08).

  — [npm @stdlib/stats](https://www.npmjs.com/package/@stdlib/stats); [npm gammaln](https://www.npmjs.com/package/@stdlib/math-base-special-gammaln); [npm poisson-pmf](https://www.npmjs.com/package/@stdlib/stats-base-dists-poisson-pmf); [GitHub stdlib-js/stdlib](https://github.com/stdlib-js/stdlib) [verified]
- **ml-logistic-regression** (mljs): v2.0.0, MIT, last modified 2022-05-09. The packages `ml-regression-logistic`, `ml-isotonic-regression` and `isotonic-regression` returned 404 on npm. — [npm ml-logistic-regression](https://www.npmjs.com/package/ml-logistic-regression) [verified]

### Inferences
- **Recommended minimal dependency set:**
  - `@stdlib/math-base-special-gammaln`, plus normal cdf/quantile from per-function `@stdlib/stats-base-dists-*` packages.
  - Or simple-statistics alone, if bundle size matters for the frontend.
  - Keep the model fitting dependency-free (hand-written Newton/Adam, as benchmarked above).
- **[derivation] Calibration options.**
  - (a) Platt/logistic: fit p' = σ(α + β·logit(p)) by Newton (two parameters, trivial).
  - (b) Isotonic via PAV: sort by p, pool adjacent violators with weighted means, interpolate stepwise. O(n) after sorting.
  - (c) For 1X2, multinomial calibration or Dirichlet/temperature scaling on log-probabilities.
  - Evaluate with ranked probability score (RPS) or log loss on a time-ordered holdout, and benchmark against de-margined Pinnacle closing odds from football-data.co.uk (PSCH/PSCD/PSCA).
- Calibration errors compound multiplicatively in accas (see A4), so per-leg calibration is the highest-leverage quality control for acca probabilities.

### Gaps
- Exact gzipped browser bundle sizes (e.g. from bundlephobia) were not measured. The figures above are npm unpacked sizes, which overstate shipped size for tree-shaken ESM.
- Not verified: whether simple-statistics v8 ships native ESM only, and its exact function list (e.g. `probit`, `cumulativeStdNormalProbability`).
