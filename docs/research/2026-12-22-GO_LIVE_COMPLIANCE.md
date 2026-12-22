# Go-live compliance: what BetPredict needs before it goes live
_Researched 2026-12-22 · question: what does BetPredict legally and practically need before it goes live, and which of those can be built in code now?_

> **This is research to inform the owner and their lawyer. It is not legal advice.** It
> gathers what the primary sources say (or where they could not be read) so that a lawyer
> can give advice faster. Every claim that can change is dated "as of 2026-12-22". Where a
> lawyer's answer is needed, the item says so.

**How to read the source marks.** This session could reach only two outside hosts
(`www.bettingexpert.com`, `developer.apple.com`). Every other host was refused by the
session's network (gov.za, pmg.org.za, acts.co.za, inforegulator.org.za, ngb.org.za,
asa.org.uk, gamblingcommission.gov.uk, eur-lex.europa.eu, ico.org.uk, the-odds-api.com,
football-data.org, thesportsdb.com, openligadb.de, sportsmole.co.uk, sportskeeda.com,
statarea.com, soccervital.com and others). So each claim carries one mark:

| Mark | Meaning |
|---|---|
| **[read]** | the primary page was downloaded and read in this session |
| **[search]** | the primary page (the owner's own site) was found by web search; its wording was seen only as the search tool's extract, not read in full. Good enough to plan with; a lawyer should read the page itself |
| **[code]** | from BetPredict's own code or docs |
| **[unverified]** | no primary source was read; says which source would settle it |

To verify the [search] items, allow those hosts in the session's network settings, or read the
links directly.

## Answer

1. **South Africa (first market).** A site that only publishes tips and odds and takes no
   stakes is very likely not itself a "gambling activity" needing a licence under the National
   Gambling Act 2004: a bet is placed when a player *stakes money … with a bookmaker* (s 4)
   **[search]**. The real exposure is **advertising and promotion**: s 15 restricts advertising
   or promoting gambling that is unlawful, misleading or directed at minors **[search]**,
   the National Gambling Board's position (Feb 2026) is that interactive/remote gambling is
   unlawful unless national law authorises it **[search]**, and the Western Cape Act is reported
   to bar advertising gambling not covered by a provincial licence **[search, secondary]**.
   BetPredict today shows **named UK and US bookmakers' prices** (The Odds API regions `uk` and
   `us,uk`, best-price column with the bookmaker's name, `src/components/value.jsx`) **[code]**.
   None of those is licensed in a South African province, as far as this research can tell.
   That, and any future affiliate link, is the main question for the lawyer.
2. **POPIA applies now** (accounts, betting history, IP addresses in logs): register an
   Information Officer, publish a privacy notice with the s 18 contents, a PAIA manual, a
   cross-border-transfer basis (data is in the US: Redis Cloud and Vercel `iad1`), retention
   periods, and a way to handle access/correction/deletion requests **[search, code]**.
3. **Two scraped sources forbid what BetPredict does with them**: bettingexpert's terms say
   "All scraping of content published on bettingexpert is prohibited" (§12) **[read]**, and
   SoccerVital's terms forbid reproducing "any portion of the Service" (recorded in the code on
   2026-12-08, when the owner accepted it for personal use) **[code]**. SportsMole's terms limit
   use to "personal, private, and non-commercial purposes" and need written consent for
   republishing **[search]**. A public launch changes "personal use" into commercial
   republication. These need a licence, written permission, or removal before go-live.
4. **EU AI Act Art. 50** has applied since 2 August 2026 **[search]**. Whether match tips are
   "matters of public interest" is doubtful, but BetPredict already labels AI summaries
   ("AI summary · model") **[code]**; keep that and say it in the terms. Low cost, low risk.
5. **Cookie consent**: everything BetPredict stores in the browser today is first-party and
   serves a function the user asked for (session, self-exclusion, age confirmation, theme,
   saved slips). No analytics, ads or third-party scripts were found **[code]**. On the
   strictly-necessary / preference exemptions this likely needs **a cookie notice, not a
   consent banner** **[search, inference]**. Adding analytics or affiliate tracking later would
   change that.
6. **UK, EU, US** are next-market questions, not go-live blockers for South Africa:
   geo-block or label them until the lawyer has looked. The UK CAP Code would apply to
   BetPredict's pages once they carry affiliate links (ASA treats affiliate content as
   marketing) **[search]**; the US is state by state, with affiliate licensing or registration
   in states such as New Jersey **[search]**.

Main caveat: most legal sources could only be seen through search extracts. Nothing here
replaces a South African gambling and privacy lawyer reading the Act, the provincial Acts and
the ARB Gambling Code against BetPredict's actual pages.

## What BetPredict has today (from the code, as of 2026-12-22)

| Area | What exists | Where |
|---|---|---|
| Age | self-declared 18+ gate before any content; "I am under 18" refuses and links Gambling Therapy; stored in `localStorage` `bp.age18` | `src/components/AgeGate.jsx` |
| Responsible gambling | page with what BetPredict is/is not, control tips, warning signs, helplines (SA NRGP 0800 006 008, GamCare, GAMSTOP, 1-800-GAMBLER, Australia, Gambling Therapy, GA); footer "18+" and RG link on every page | `src/pages/ResponsibleGambling.jsx`, `src/App.jsx` footer |
| Self-exclusion | account breaks, carried to the device by an `HttpOnly` cookie `bp_break`, survive account deletion as an email hash until the break ends | `server/auth.mjs`, `docs/SECURITY.md` |
| Accounts | email + password (scrypt), optional TOTP; session cookie `bp_session` (`HttpOnly; SameSite=Lax; Secure`, 30 days) | `server/auth.mjs` |
| Data-subject rights | **delete account** exists (`DELETE /api/auth/me`, password-confirmed). **No data export**, no correction flow beyond the account screens | `server/auth.mjs` |
| Hosting | Vercel functions in `iad1` (US East); Redis Cloud free plan, region `iad1`; daily backups to Vercel Blob | `docs/VERCEL_DATABASE.md`, `docs/VERCEL_ARCHITECTURE.md` |
| Logs | JSON lines with client IP on `auth_failed`; stdout only (Vercel retention); "30–90 days is typical" noted, no store chosen | `docs/SECURITY.md` |
| AI | "AI summary · <model>" label on tickets; assistant disclaimer "AI answers … can be wrong, cannot guarantee any result" | `src/pages/Accumulators.jsx`, `src/components/AssistantPanel.jsx` |
| Source attribution | OpenLigaDB ODbL line on Sources page; other sources named in text on Sources page; **no football-data.org attribution line** of the kind its terms ask for | `src/pages/Sources.jsx` |
| Legal pages | **none**: no terms of use, privacy notice, cookie notice, PAIA manual, imprint/contact | `src/pages/` |
| Bookmakers shown | best price per outcome with the bookmaker's name, from The Odds API regions `uk` (football) and `us,uk` (default) | `src/components/value.jsx`, `scripts/lib/odds-api.mjs` |

## Findings

### 1. South Africa

#### 1a. Is a tips/predictions site regulated as gambling?

- **Section 4, the operative test.** A person places or accepts a bet or wager when, "being a
  player, stakes money or anything of value on a fixed-odds bet, or an open bet, with a
  bookmaker on any contingency" (as of 2026-12-22). BetPredict takes no stakes and is not a
  bookmaker, so on this wording it does not itself conduct betting. **[search]**
  [NGA s 4, acts.co.za](https://api.acts.co.za/national-gambling-act-2004/4__bets_and_wagers.php);
  full Act: [gov.za a7-04.pdf](https://www.gov.za/sites/default/files/gcis_document/201409/a7-04.pdf)
- **Section 8 (unlicensed gambling unlawful)** and the definitions in **section 1** were not
  read. **[unverified]**: the lawyer should check whether any provincial Act treats "providing
  information to facilitate betting" or "inducing" bets as an offence; that is the provision
  most likely to matter if BetPredict links to bookmakers.
- **Online gambling remains unlawful nationally except as authorised.** The National Gambling
  Board said in February 2026 that "interactive and remote gambling activities remain unlawful
  in South Africa, except where explicitly authorised by national legislation". Provincially
  licensed online *sports betting* operates in practice; lawyers disagree with the NGB's wider
  reading. **[search]** [NGB media release, Feb 2026](https://www.ngb.org.za/wp-content/uploads/2026/02/Media-Release_RGS.pdf);
  practice note: [Chambers Gaming Law 2025, South Africa](https://practiceguides.chambers.com/practice-guides/gaming-law-2025/south-africa) (secondary).
- **Pending law (as of 2026-12-22).** The National Gambling Amendment Bill (B27B-2018) and the
  Remote Gambling Bill (B11-2024, private member's bill) are both in Parliament without final
  passage; a 2026 consultation draft from an MK Party MP proposes banning gambling advertising,
  sponsorship and free bets. None is law. **[search]** [B11-2024 text, pmg.org.za](https://pmg.org.za/files/B11-2024_Remote_Gambling.pdf);
  status from [acts.co.za news, June 2026](https://acts.co.za/news/blog/2026/06/key-bills-parliamentary-limbo) and
  [iGaming Business](https://igamingbusiness.com/legal-compliance/south-africa-bill-ban-gambling-advertising/) (secondary). Re-check Parliament's bill tracker before go-live.

#### 1b. Advertising, affiliates and showing bookmakers

- **NGA s 15** restricts advertising or promoting gambling; the NGB summarises it as barring
  advertising "that is misleading, unlawful or directed at minors", and s 15(4) lets the
  Minister set the form of advertising by regulation. **[search]**
  [NGA s 15, acts.co.za](https://source.acts.co.za/national-gambling-act-2004/15__restrictions_on_advertising_and_promotion_of_gambling_activities_and_granting_of_discounts.php);
  [NGB statement on gambling advertising, Dec 2025](https://www.ngb.org.za/wp-content/uploads/2025/12/NGB-Statement-Gambling-Advertising.pdf).
  The NGB's late-2025 statements also target "promotions belonging to operators not licensed
  within your province" and campaigns run by influencers or ambassadors. **[search]**
- **Western Cape.** The Western Cape Gambling and Racing Act is reported to bar advertising
  gambling in the province unless a licence covers that activity; the Board said it had
  approved influencers as affiliates of licence holders, and approved the affiliate agreement.
  **[search; secondary report quoting the Act]** [Daily Maverick, 2024-10-23](https://www.dailymaverick.co.za/article/2024-10-23-xenophobic-social-media-account-that-directs-traffic-to-gambling-platform-raises-questions-about-advertising.md);
  Act: [consolidated WCGR Act](https://www.westerncape.gov.za/provincial-treasury/files/atoms/files/Consolidated%20WCGR%20Act%2002122020%20%28003%29.pdf) (not read).
  **Gauteng** Gambling Board rules were not found. **[unverified]**
- **ARB Gambling Code (Advertising Regulatory Board), version v2026-02.** Gambling ads,
  including web pages, must carry a warning about addictive and compulsive gambling with "at a
  minimum" the **name, toll-free number and slogan of the National Responsible Gambling
  Programme**, in a font at least as large as the body text, and a reference that only persons
  18 or older may lawfully gamble; ads must not target minors, show people who are or appear
  under 18 gambling, imply winning is probable, present gambling as a way to recover losses or
  to financial security, or portray illegal (including illegal online) gambling. Proposed
  amendments closed for comment on 28 Feb 2026. **[search]**
  [ARB Appendix Gambling v2026-02](https://arb.org.za/code-file-downloads/Appendix_Gambling_v2026-02.pdf);
  older [gambling appendix](https://www.arb.org.za/assets/gambling-appendix.pdf).
  Whether the ARB Code reaches a tipster site's editorial pages is **[unverified]**; it clearly
  reaches affiliate advertising for licensees.
- **What this means for BetPredict (inference for the lawyer).** Showing the *names and prices*
  of bookmakers that are not licensed in any SA province could be read as "promoting" them,
  even without a link. Options: show only SA-licensed bookmakers to SA visitors (The Odds API
  has no `za` region as far as this research knows **[unverified]**, so that may mean another
  feed), hide bookmaker names and show only the consensus/fair price, or get the lawyer's view
  that price comparison without links is not promotion. Any affiliate link must go only to
  provincially licensed operators, under an affiliate agreement the province may need to
  approve.

#### 1c. Minimum age and responsible-gambling messaging

- **Age 18.** The ARB Code requires the "only persons of the age of eighteen years or older may
  lawfully participate" reference **[search]**; the NGA's minors provisions were not read
  **[unverified]**. BetPredict's gate and footer already say 18+ **[code]**.
- **NRGP slogan and number.** BetPredict shows the NRGP name and 0800 006 008 on the RG page
  **[code]**, but **not the slogan** and not on the footer of every page. The slogan's current
  wording was not confirmed by a primary source (the commonly quoted "Winners know when to
  stop" was not found in any primary source in this session) **[unverified]**: confirm with
  the SA Responsible Gambling Foundation / NRGP ([responsiblegambling.org.za](https://responsiblegambling.org.za), not reachable here).
- **Age verification beyond self-declaration.** No primary source read here requires a
  non-gambling information site to verify age. **[unverified]** Licensed operators verify at
  account opening; a tips site normally relies on a gate. Lawyer's call (register item B-10).

#### 1d. POPIA (Protection of Personal Information Act 4 of 2013)

BetPredict is a "responsible party" processing: account email, password hash, TOTP secret,
self-exclusion state, saved and tracked bets (stakes, returns, P/L), assistant conversations,
IP addresses in logs **[code]**. Betting history is not "special personal information" under
s 26 as far as this research knows, but it is sensitive in practice (financial behaviour, a
self-exclusion flag hints at a gambling problem) **[inference]**.

- **Information Officer.** Every private body must register its Information Officer (by default
  the head of the body) with the Information Regulator under s 55; IOs take up duties only
  after registration; free, online through the eServices portal or BizPortal. A foreign-based
  person cannot be the IO; a South Africa-based deputy or representative is needed. **[search]**
  [Information Regulator, registration](https://inforegulator.org.za/portal/);
  [eServices portal](https://eservices.inforegulator.org.za/about/default.aspx);
  [Guidance Note on Information Officers, 2025](https://inforegulator.org.za/wp-content/uploads/2025/07/Guidance_Note_on_Information_Officers_.pdf) (not read in full).
- **PAIA manual.** Private bodies must publish a PAIA manual on their website; the Regulator
  publishes a template (May 2025 version). The old small-business exemption ran to
  31 Dec 2021; whether any exemption applies now is **[unverified]**.
  [Regulator's PAIA manual template, May 2025](https://inforegulator.org.za/wp-content/uploads/2025/08/PAIA-Manual-MAY-2025-English-Further-Updated-29-May-2025-10.docx) **[search]**.
- **Notice at collection (s 18).** The search did not return s 18's text. From the commonly
  cited structure **[unverified, check the Act]**, the notice tells the data subject: what is
  collected and from where; the responsible party's name and address; the purpose; whether
  supply is voluntary or mandatory and the consequences of refusing; any law requiring it;
  any intended transfer abroad and the protection there; the recipients; and the rights of
  access, correction, objection and complaint to the Regulator.
  Statute: [POPIA on gov.za](https://www.gov.za/documents/protection-personal-information-act) (not reachable).
- **Cross-border transfer (s 72).** A responsible party may not transfer personal information to
  a third party in a foreign country unless the recipient is bound by law, binding corporate
  rules or a binding agreement giving adequate protection, or another s 72 ground applies
  (consent among them). The Regulator has published no adequacy list; practice is a data
  transfer agreement; cloud storage abroad is treated as a transfer. **[search]**
  [POPIA s 72, acts.co.za](https://source.acts.co.za/protection-of-personal-information-act-2013/72__transfers_of_personal_info.php).
  BetPredict stores everything in the US (`iad1`) **[code]**: the lawyer should confirm that
  Vercel's and Redis Cloud's data processing terms are enough, and the privacy notice must say
  the data goes to the US.
- **Security compromises (s 22).** Must be notified to the Regulator and data subjects; the
  Regulator has a s 22 notification form/notice (22 Sep 2021). Timing and form **[unverified]**.
- **Retention (s 14).** Keep no longer than needed for the purpose. **[unverified wording]**
  BetPredict has TTLs for sessions (30 days) and self-exclusion hashes (end of break), but no
  stated period for accounts left unused, tracked bets, conversations, backups or logs **[code]**.
- **Data-subject requests (ss 23–25).** Access to and correction/deletion of personal
  information. **[unverified wording]** BetPredict has deletion; it needs an export (access)
  and a documented route for requests from people who cannot sign in.
- **Direct marketing (s 69).** Electronic direct marketing needs opt-in consent. Relevant only
  when email (B-12) starts. **[unverified]**

### 2. UK, EU, US and geo-blocking

#### 2a. United Kingdom

- **Licensing.** A betting intermediary licence is for a person "providing a service designed to
  facilitate the making or acceptance of bets between others" (betting exchanges). A
  long-standing industry reading is that the Commission does not treat affiliates as betting
  intermediaries unless they run gambling arrangements, and LCCP conditions do not bind
  unlicensed affiliates directly. **[search: Commission advice note; the affiliate reading is a
  2016 secondary article]** [Gambling Commission: betting intermediaries](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/page/is-the-operator-offering-betting-or-acting-as-a-betting-intermediary);
  [SBC News, 2016](https://sbcnews.co.uk/europe/uk/2016/12/13/david-clifton-licensing-expert-affiliates-operators-icos-firing-line/) (secondary).
- **CAP Code section 16 (gambling).** Rule 16.3.12: gambling ads must not be "of strong appeal"
  to under-18s (since October 2022); 16.3.5 allows ads for gambling on activities popular with
  young people if steps limit their appeal. Rule 16.3.14: nobody who is, or seems to be, under
  25 may play a significant role (relaxed only where a bet can be placed directly). The rules
  reach AI-generated characters. Section 16 covers betting tipster marketing. Non-broadcast
  media must not be used if more than 25 % of the audience is under 18. **[search]**
  [CAP Code section 16](https://www.asa.org.uk/type/non_broadcast/code_section/16.html);
  [ASA advice: featuring under-25s](https://www.asa.org.uk/advice-online/betting-and-gaming-featuring-under-25s.html).
- **When BetPredict's own pages become "marketing".** Genuinely editorial content is outside the
  ASA's remit, but content that promotes gambling services or carries commercial links is
  treated as marketing; for affiliate marketing the operator keeps primary responsibility and
  the affiliate content must be identifiable as advertising (rule 2.1); a comparison site's
  paid search ad was ruled to promote gambling (Smart Gravity). **[search]**
  [ASA remit statement: content marketing for gambling](https://asa.org.uk/news/remit-statement-content-marketing-for-gambling-products-online.html);
  [ASA "Gambling on your affiliates?"](https://asa.org.uk/news/gambling-on-your-affiliates.html).
  So: with no affiliate links, BetPredict's UK pages are likely editorial; with affiliate links
  they would need CAP section 16 compliance (no under-25s in a significant role, "18+",
  safer-gambling messaging as operators require, clear ad labelling).
- **UK GDPR / PECR.** UK GDPR mirrors the EU rules below. PECR reg 6 cookies: the ICO's
  storage-and-access guidance says the strictly-necessary exemption covers only what is
  essential to a service the user asked for, judged from the user's side; the Data (Use and
  Access) Act 2025 added exceptions including **appearance** ("maintaining a record of settings
  or preferences that such user has set", e.g. colour scheme or language) and **statistical
  purposes** (analytics, with conditions). **[search]**
  [ICO guidance on storage and access technologies](https://ico.org.uk/for-organisations/guide-to-pecr/cookies-and-similar-technologies/)
  (says it is under review; updated 29 April 2026 per a law-firm note).
- **UK Online Safety Act.** BetPredict has no public user-to-user content (conversations are
  private to the account) **[code]**, so it is probably out of scope. **[unverified]**

#### 2b. European Union

- **GDPR applies** to an operator outside the EU if it offers services to people in the EU
  (Art. 3(2)); then an EU representative is needed (Art. 27) unless processing is occasional,
  plus Art. 13 information, Arts. 15–21 rights (access, rectification, erasure, portability,
  objection), records of processing, and a Chapter V transfer basis for US hosting (the EU–US
  Data Privacy Framework if Vercel and Redis Cloud are certified, or SCCs). **[unverified in
  this session: EUR-Lex not reachable; standard text of Regulation (EU) 2016/679]**
- **ePrivacy Art. 5(3)** (cookies and localStorage alike): consent unless the storage is
  strictly necessary for a service the user explicitly requested. The EDPB's Guidelines 2/2023
  v2.0 (7 Oct 2024) confirm the technical scope covers any storage on the device, not only
  cookies. The Article 29 Working Party's Opinion 04/2012 (WP194): exemption is judged by
  purpose, each purpose of a multi-purpose item must qualify, first-party session items are
  more likely exempt, and "user interface customisation" items are among those likely exempt;
  analytics and ad cookies are not. **[search]**
  [EDPB Guidelines 2/2023 v2](https://edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf);
  [WP194](https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf) (the English file was not opened).
- **Gambling** is national in the EU (no harmonised licence); several member states block
  unlicensed operators and restrict affiliates. **[unverified]** Country-by-country review
  before marketing in any EU state.

#### 2c. United States

- Sports betting is legal state by state; states regulate operators' advertising and often
  their **marketing affiliates**: New Jersey requires platform providers to certify due
  diligence on affiliates (DGE letter, 9 Sep 2024) and, per a secondary summary, whether an
  affiliate needs a licence or only vendor registration depends on how it is paid; Colorado
  extends exclusion-list and underage-targeting rules to marketing affiliates and requires
  "Gambling problem? Call or TEXT 1-800-GAMBLER". **[search]**
  [NJ DGE affiliate due-diligence letter](https://www.nj.gov/oag/ge/docs/Forms/AffiliateDueDiligenceLetter.pdf);
  [Colorado sports betting rules](https://sbg.colorado.gov/sports-betting-rules-and-regulations).
- Free picks with no affiliate links are generally treated as publishing; paid picks and
  affiliate revenue bring state rules into play. **[unverified]**: no primary source found.
- bettingexpert itself tells US visitors they "may use this site for information purposes
  only" **[read]**, a common pattern worth copying.
- **Sweepstakes or prize contests** (e.g. a free tipping competition with prizes) are a separate
  regulated area in many states and under Apple's rules (below). Avoid until reviewed.

#### 2d. Geo-blocking practice

- Practice: information sites usually stay open worldwide but **switch off affiliate links,
  operator names or offers by country**, while licensed operators geo-block hard. Apple requires
  real-money gaming apps to be geo-restricted to licensed locations (5.3.4) **[read]**, which
  shows the standard regulators and platforms expect. Vercel sets a country header on requests
  (`x-vercel-ip-country`) **[unverified in this session]** that the server could use.
- Recommendation for go-live: open to all, but **show bookmaker names, prices that link out,
  and any affiliate content only where the lawyer has approved the country**; elsewhere show
  the model and consensus probabilities only.

#### 2e. App stores (if BetPredict ships an app)

- **Apple App Review Guidelines 5.3** (as of 2026-12-22): gaming, gambling and lotteries are "one
  of the most regulated offerings"; sweepstakes must be sponsored by the developer with official
  rules saying Apple is not involved (5.3.1–5.3.2); real-money gaming must be licensed and
  geo-restricted and free on the store (5.3.4); "Illegal gambling aids, including card counters,
  are not permitted". A tips app takes no wagers, so 5.3.4 should not apply, but review will be
  slower. **[read]** [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).
- **Google Play** gambling policy could not be read (support.google.com refused). **[unverified]**

### 3. Terms of use of the data sources

| Source | How BetPredict uses it **[code]** | What the terms say (as of 2026-12-22) | Mark | Go-live status |
|---|---|---|---|---|
| **The Odds API** | API: bookmaker prices (`uk`, `us,uk`), some results | Display "in a UI, website, or mobile app, including for commercial use", storing data and derived values are permitted; do not resell the data as a raw feed / your own API; attribution "not required, but is always appreciated"; keep the key private. Nothing found on cache limits. [terms](https://the-odds-api.com/terms-and-conditions.html) | [search] | OK to display. Key stays server-side (it does). Add a voluntary credit line |
| **bettingexpert** | scraped: tips, tipster pages, fixture lists | §12 "Scraping of Content: All scraping of content published on bettingexpert is prohibited." §1: content "protected by copyright". robots.txt (read 2026-12-22) allows general paths but that does not override §12. US visitors "information purposes only". [T&Cs](https://www.bettingexpert.com/about/terms-and-conditions) | **[read]** | **Blocker**: stop, or get written permission/licence |
| **SportsMole** | scraped: "We say" predictions | Site for "personal, private, and non-commercial purposes"; copying/republishing needs prior written consent of North Star Network or the copyright owner; FAQ: no syndication plans. [terms](https://www.sportsmole.co.uk/about/terms/) | [search] | **Blocker**: written consent, or remove |
| **Sportskeeda** | scraped: prediction articles via news sitemap | Main terms not found. Its affiliate guidelines require permission and attribution to share its content. [affiliate guidelines](https://sportskeeda.com/affiliate-content-sharing-guidelines) | [unverified] | Read terms; treat as permission-needed until then |
| **Statarea** | scraped: 1/X/2 tips, past results | Code note (2026-12-07, rechecked 2026-12-11): robots allows all; terms forbid only sharing/reproducing *purchased* information. Privacy policy refers to separate Terms of Service. [policies](https://www.statarea.com/help/policies) | [code]; terms [unverified] this session | Probably OK; re-read terms and save a dated copy |
| **SoccerVital** | scraped: tips, predicted scores, results | Code note (2026-12-08): terms forbid reproducing or copying "any portion of the Service"; owner chose to use it for personal use. Terms last modified 20/05/2021. [terms](https://www.soccervital.com/terms/) | [code], [search] | **Blocker** for a public site: permission, or remove |
| **football-data.org** | API: fixtures, results, match stats (free plan, 12 competitions) | General Terms (last updated 1 June 2018) cl. 7.1: you agree to include attribution to Football-Data in your app or website; tiers and limits on the pricing page; terms can change at renewal (11.1–11.2). [terms](https://api.football-data.org/register); [API policies](https://docs.football-data.org/general/v4/policies.html) | [search] | Add the attribution line; confirm free plan allows commercial use |
| **TheSportsDB** | API: badges/metadata | Official terms not found; secondary: no resale; paid tier must credit TheSportsDB; free key restrictions (no app-store apps). [docs](https://www.thesportsdb.com/documentation) | [unverified] | Add a credit line; read terms; consider a paid key |
| **OpenLigaDB** | API: Champions/Europa/Conference League results | ODbL 1.0; attribution line already on Sources page (I-24, citing openligadb.de/lizenz) | [code] | OK |

Note: robots.txt says what crawlers may fetch; it is not a licence to republish. The terms
and copyright (and, in the EU and UK, the sui generis database right) govern reuse.
**[inference; a lawyer should confirm for SA copyright law]**

### 4. AI-generated content

- **EU AI Act Art. 50** applies from **2 August 2026**. Deployers who publish AI-generated text
  "to inform the public on matters of public interest" must disclose that it is AI-generated,
  unless it has had genuine human review and a person bears editorial responsibility; purely
  formal checks are not enough. The Commission published guidelines (July 2026) and a Code of
  Practice on transparency; fines up to EUR 15 million or 3 % of turnover. **[search]**
  [Commission: guidelines on transparency of AI-generated content](https://digital-strategy.ec.europa.eu/policies/guidelines-transparency-ai-generated-content).
  The status of the "AI Omnibus" amendments was unclear in the sources. **[unverified]**
- **Fit for BetPredict.** Ticket summaries about football matches are probably not "matters of
  public interest" in the Article's sense **[inference]**, and the assistant is a chatbot where
  Art. 50(1) asks that people know they are talking to an AI. BetPredict already labels both
  ("AI summary · model", "AI answers drawn from BetPredict's data … can be wrong") **[code]**.
  Keep the labels on every AI text (including any shared or copied text and SEO pages), and
  say in the terms which content is AI-written and that no human reviews it.
- **Advertising codes** also bite on AI claims: an ASA ruling on "AI betting claims" is
  reported (CMS, 2026) **[search, secondary]**: never claim the AI makes winning likely.
- **South Africa**: no AI-disclosure statute found. **[unverified]**

### 5. Cookies and browser storage

Everything found by grepping `src/` for `localStorage`, `sessionStorage`, `document.cookie`
and `server/` for `Set-Cookie`/`res.cookie` (2026-12-22) **[code]**:

| Item | Type | Set when | Purpose | Consent likely needed? |
|---|---|---|---|---|
| `bp_session` | cookie, `HttpOnly`, 30 days | sign-in | keeps the user signed in | No: strictly necessary for a service the user asked for |
| `bp_break` | cookie, `HttpOnly`, until the break ends | user starts a self-exclusion break | enforces the break on this device when signed out | No: strictly necessary for the requested break; arguably a legal/RG duty too |
| `bp.age18` | localStorage | user confirms 18+ | not showing the age gate again | No (inference): records the user's answer to a gate the service requires; similar to storing a consent choice |
| `betpredict.theme` | localStorage | user picks a theme | appearance preference | No: UI customisation the user set (WP194; UK DUAA "appearance" exception) |
| `betpredict.slip.v1`, `betpredict.saved.v1` | localStorage | user adds selections / saves a slip signed out | the user's own slip and saved bets in this browser | No: the content of the service the user requested |
| `betpredict.seen.v1` | localStorage | settled-bet banner shown | not repeating "your bet settled" notices | No (inference): part of the requested tracker; first party |
| `betpredict.conversation.<userId>` | localStorage | signed-in assistant use | reopen the open conversation after reload | No: requested function |
| `betpredict.imported.<userId>` | localStorage | import offer answered | not asking again to import browser slips | No: records the user's choice |

No analytics, advertising, social plug-ins, third-party fonts or third-party scripts were found
in `src/` or `index.html` **[code]**. So **a cookie and storage notice (in the privacy notice)
is needed; a consent banner likely is not**, as of 2026-12-22. This depends on the
exemptions as stated in the EDPB/WP194 and ICO sources **[search]**. Adding analytics
(including Vercel Web Analytics or Speed Insights), affiliate click-tracking or ad scripts would
need consent in the EU (and in the UK unless the new statistical exception's conditions are
met). POPIA has no cookie-specific rule; the s 18 notice covers it **[unverified]**.

## Unverified or open

- **Every [search] item**: wording seen through search extracts only. Allow these hosts to verify:
  gov.za, pmg.org.za, acts.co.za, ngb.org.za, arb.org.za, westerncape.gov.za, inforegulator.org.za,
  asa.org.uk, gamblingcommission.gov.uk, ico.org.uk, eur-lex.europa.eu, edpb.europa.eu,
  digital-strategy.ec.europa.eu, the-odds-api.com, football-data.org, sportsmole.co.uk,
  sportskeeda.com, statarea.com, soccervital.com, thesportsdb.com.
- **NGA ss 1, 8, minors provisions; provincial Acts (Western Cape, Gauteng)**: not read. The
  key question, whether showing or linking unlicensed bookmakers is "promotion", needs a
  South African gambling lawyer.
- **NRGP slogan**: wording not confirmed by a primary source.
- **POPIA ss 14, 18, 22–25, 69** wording; whether the PAIA small-body exemption exists now.
- **GDPR / ePrivacy** text: cited from the standard Regulation and Directive, not opened here.
- **Sportskeeda's and TheSportsDB's terms**: not found.
- **The Odds API**: no `za` region, as far as known, and no rule on cache duration found.
- **Google Play** gambling policy; **Vercel geo header** name and accuracy.
- **US**: no primary source on free-picks sites; state affiliate rules beyond NJ and Colorado.

## Sources

Read in this session:
- bettingexpert, Terms and Conditions, https://www.bettingexpert.com/about/terms-and-conditions (and `/about/terms-and-conditions/tip`, `/robots.txt`), fetched 2026-12-22
- Apple, App Review Guidelines §5.3, https://developer.apple.com/app-store/review/guidelines/, fetched 2026-12-22
- BetPredict code and docs: `ENTERPRISE_PROGRESS.md` (register), `docs/SECURITY.md`, `docs/VERCEL_DATABASE.md`, `docs/VERCEL_ARCHITECTURE.md`, `src/pages/ResponsibleGambling.jsx`, `src/components/AgeGate.jsx`, `src/App.jsx`, `src/pages/Accumulators.jsx`, `src/pages/Sources.jsx`, `src/components/value.jsx`, `src/components/AssistantPanel.jsx`, `src/hooks/*`, `server/auth.mjs`, `scripts/lib/providers.mjs`, `scripts/lib/statarea-results.mjs`, `scripts/lib/odds-api.mjs`

Seen through web-search extracts only (primary pages, not read in full):
- National Gambling Act 2004 s 4 and s 15 (acts.co.za); NGB statements Dec 2025 and Feb 2026 (ngb.org.za)
- ARB Appendix Gambling v2026-02 (arb.org.za)
- Information Regulator: IO registration, eServices, PAIA manual template (inforegulator.org.za)
- POPIA s 72 (acts.co.za)
- Remote Gambling Bill B11-2024 (pmg.org.za)
- CAP Code section 16; ASA advice on under-25s; ASA remit statement on content marketing; "Gambling on your affiliates?" (asa.org.uk)
- Gambling Commission advice on betting intermediaries (gamblingcommission.gov.uk)
- ICO guidance on storage and access technologies (ico.org.uk)
- EDPB Guidelines 2/2023 v2 (edpb.europa.eu); Art. 29 WP Opinion 04/2012 (ec.europa.eu)
- European Commission guidelines on transparency of AI-generated content (digital-strategy.ec.europa.eu)
- NJ DGE affiliate due-diligence letter (nj.gov); Colorado sports betting rules (sbg.colorado.gov)
- The Odds API terms; football-data.org General Terms; SportsMole terms; SoccerVital terms; Statarea policies; Sportskeeda affiliate guidelines; TheSportsDB docs

Secondary, used only as pointers: Chambers Gaming Law 2025 (SA); Daily Maverick 2024-10-23; acts.co.za news June 2026; iGaming Business; SBC News 2016; CMS legal updates (ASA rulings, AI Act).

## For the owner and their lawyer

Ranked by how much each blocks go-live. "Effort" is the owner's time, not legal fees.

1. **Data-source permissions (blocker).** bettingexpert prohibits scraping (§12, read); SoccerVital
   forbids reproduction; SportsMole limits use to non-commercial and needs written consent.
   Decide per source: ask for written permission or a licence, or drop it before launch
   (Sportskeeda and TheSportsDB terms to be read too). *Effort*: emails to 3–5 sites; days to
   weeks for answers. *Depends on*: nothing. *Code impact*: each source can be switched off in
   admin; tips and track record shrink.
2. **Showing named foreign bookmakers to South African visitors (blocker for SA).** Ask the
   lawyer whether listing UK/US bookmakers' prices and names (no links) is "advertising or
   promoting" unlicensed gambling under NGA s 15 and the provincial Acts, and whether affiliate
   links later must go only to provincially licensed operators with a board-approved affiliate
   agreement. *Effort*: one legal opinion. *Depends on*: the target market list (item 3).
3. **Where BetPredict is offered at launch.** Pick the launch countries (SA first?) and what
   other visitors see (full site, no bookmaker names, or blocked). This settles items 2, 7, 8 and
   the geo-gating code task. *Effort*: a decision. *Depends on*: items 1–2.
4. **POPIA registration and documents.** Register the Information Officer (and an SA-based
   deputy if the owner is abroad) on the Regulator's eServices portal; have the lawyer approve
   the privacy notice, retention periods and PAIA manual (drafts can be scaffolded in code);
   confirm the s 72 basis for US hosting (Vercel and Redis Cloud DPAs). *Effort*: registration
   is free and online; documents a few days with the lawyer. *Depends on*: who the legal entity
   is.
5. **Legal entity and contact details.** Terms, privacy notice, PAIA manual and the IO
   registration all need a named responsible party, address and contact email. *Effort*: a
   decision. *Depends on*: nothing.
6. **Terms of use.** Lawyer to fill: no-advice and no-guarantee disclaimer, AI-content statement,
   18+ and country restrictions, acceptable use, liability, governing law (South Africa?),
   source attributions, affiliate disclosure (when added). *Depends on*: items 3, 5.
7. **Responsible-gambling messaging standard.** Confirm the NRGP slogan and whether the ARB
   Gambling Code's warning (name, toll-free number, slogan, 18+) must appear on every page of
   a tips site, or only on affiliate/advertising content. *Effort*: a question to the lawyer and
   one to the SA Responsible Gambling Foundation. *Depends on*: nothing.
8. **Age verification beyond self-declaration** (register B-10). Likely not required for a
   non-wagering site in SA, but the lawyer should confirm, especially once affiliate links appear.
9. **Affiliate links and a paid Pro tier (later).** Before adding either: SA affiliate agreements
   only with licensed operators, ARB compliance; in the UK, CAP section 16 (under-25 rule,
   ad labelling) and the operator's own affiliate terms; in the US, state affiliate licensing or
   registration. Paid tips can attract tipster rules (ASA tipster guidance). *Depends on*: items 2–3.
10. **EU / UK expansion.** EU representative (GDPR Art. 27), transfer basis, and a country-by-
    country gambling-advertising check; UK: CAP and ICO. Not needed for an SA-only launch if EU/UK
    visitors are not targeted (and no affiliate content is shown to them).
11. **Log retention.** Pick the log store and retention (30–90 days suggested in
    `docs/SECURITY.md`) and put it in the privacy notice. *Depends on*: the log-store decision
    already in the register.

## Can be built in code now

None of these needs the lawyer to start; lawyer-owned text goes in clearly marked placeholders.

| # | Task | Effort | Depends on |
|---|---|---|---|
| 1 | **Legal pages scaffold**: `/terms`, `/privacy`, `/cookies`, `/paia` routes with section headings and `[LAWYER: …]` placeholders; footer links on every page; versioned text (`LEGAL_VERSION`, "last updated") | S (1 iteration) | wording later from the lawyer; entity name (owner item 5) |
| 2 | **Privacy notice facts generated from the code**: a table of what is collected, where it is stored (US, `iad1`), retention per item, processors (Vercel, Redis Cloud, The Odds API key only, AI provider for summaries/assistant), and the storage table in §5 above, kept in one module so tests fail when a new key or cookie appears | S–M | item 1 |
| 3 | **Storage inventory test**: a test that greps `src/` for `localStorage`/`sessionStorage`/`document.cookie` keys and `server/` for `res.cookie` and fails if one is missing from the cookie notice list | S | item 2 |
| 4 | **Data export (POPIA access, GDPR access and portability)**: `GET /api/auth/me/export` (password re-check, throttled like account routes) returning JSON of account, saved/tracked bets with audit trail, conversations, self-exclusion state; an "Download my data" button in Account settings | M | nothing |
| 5 | **Deletion completeness**: confirm `deleteUser` removes conversations, saved bets, MFA data and indexes, and document what the daily Blob backups keep and for how long (backups age out); state it in the privacy notice | S | nothing |
| 6 | **Retention jobs**: expire accounts unused for N months (with warning once email exists), cap conversation age, delete old backups after N days; N values as config with `[LAWYER]` defaults | M | owner/lawyer for N (code can ship with config) |
| 7 | **Source switch-off and attribution**: admin can already disable sources; add a production config `DISABLED_SOURCES` default for bettingexpert, SportsMole, SoccerVital until permission is recorded; add attribution lines: "Data from football-data.org" (its cl. 7.1), "Odds data from The Odds API" (voluntary), TheSportsDB credit; each next to the data and on the Sources page | S | owner item 1 for which to disable |
| 8 | **Bookmaker display by country**: read the visitor's country from the platform header (server side), and for countries not on an allow list hide bookmaker names and best-price columns, showing consensus/fair probabilities only; allow list in config | M | owner item 3 for the list; works with an empty list (safest) |
| 9 | **RG message everywhere**: footer line with the NRGP name and 0800 006 008 (and slogan once confirmed) for SA visitors, the local helpline for others (UK GamCare, US 1-800-GAMBLER), from the existing `HELP` table | S | slogan wording (owner item 7); ships without it |
| 10 | **Age gate wording and record**: link the gate to the terms ("By continuing you confirm you are 18+ and accept the terms"), store the terms version with the confirmation, re-ask when the version changes; record terms acceptance and version on sign-up | S | item 1 |
| 11 | **AI disclosure everywhere**: keep "AI summary" labels; add the label to copied/shared ticket text and any future SEO page; one-line statement on the terms page that AI texts are not reviewed by a person | S | nothing |
| 12 | **Data-subject request route without sign-in**: a "privacy request" contact (mailto the IO's address) on `/privacy` and `/paia`; admin note template for verifying identity | S | IO contact (owner item 4) |
| 13 | **US visitors note**: banner or terms line "Information only; BetPredict takes no bets" for US visitors, as bettingexpert does | S | item 8's country header |
| 14 | **Security-compromise runbook**: add a POPIA s 22 / GDPR Art. 33 section to `docs/OPERATIONS.md` (who notifies the Regulator and users, what to collect from logs) | S | IO named (owner item 4) |
| 15 | **No-consent guard**: a CI check that the built bundle and `index.html` load no third-party script or font hosts, so the "no banner needed" position cannot silently break | S | nothing |

Effort: S = within one iteration, M = one to two iterations.
