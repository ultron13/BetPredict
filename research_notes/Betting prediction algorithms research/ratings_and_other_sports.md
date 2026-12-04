# Team/Player Rating Systems and Sport-Specific Prediction Models (multi-sport, football primary)

Scope: exact update equations, parameters, empirical performance, and per-sport method choice, written for a JavaScript implementer. Analytics only; no staking advice. Research date: 2026-12-04.

Note on source access in this session: fivethirtyeight.com methodology URLs now 301-redirect to abcnews.com/politics, and web.archive.org was not fetchable from this environment. 538 constants were therefore taken from author-republished copies: Nate Silver's Goodreads blog mirror for NBA, and Neil Paine's Substack for NHL, where Paine republishes the 538 NHL model. ScienceDirect, De Gruyter full text and the VU repository returned 403, 405 or bot-block errors. Items marked **[unverified this session]** are standard in the literature but their exact constants were not re-read from a primary page here. They are listed under Gaps.

---

## 1. Elo for football (World Football Elo, 538 club Elo/SPI, Hvattum & Arntzen) and converting Elo to 1X2

### Takeaway
World Football Elo uses a standard logistic Elo with tournament-weighted K, a goal-difference multiplier G and +100 home advantage. It is a strong, simple baseline. Elo must be paired with an explicit draw model, such as an ordered logit on the rating difference, to produce 1X2 probabilities. Hvattum & Arntzen (2010) found Elo-based ordered-logit forecasts beat other rating-based benchmarks but were clearly worse than market odds.

### Cited Findings
- **World Football Elo update.** R_new = R_old + P, with P = K·G·(W − W_e), rounded to an integer. W = 1 / 0.5 / 0 for a win, draw or loss. — [Wikipedia: World Football Elo Ratings (reproduces eloratings.net method)](https://en.wikipedia.org/wiki/World_Football_Elo_Ratings)
- **Expected result.** W_e = 1 / (10^(−dr/400) + 1), where dr is the rating difference. dr = 0 gives 0.5, and dr = 120 gives about 0.666. — [Wikipedia: World Football Elo Ratings](https://en.wikipedia.org/wiki/World_Football_Elo_Ratings)
- **K by match type.**

  | Match type | K |
  |---|---|
  | World Cup finals | 60 |
  | Continental championships and intercontinental tournaments | 50 |
  | World Cup and continental qualifiers, major tournaments | 40 |
  | All other tournaments | 30 |
  | Friendlies | 20 |

  — [Wikipedia: World Football Elo Ratings](https://en.wikipedia.org/wiki/World_Football_Elo_Ratings)
- **Goal-difference index G.** G = 1 for a draw or a one-goal win, 1.5 for a two-goal win, and (11 + N)/8 for a win by N ≥ 3 goals. — [Wikipedia: World Football Elo Ratings](https://en.wikipedia.org/wiki/World_Football_Elo_Ratings)
- **Home advantage.** +100 points are added to the home team's dr inside W_e. — [Wikipedia: World Football Elo Ratings](https://en.wikipedia.org/wiki/World_Football_Elo_Ratings)
- **eloratings.net page itself.** The page is a JS shell; the method text is not served in static HTML. — [eloratings.net/about](https://www.eloratings.net/about)
- **Hvattum & Arntzen (2010), IJF 26(3):460–470.** The paper assesses Elo ratings from past results for predicting football matches, and compares Elo predictions against six benchmark methods using economic and statistical measures. — [EconPapers abstract](https://econpapers.repec.org/RePEc:eee:intfor:v:26:y::i:3:p:460-470); DOI 10.1016/j.ijforecast.2009.10.002 — [BibSonomy](https://www.bibsonomy.org/bibtex/a0ef8f0c642f671fd027607d2b69ac6a)
- **ELOb and ELOg.** Hvattum & Arntzen define two Elo variants: ELOb (basic) and ELOg (goal-difference-weighted K). Constantinou & Fenton use both as benchmarks. Later work reports that Hvattum & Arntzen judged Elo good at capturing strength but noticeably weaker than market odds. — [Constantinou & Fenton, accepted manuscript (QMUL)](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/10776/5/CONSTANTINOU%20Determing%20the%20Level%20of%20Ability%202012%20Accepted.pdf); [De Gruyter landing page](https://www.degruyterbrill.com/document/doi/10.1515/jqas-2012-0036/html)
- **Lasek, Szlávik & Bhulai (2013).** A version of Elo performed best among the ranking methods they compared for predicting international football results. Several methods beat the official FIFA ranking. — [Lasek et al. 2013 (PDF)](https://people.bath.ac.uk/man54/SAMBa/ITTs/ITT5/Resources%5CSyngenta%5Clasek_et_al_2013.pdf)

### Inferences
- **Implementation recipe for 1X2 (standard ordered-logit approach, consistent with Hvattum & Arntzen's design).**
  1. Compute x = R_home + HFA − R_away.
  2. Fit an ordered logit with two cutpoints, c1 < c2, on historical data:
     - P(away win) = σ(c1 − β·x)
     - P(draw) = σ(c2 − β·x) − σ(c1 − β·x)
     - P(home win) = 1 − σ(c2 − β·x)

     Here σ(z) = 1/(1 + e^(−z)).
  3. Refit β, c1 and c2 per league, or pool them with league intercepts. This produces draw probabilities that peak at x ≈ 0, which raw Elo W_e cannot do: W_e conflates draws as 0.5.
- **Simpler alternative: Davidson-style draw.** Use p_D = ν·sqrt(p_H·p_A)/(1 + ν·sqrt(p_H·p_A)) on Bradley-Terry strengths (see section 3).
- **Football goal-difference multiplier.** Use eloratings' G for internationals. For clubs, K ≈ 20 with the same G is a reasonable starting point, but tune K by minimising RPS or log loss on a holdout.

### Gaps
- **Hvattum & Arntzen exact specification.** The k0·(1+δ)^λ form of ELOg and its fitted k0, λ and ordered-logit coefficients could not be read: ScienceDirect and De Gruyter full text were blocked. **[unverified this session]**
- **538 club soccer SPI methodology.** SPI is an offensive/defensive rating feeding a Poisson match model with adjusted goals, shot-based xG and non-shot xG. It was not retrievable because fivethirtyeight.com redirects to ABC News and archive.org was blocked. **[unverified this session]**
- **Ordered probit (Koning 2000; Goddard 2005).**
  - Koning (2000, *The Statistician*) used an ordered probit on team strengths.
  - Goddard (2005, *IJF*) compared goals-based Poisson models with results-based ordered probit and found the two performed similarly, with hybrid specifications best.
  - These are recalled from the literature and were not fetched this session. **[unverified this session]**

---

## 2. Pi-ratings (Constantinou & Fenton 2013)

### Takeaway
Pi-ratings keep a separate home and away rating per team. They update from the discrepancy between expected and observed goal difference, with a log-diminishing error and a cross-venue learning rate γ. Defaults are λ = 0.035, γ = 0.7, b = 10 and c = 3. The authors report pi-ratings considerably outperform Elo (ELOb/ELOg) on EPL data. A review rates pi-ratings among the best goals-only models.

### Cited Findings
- **Paper.** Constantinou, A. C. & Fenton, N. E. (2013), "Determining the level of ability of football teams by dynamic ratings based on the relative discrepancies in scores between adversaries", *JQAS* 9(1):37–50, DOI 10.1515/jqas-2012-0036. — [De Gruyter](https://www.degruyterbrill.com/document/doi/10.1515/jqas-2012-0036/html); [CRAN piratings README](https://cran.r-project.org/web/packages/piratings/vignettes/README.html)
- **Default parameters.** λ = 0.035 is the learning rate for recent-match performance. γ = 0.7 is the learning rate for transferring home performance to the away rating and vice versa. b = 10 and c = 3. — [CRAN piratings README](https://cran.r-project.org/web/packages/piratings/vignettes/README.html); [piratings source (rdrr.io)](https://rdrr.io/cran/piratings/src/R/calculate_pi_ratings.R)
- **Update algorithm, from the reference R implementation.** — [piratings source (rdrr.io)](https://rdrr.io/cran/piratings/src/R/calculate_pi_ratings.R)
  1. Expected goal difference of a team against an average opponent: ĝ(R) = sign(R)·(b^(|R|/c) − 1).
  2. Match expectation: ĝ_D = ĝ(R_home,H) − ĝ(R_away,A).
  3. Error: e = |g_D − ĝ_D|, where g_D is the observed home−away goal difference.
  4. Weighted error: ψ(e) = c·log10(1 + e). The sign is positive for home and negative for away when the observed difference is greater than expected, and reversed otherwise.
  5. Home team: R_H,H ← R_H,H + λ·ψ_H(e), and R_H,A ← R_H,A + γ·λ·ψ_H(e).
  6. Away team: R_A,A ← R_A,A + λ·ψ_A(e), and R_A,H ← R_A,H + γ·λ·ψ_A(e).
- **Tuning.** The package's grid-search example on EPL data selects λ = 0.06 and γ = 0.6, so the defaults are not universally optimal. — [CRAN piratings reference manual](https://cran.r-project.org/web/packages/piratings/refman/piratings.html)
- **Performance claim.** Pi-ratings "outperform considerably" Elo, and are described in a review as among the best-performing models on goals-only datasets. — [Constantinou & Fenton accepted manuscript](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/10776/5/CONSTANTINOU%20Determing%20the%20Level%20of%20Ability%202012%20Accepted.pdf); [Forecasting football matches by predicting match statistics (arXiv 2001.09097)](https://ar5iv.arxiv.org/html/2001.09097)

### Inferences
- **Turning pi-ratings into 1X2 probabilities.** Pi-ratings output an expected goal difference, not probabilities. The usual approach is to bin ĝ_D, or fit an ordered logit or probit on it, mapping to H/D/A exactly as in section 1.
- **Calibration.** Fit λ and γ by minimising RPS on rolling holdouts per league.
- **Initialisation.** Ratings start at 0. Burn in about one season before trusting outputs.

### Gaps
- Exact RPS and profitability figures from the 2013 paper could not be extracted: the PDF fetch returned empty and the publisher page was blocked.

---

## 3. Glicko-2, TrueSkill, Bradley-Terry / Davidson, ordered probit: when uncertainty helps

### Takeaway
Glicko-2 adds a rating deviation (RD, φ) and volatility (σ). It helps most with sparse or irregular schedules, new teams and player-level models such as tennis. Glickman recommends at least 10–15 games per rating period and τ ∈ [0.3, 1.2]. For weekly team leagues, plain Elo with sensible K and season regression is usually comparable. Uncertainty mainly helps cold-start and promoted or relegated teams.

### Cited Findings (Glicko-2, verbatim algorithm from Glickman's paper)
All items in this subsection are from [Glickman, "Example of the Glicko-2 system" (2022 rev.)](http://www.glicko.net/glicko/glicko2.pdf).

- **Defaults.** Unrated players start at r = 1500, RD = 350 and σ = 0.06; σ is application-dependent. τ is reasonably between 0.3 and 1.2, and can be as small as 0.2 if improbable results are expected.
- **Rating period.** Games within a period are treated as simultaneous. The system works best with an average of at least 10–15 games per player per period.
- **Step 2: convert to the Glicko-2 scale.** μ = (r − 1500)/173.7178 and φ = RD/173.7178.
- **Step 3: compute v.**
  - g(φ) = 1/sqrt(1 + 3φ²/π²)
  - E(μ, μ_j, φ_j) = 1/(1 + exp(−g(φ_j)(μ − μ_j)))
  - v = [Σ_j g(φ_j)²·E·(1 − E)]^(−1)
- **Step 4: compute Δ.** Δ = v·Σ_j g(φ_j)(s_j − E).
- **Step 5: new volatility σ′ (Illinois algorithm).**
  1. Let a = ln σ² and define f(x) = e^x(Δ² − φ² − v − e^x)/(2(φ² + v + e^x)²) − (x − a)/τ². Use ε = 1e-6.
  2. Set A = a. If Δ² > φ² + v, set B = ln(Δ² − φ² − v). Otherwise set k = 1, increase k while f(a − kτ) < 0, then set B = a − kτ.
  3. While |B − A| > ε:
     - C = A + (A − B)·f_A/(f_B − f_A)
     - If f_C·f_B ≤ 0, set A ← B and f_A ← f_B; otherwise set f_A ← f_A/2.
     - Set B ← C and f_B ← f_C.
  4. σ′ = e^(A/2).
- **Convergence.** The median is 5 iterations and the maximum 19 in 10,000 simulations.
- **Steps 6–8: update and convert back.**
  - φ* = sqrt(φ² + σ′²)
  - φ′ = 1/sqrt(1/φ*² + 1/v)
  - μ′ = μ + φ′²·Σ g(φ_j)(s_j − E)
  - r′ = 173.7178·μ′ + 1500 and RD′ = 173.7178·φ′
  - A player with no games in the period gets only φ′ = sqrt(φ² + σ²).
- **Test vector for unit tests.**
  - Inputs: a player rated 1500 with RD 200 and σ 0.06, τ = 0.5. Opponents are 1400/30 (won), 1550/100 (lost) and 1700/300 (lost).
  - Outputs: r′ = 1464.06, RD′ = 151.52, σ′ = 0.05999. Intermediate values are v = 1.7785 and Δ = −0.4834.

### Inferences
- **When uncertainty helps.**
  - New teams, promoted teams and international sides that play rarely benefit from a high RD: larger early updates and wider prediction intervals.
  - Leagues with dense schedules and stable rosters gain little.
  - Glicko-2 needs batched rating periods, such as a matchweek for football. Per-game Elo-style updates violate its design assumption.
  - Draws enter as s = 0.5, as in Elo, so Glicko-2 still needs a separate draw model for 1X2.
- **Bradley-Terry.** P(i beats j) = π_i/(π_i + π_j). With π = 10^(R/400), this is algebraically identical to Elo's W_e.
- **Davidson (1970) ties extension.**
  - P(i wins) = π_i/(π_i + π_j + ν·sqrt(π_i·π_j))
  - P(tie) = ν·sqrt(π_i·π_j)/(π_i + π_j + ν·sqrt(π_i·π_j))
  - ν ≥ 0 is fit from the league draw rate.
  - These are standard textbook formulas, not fetched this session.
- **TrueSkill (Herbrich, Minka & Graepel, NIPS 2006).** Uses a Gaussian skill N(μ, σ²) with performance noise β and a draw margin ε. It is designed for multi-player and team games. For two-team sports it behaves like Glicko with an explicit draw probability, which is a natural fit for football draws. Formulas were not re-read this session.

### Gaps
- **TrueSkill and Davidson equations.** TrueSkill's v/w truncated-Gaussian update functions and default parameters (μ0 = 25, σ0 = 25/3, β = σ0/2, τ = σ0/100) were not fetched from the Microsoft paper. **[unverified this session]** The Davidson model citation was likewise not fetched.
- **Comparative evidence.** No head-to-head study comparing Glicko-2 and Elo predictive performance in team sports was retrieved this session.

---

## 4. Basketball (538 NBA Elo, MOV multiplier, spread to win probability, totals)

### Takeaway
538 NBA Elo uses K = 20, home court = 100 Elo (about 3.5 points), and season carryover of 75% of the prior rating plus 25% of 1505. Expansion teams start at 1300. The update is scaled by a margin-of-victory multiplier with an autocorrelation correction, shrinking with the winner's pre-game Elo edge. Roughly 28 Elo points equal 1 point of spread.

### Cited Findings
- **Core constants.**
  - K = 20 ("optimal K for the NBA").
  - Home-court advantage = 100 Elo ≈ 3.5 points.
  - Carryover: R_new_season = 0.75·R_end + 0.25·1505.
  - Example: Miami 1754 → 0.75·1754 + 0.25·1505 ≈ 1692.
  - 1505 is used instead of 1500 to offset expansion dilution.
  - Expansion teams start at 1300; predecessor-league teams keep their ratings.

  — [Nate Silver, "How We Calculate NBA Elo Ratings" (author mirror of 538 article)](https://www.goodreads.com/author_blog_posts/8399806-how-we-calculate-nba-elo-ratings?tab=author)
- **MOV multiplier concept.** The multiplier is based on the final score, divided by the projected margin conditional on winning, with diminishing returns. — [538 NBA Elo (author mirror)](https://www.goodreads.com/author_blog_posts/8399806-how-we-calculate-nba-elo-ratings?tab=author)
- **MOV multiplier formula, as published for 538's basketball models.**
  - MOVmult = (MOV + 3)^0.8 / (7.5 + 0.006·EloDiff_winner), where EloDiff_winner is the winner's pre-game Elo minus the loser's, including home court.
  - Shift = K·MOVmult·(S − p).
  - This exact form appears on 538's WNBA methodology. It was also confirmed for NBA by a secondary re-implementation; 538's NBA page text was not retrievable.

  — [538 "How Our WNBA Predictions Work" (author mirror)](https://www.goodreads.com/author_blog_posts/21295138-how-our-wnba-predictions-work?tab=book); [nicidob, "FiveThirtyEight's Elo Ratings and Logistic Regression"](https://nicidob.github.io/nba_elo); [luke-lite, how to build an NBA Elo](https://luke-lite.github.io/blog/how-to-build-an-NBA-Elo-rating-system)
- **Win probability.** p = 1/(10^(−EloDiff/400) + 1), the standard Elo logistic used across 538 models. — [Neil Paine NHL methodology (same functional form)](https://neilpaine.substack.com/p/how-my-nhl-elo-ratings-and-forecast)
- **Research on MOV-relative-to-expectation ratings.** Recent work shows that using margin of victory relative to expectation improves skill ratings over win/loss-only Elo. — [arXiv 2506.00348](https://arxiv.org/abs/2506.00348)

### Inferences
- **Spread.** Spread ≈ EloDiff/28 points, derived from 100 Elo ≈ 3.5 points.
- **Spread to win probability.** Model the final margin M ~ N(spread, σ²) and compute P(win) = Φ(spread/σ). Calibrate σ empirically on your own data with σ ≈ 11–13 as the prior; the 11–13 range comes from the brief and was not verified this session (see Gaps).
- **Totals.** Elo carries no total information. Use team offensive and defensive efficiency per 100 possessions × projected pace. Model the total as approximately normal with an empirically fitted σ.

### Gaps
- **NBA margin σ.** The exact NBA margin standard deviation (commonly quoted as 11–13 points) was not confirmed from a primary source this session.
- **Totals.** Totals modelling was not researched from primary sources.
- **Later 538 NBA models.** 538's later RAPTOR/CARM-Elo player-based NBA model details were not retrieved.

---

## 5. Tennis (Markov serve/return models, surface Elo, Kovalchik 2016)

### Takeaway
In Kovalchik's (2016, *JQAS*) comparison of 11 pre-match ATP models on 2014 matches, the bookmaker consensus was best overall. Among history-based methods, Elo, specifically 538's variant, performed best. Point-based hierarchical Markov models (Barnett & Clarke; Klaassen & Magnus) underperformed Elo for pre-match win prediction, but they remain the tool for in-play, set and game markets.

### Cited Findings
- **Paper.** Kovalchik, S. (2016), "Searching for the GOAT of tennis win prediction", *JQAS* 12(3):127–138. The abstract highlights the performance gap by player ranking and the simplicity of Elo's information as directions for development. — [EconPapers](https://econpapers.repec.org/RePEc:bpj:jqsprt:v:12:y:2016:i:3:p:127-138:n:1); [VU repository record](https://vuir.vu.edu.au/34652/)
- **Model ranking.** The market-based Bookmaker Consensus Model performed best overall, while Elo was most effective among methods using only historical data. — [arXiv 2502.01613 (summary of Kovalchik)](https://arxiv.org/html/2502.01613)
- **Strength of 538's tennis Elo.** The FiveThirtyEight tennis Elo variant was described as outperforming ten other published tennis models in Kovalchik's review. — [Gaussian Process Priors for Dynamic Paired Comparison Modelling (arXiv 1902.07378)](https://ar5iv.labs.arxiv.org/html/1902.07378)

### Inferences
- **Recommended pre-match tennis model.** Use Elo with a decaying K. The widely cited 538 form is K_i = 250/(m_i + 5)^0.4, where m_i is the player's career matches. Blend overall and surface-specific Elo.
- **Recommended in-play and derivative markets.** Use the Barnett–Clarke hierarchy. Estimate each player's point-on-serve probability as f_i = a_i − (b_j − c), where a is serve points won, b is return points won and c is the tour average. Then compute:
  - Game win from serve-point probability p: P_game = p⁴(1 + 4q + 10q²) + 20p³q³·p²/(1 − 2pq), where q = 1 − p.
  - Then tiebreak, set and match by recursion.
- These formulas are standard but were not re-fetched this session. **[unverified this session]**

### Gaps
- **Kovalchik's numbers.** Exact accuracy and log-loss values per model could not be retrieved: De Gruyter returned 405 and VU was bot-blocked.
- **538 K formula and surface blending.** The 538 tennis K formula and the surface-blending weights are recalled, not fetched. **[unverified this session]**
- **Primary Markov papers.** Barnett & Clarke (2005, *IMA J. Mgmt Math*) and Klaassen & Magnus (2003, *EJOR*) primary texts were not fetched.

---

## 6. Ice hockey (Elo with MOV, OT/SO handling, Poisson goals)

### Takeaway
The 538/Neil Paine NHL Elo uses K = 6, +50 home ice, and a log MOV multiplier with autocorrelation correction. Playoff Elo differences are multiplied by 1.25 and carryover is 70/30 toward 1505. OT and shootout wins are treated like one-goal wins. 1X2 (60-minute) prices need a separate P(OT) model; Paine gives a logistic in EloDiff and Poisson goal simulation.

### Cited Findings
All items in this subsection are from [Neil Paine, "How my NHL Elo ratings and forecast work"](https://neilpaine.substack.com/p/how-my-nhl-elo-ratings-and-forecast).

- **Win probability.** P(A) = 1/(10^(−EloDiff/400) + 1). EloDiff includes +50 for home ice; there is no adjustment at neutral sites.
- **Playoffs.** EloDiff is multiplied by 1.25 in playoff games.
- **Update.**
  - K = 6.
  - MOVmult = 0.6686·ln(MOV) + 0.8048.
  - Autocorrelation adjustment = 2.05/(WinnerEloDiff·0.001 + 2.05).
  - Shift = K·MOVmult·autocorr·(S − p). The winner gains the shift and the loser loses the same amount.
- **Season carryover.** R = 0.7·R_prev + 0.3·1505. Salary-cap-era expansion teams start at 1490 (1380 in 1917–18).
- **OT and shootouts.**
  - Treated the same as a one-goal regulation win for rating purposes.
  - P(OT) = 1/(1 + e^(−(−1.1320032 − 0.0009822·EloDiff))).
  - About 49% of OT games since 2005–06 went to a shootout.
- **Goal simulation.** Base goals = 2.8411351 + 0.0042408·EloDiff, with goals drawn from a Poisson around that base. Overtime games end with a one-goal margin.
- **Earlier 538 beta.** An earlier beta accounted for regulation, OT and SO in the ratings themselves. The final model uses a MOV multiplier and +50 home ice. — [538 NHL forecast launch (search snippet)](https://fivethirtyeight.com/features/what-our-new-nhl-forecast-says-about-this-season)

### Inferences
- **Three-way (60-minute) prices.**
  - P(draw at 60) = P(OT).
  - P(home regulation win) = P(home) − P(OT)·P(home wins OT/SO).
  - Use about 0.5 + a small edge for the OT/SO winner; shootouts are near coin-flips.
- **Moneyline.** Moneyline (including OT) equals the Elo P(win) directly.
- **Alternative.** Fit an independent or bivariate Poisson on goals with team attack and defence for totals and puck-line markets.

### Gaps
- **Goaltender adjustment.** The starting goaltender adjustment is not in Paine's article.
- **Primary goal-model literature.** Primary academic NHL Poisson papers were not fetched.

---

## 7. NFL, baseball, cricket, handball, rugby

### Takeaway
538 NFL and MLB Elo are the reference implementations, but their methodology pages were unreachable this session; constants below are flagged unverified. For cricket, handball and rugby, no primary methodology was retrieved this session. Generic Elo with MOV multiplier plus sport-specific margin distributions is the defensible default.

### Cited Findings
- **Repository.** 538 published its NFL, NBA, NHL, MLB and soccer forecast data and methodologies. — [538 methodology URL list (search result)](https://fivethirtyeight.com/methodology/how-our-nfl-predictions-work); [datahub 538 NHL forecasts dataset](https://datahub.io/@rufuspollock/example-fivethirtyeight/nhl-forecasts)
- **Same functional template.** 538's WNBA, NHL and NBA models share the template shift = K × MOV multiplier × (S − p) with an autocorrelation term in the multiplier. — [538 WNBA methodology (author mirror)](https://www.goodreads.com/author_blog_posts/21295138-how-our-wnba-predictions-work?tab=book); [Neil Paine NHL](https://neilpaine.substack.com/p/how-my-nhl-elo-ratings-and-forecast)

### Inferences
- **NFL.** Use the same template as other 538 models. Commonly cited 538 NFL constants are:
  - K = 20, HFA ≈ 48–65 Elo.
  - MOVmult = ln(|PD| + 1)·2.2/(WinnerEloDiff·0.001 + 2.2).
  - Point spread ≈ EloDiff/25.
  - Preseason regression of 1/3 toward 1505 (later blended with a market-wins prior).
  - QB adjustment from a QB VALUE rating.
  - All of these are **[unverified this session]**.
- **Baseball.**
  - Log5: P(A beats B) = (p_A − p_A·p_B)/(p_A + p_B − 2·p_A·p_B), on season win percentages.
  - 538's MLB Elo adds a starting-pitcher adjustment based on a rolling game score. **[unverified this session]**
- **Cricket.** Pre-match: Elo or Bradley-Terry with toss and venue effects. In-play T20 and ODI: resource-based models (DLS resource percentages) or logistic and GBM models on runs required, balls left and wickets in hand. No primary sources were retrieved this session.
- **Handball and rugby.** Elo with a MOV multiplier and a normal margin model, as in basketball. Rugby draws are rare, so use a Davidson ν or ordered model only if the draw rate warrants it.

### Gaps
- **Unreachable methodology pages.** All 538 NFL and MLB constants, and the cricket, handball and rugby methodology, need verification from primary sources. fivethirtyeight.com now redirects to ABC News; try archive.org from an unrestricted network, or 538's GitHub data repo READMEs.

---

## 8. Season-start regression, cold start, cross-league comparison, head-to-head and form

### Takeaway
Regression toward the mean between seasons is standard. Published values are about 25% (NBA) and 30% (NHL) toward 1505. New teams start below average (1300 NBA, 1490 NHL salary-cap era). I found no rigorous evidence that head-to-head records add predictive value beyond ratings; only industry commentary.

### Cited Findings
- **NBA.** 25% reversion to 1505; expansion teams start at 1300. — [538 NBA Elo (author mirror)](https://www.goodreads.com/author_blog_posts/8399806-how-we-calculate-nba-elo-ratings?tab=author)
- **NHL.** 30% reversion to 1505; expansion teams start at 1490. — [Neil Paine NHL](https://neilpaine.substack.com/p/how-my-nhl-elo-ratings-and-forecast)
- **Glicko cold start.** RD = 350 for unrated entrants, and RD inflates during inactivity via φ′ = sqrt(φ² + σ²). — [Glickman Glicko-2 PDF](http://www.glicko.net/glicko/glicko2.pdf)
- **Head-to-head: industry commentary only.** A H2H aggregate mixes very different games. Recent meetings with similar personnel may carry information; older results need far more caution. This is not peer-reviewed. — [11v11 commentary](https://www.11v11.com/how-historical-head-to-head-trends-impact-modern-football-pricing/); [Matchstat commentary](https://matchstat.com/predictions-tips/do-head-to-head-records-really-predict-match-outcomes-a-deep-dive-into-the-data/)
- **Cross-league comparison.** Alternative international ranking measures have been compared for predictive power; this is relevant to cross-confederation comparison. — [arXiv 2405.10247](https://arxiv.org/html/2405.10247v3)

### Inferences
- **H2H.** Treat H2H as a candidate feature to be tested on holdout, not a default input. Ratings already encode the information, and small H2H samples add noise.
- **Form.** Recent form is already captured by the rating's recency weighting (K, or λ in pi-ratings). An explicit "last-N" form feature is likely redundant unless tested.
- **Cross-league football.** Run a single global Elo pool, connected through European and continental club competitions, so ratings share one scale. Seed promoted teams near the relegated teams' average, and give them a high Glicko RD or a temporarily elevated K.

### Gaps
- **H2H evidence.** No peer-reviewed study quantifying H2H's incremental value over ratings was found in this session.
- **Form windows.** No primary source on optimal form-window length was retrieved.
