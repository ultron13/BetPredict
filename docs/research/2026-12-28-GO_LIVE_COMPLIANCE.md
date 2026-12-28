# Go-live compliance: what changed, what was missed, what is left
_Researched 2026-12-28 · question: since the research of 2026-12-22, what has changed or was missed in the law, in the services' terms and in the app, and what must be decided or built before BetPredict opens to the public?_

> **This is research for the owner and their lawyer. It is not legal advice.** It says what the sources
> say and where they could not be read. A South African gambling and privacy lawyer must confirm it
> before anyone relies on it. Everything that can change is as of 2026-12-28.

It builds on [2026-12-22-GO_LIVE_COMPLIANCE.md](2026-12-22-GO_LIVE_COMPLIANCE.md) and does not repeat it. Items
already in the register or in [GO_LIVE.md](../GO_LIVE.md) appear only where there is something new to add, marked
"tracked". Free and Pro plans and the paid database are deferred by the owner and are not proposed.

**Source marks**

| Mark | Meaning |
|---|---|
| **[read]** | the primary document was opened and read for this research |
| **[code]** | seen in BetPredict's own code or docs |
| **[unverified]** | seen only in a web-search extract, or in someone else's summary. The link is where to check it |
| **[inference]** | this research's own reasoning, for the lawyer to test |

Only `inforegulator.org.za` could be opened among the legal sources. It holds the full text of POPIA and PAIA, so the
privacy findings are now **[read]**, where on 22 December they were search extracts. The gambling, consumer, UK and
EU sources and all the services' terms are still **[unverified]**.

## Answer

1. **The free AI model is the clearest new problem.** Search extracts of NVIDIA's free Nemotron pages on OpenRouter say that
   prompts are logged to improve its products, that no personal data should be sent, and that the endpoint is not for
   production. The assistant sends people's questions there with no restriction and no warning on screen (C1).
2. **Vercel's data-processing terms appear to cover only Pro and Enterprise.** POPIA requires a written contract with
   anyone who handles data for you. So the Hobby plan may be a privacy blocker too, not only a problem "once the site makes
   money" (C2).
3. **People can open accounts today, but the notice POPIA requires before collection is not visible.** The pages exist as drafts only (C3).
4. **Notices to phones may be regulated direct marketing.** The Information Regulator's guidance names push notifications.
   A national opt-out registry with paid registration opened in September 2026. The opt-in is good, but the quiet
   hours, sender details and consent record may fall short (C4, C5).
5. **A self-exclusion break may count as health information**, which has much stricter rules, including on sending it abroad (C6).
6. **Gambling law: no new Act or advertising regulation was found in force**, but several are moving. The bookmaker question from
   22 December is unchanged and is still the main one (C7, C8).
7. **The assistant sends people in difficulty to a UK charity reported closed since March 2026** (C10). This is a small fix.

Main caveat: the lawyer still has to read the National Gambling Act, the provincial Acts and the advertising code.
None could be opened here.

## The 15 code tasks of 22 December

Checked in the code on 2026-12-28.

| # | Task | State | Where |
|---|---|---|---|
| 1 | Legal pages | **Built** as drafts, not published (134, 137) | `src/pages/Legal.jsx`, `shared/pages.mjs:11` |
| 2 | Privacy facts kept in one module | **Built** (134) | `shared/legal.mjs` |
| 3 | Test that every stored item is listed | **Built** (134) | `tests/scripts/legal.test.mjs` |
| 4 | Data export | **Built** (121) | `server/account-export.mjs` |
| 5 | Complete deletion, backups stated | **Built** (134 for the wording) | `scripts/lib/db.mjs:535`, `shared/legal.mjs` (`SERVER_RECORDS`) |
| 6 | Retention jobs | **Partly**: unused accounts (138), off until the owner sets a period; the newest 30 backups are kept. No age limit for conversations | `server/unused-accounts.mjs`, `server/backup.mjs:8` |
| 7 | Restricted sources off, credits shown | **Partly**: off by default (79); OpenLigaDB and football-data.org credited (121). No credit for TheSportsDB; none for The Odds API beyond its provider row (optional) | `shared/sources.mjs`, `src/pages/Sources.jsx:30`, `:168` |
| 8 | Bookmakers by country | **Not built**; waits for the owner (tracked, GO_LIVE 5.1) | no country check in `server/` |
| 9 | Gambling helpline on every page | **Not built**: the footer links to the support page but shows no name or number (wording tracked, 5.2) | `src/App.jsx:473` |
| 10 | Age gate tied to the terms | **Partly**: accounts record the terms version (136); the gate stores only a date, with no link to the terms | `src/components/AgeGate.jsx:21` |
| 11 | AI disclosure everywhere | **Built**: labels, and a line in the draft terms. Copied and shared tickets contain no AI text | `src/pages/Accumulators.jsx:233`, `:50`, `src/components/AssistantPanel.jsx:226` |
| 12 | Requests without signing in | **Partly**: contact lines are in the drafts; no identity-check note for the administrator | `src/pages/Legal.jsx` |
| 13 | Note for US visitors | **Not built**; waits for 8 | none |
| 14 | Data-leak runbook | **Not written** (tracked, 5.3); most of it can be written now, see C9 | `docs/OPERATIONS.md` |
| 15 | No outside scripts | **Built** (133) | `scripts/check-third-party.mjs` |

## Do the statements of 22 December still hold?

| Statement then | Now |
|---|---|
| Registration of the information officer is free, and duties start only after it | **Holds [read]**: [guidance note 2025](https://inforegulator.org.za/wp-content/uploads/2025/07/Guidance_Note_on_Information_Officers_.pdf), 2.3 and 6.6. Details must be reviewed at least yearly (11.1) and match the PAIA manual (11.2) |
| "A foreign-based person cannot be the information officer" | **More precise [read]**: a multinational based outside South Africa must authorise someone in the country (5.2) and appoint a deputy there (7.6). A sole trader is their own officer (5.1) |
| Sections 14, 18, 22 to 25 and 69 of POPIA: wording unverified | **14, 18, 22, 23 and 69 now [read]**: [POPIA](https://inforegulator.org.za/wp-content/uploads/2020/07/InfoRegSA-act-2013-004.pdf). The summary of section 18 was right, and it must be given *before* collection (18(2)(a)) |
| Section 69 matters "only when email starts" | **No longer holds.** Phone notices were built in iteration 151, and the Regulator lists push notifications (C4) |
| Betting history "is not special personal information" | **Still plausible for bets. Open for breaks** (C6) |
| PAIA manual required; exemption unclear | **Settled as far as the text goes [read]**: section 51 as amended, in the [Regulator's copy of PAIA](https://inforegulator.org.za/wp-content/uploads/2020/07/PROMOTION_OF_ACCESS_TO_INFORMATION_ACT-2_OF_2000.pdf). The Minister can still exempt classes of business (51(4)); no current exemption was found. The draft page has a section for each item in 51(1) |
| Status of the EU "AI Omnibus" unclear | **Adopted in mid-2026 [unverified]**; the duties that matter here did not move (C14) |
| The National Gambling Amendment Bill and Remote Gambling Bill are pending | **Still not law [unverified]**, with movement (C8) |
| The Odds API allows display, commercial use included | **Holds [unverified]**; its terms were updated on 31 August 2026 (C16) |
| Sportskeeda's terms not found | **Still not found** (tracked, GO_LIVE 2.4) |

## Findings

| Id | Finding | Severity | Confidence | New? |
|---|---|---|---|---|
| C1 | People's questions go to a free AI endpoint that logs them and is not for production | **Blocker** for the assistant | High on the code, medium on the terms | New facts for 2.5 |
| C2 | No written data contract that clearly covers the plans in use | **Blocker** | Medium | New |
| C3 | Accounts are open while the privacy notice is hidden | **Blocker**; applies today | High | New angle |
| C4 | Phone notices about accumulators may be direct marketing | Before launch | Medium | New |
| C5 | Opt-out registry and permitted hours | Before launch, if C4 is yes | Low to medium | New |
| C6 | A break may be health information | Before launch | Medium that it needs an answer | New |
| C7 | Naming unlicensed bookmakers | **Blocker** if prices are switched on | Medium | Tracked; sharper |
| C8 | Gambling law and advertising rules in motion | Before launch: check again | Medium | Updated |
| C9 | Data-leak procedure: the law's text is now known | **Blocker** | High | Tracked; new detail |
| C10 | The assistant names a closed UK charity | Before launch | High | New |
| C11 | Business details the law may want beyond the draft pages | Before launch | Low to medium | New |
| C12 | How chances and records are described | Later; one wording now | Medium | New |
| C13 | UK: named bookmakers and records | Later (if offered there) | Medium | Updated |
| C14 | EU: AI, privacy, accessibility, gambling adverts | Later (if offered there) | Medium | Updated |
| C15 | Privacy page: small gaps against section 18 | Before publishing | High | New |
| C16 | Data sources' terms | **Blocker** where tracked | Medium | Updated |
| C17 | Links out to tips sites | Before launch: a question | Low | New |
| C18 | Team and competition names | Later | Low | New |
| C19 | Age gate | Before launch: a question | Medium | Tracked |

### C1. The assistant's AI endpoint logs questions and is not for production

- **Rule.** POPIA section 21(1) requires a written contract that makes an operator secure personal information, and section 72
  limits sending it abroad **[read]**. NVIDIA's free models on OpenRouter are described as logging prompts and
  output "to improve" its products, asking users not to submit personal data, and not being for production
  **[unverified]**: [Nemotron 3 Nano](https://openrouter.ai/nvidia/nemotron-3-nano-30b-a3b:free),
  [Nemotron 3 Ultra](https://openrouter.ai/models/nvidia/nemotron-3-ultra-550b-a55b%3Afree). **The page for the exact model in use,
  `nemotron-3.5-super-vl:free`, was not found**; these are its sister models.
- **Now.** That model is the default (`scripts/lib/openrouter.mjs:5`), unless the live setting names another. The request carries no privacy
  restriction (`:80`, `:138`). It sends the question, the conversation and the accumulator
  (`server/assistant.mjs:384`). "Do not type personal details into the assistant" appears only on the unpublished
  privacy page (`src/pages/Legal.jsx:117`), not in the panel (`src/components/AssistantPanel.jsx:226`). The same model
  writes the ticket summaries: no personal data there, but the production limit would still apply.
- **Gap.** GO_LIVE 2.5 asks what the companies may keep. The likely answer for this model is "everything, to improve products".
- **Fix.** OpenRouter documents two request settings, `data_collection: "deny"` and `zdr: true` (no retention)
  **[unverified]**: [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection.md),
  [zero data retention](https://openrouter.ai/blog/insights/zero-data-retention/). With them, a request fails when no
  provider qualifies, so the free model would probably stop working and a paid one be needed. That is the owner's choice.

### C2. Written data contracts with the hosting companies

- **Rule.** POPIA section 21(1), as above; section 72(1)(a) accepts a "binding agreement" giving adequate protection as a ground for
  transfer **[read]**.
- **What the terms seem to say [unverified].** Vercel's [data processing addendum](https://vercel.com/legal/dpa) (effective 31 March 2026)
  applies to "Customers who are on Enterprise and Pro plans"; a Hobby user's
  [question](https://community.vercel.com/t/hobby-plan-clarification-of-dpa-gdpr-article-28-coverage/1000000682) about it had no
  official answer in the results. Redis's [addendum](https://redis.io/legal/data-processing-addendum-dpa/) is part of the Redis Cloud
  Agreement; whether it covers the free plan was not found.
- **Now.** The live site is on Hobby (`docs/VERCEL_DEPLOYMENT.md:12`). Vercel sees every request, the logs and the backups
  (`shared/legal.mjs:100`), and Redis holds everything else (`:101`). No signed or accepted agreement is recorded in the repository.
- **Gap.** GO_LIVE 3.1 calls Pro a blocker "once the site makes money". If the addendum excludes Hobby, it is needed as soon as the
  site holds real users' information, paid or not **[inference]**. This is about the contract, not the deferred database move:
  for Redis the step is only to ask.

### C3. Accounts are open while the notice is hidden

- **Rule.** Section 18(1) lists what a person must be told; 18(2)(a) says "before the information is collected" **[read]**.
- **Now.** `LEGAL_PUBLISHED` is `false` (`shared/pages.mjs:11`), so `/privacy` is not found for visitors. The sign-up form shows no notice or
  link until then (`src/components/AccountDialogs.jsx:148-151`). There is no way to close sign-ups, and the site is
  reachable by anyone with the address.
- **Gap.** Publishing the pages is tracked (GO_LIVE 4). Collecting *before* that is not: it applies to anyone who signs up today.
- **Fix.** Close new sign-ups until the pages are published. Reading the site, and existing accounts, keep working.

### C4. Phone notices may be "direct marketing"

- **Rule [read].** Direct marketing means approaching someone "for the direct or indirect purpose of promoting or offering to supply, in the
  ordinary course of business, any goods or services" (POPIA section 1). By electronic message it needs consent (69(1)). The message must identify the
  sender and give an address where the person can ask for it to stop (69(4)). The business must be able to prove consent (11(2)(a)).
  The Regulator's [guidance on direct marketing](https://inforegulator.org.za/wp-content/uploads/2020/07/GUIDANCE-NOTE-ON-DIRECT-MARKETING-IN-TERMS-OF-THE-PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013-POPIA.pdf)
  lists "Push notification" as a method (7.1(f)) and wants consent on Form 4 or something substantially similar: it names the goods
  or services and the method (7.2.3 to 7.2.4). The regulations were amended on 17 April 2025, and an opt-out is not consent **[unverified]**:
  [Baker McKenzie](https://insightplus.bakermckenzie.com/bm/data-technology/south-africa-amendments-to-the-popia-regulations-key-changes-you-need-to-know).
- **Now.** Both notices are off until someone turns them on, signed in (`src/components/PushSwitch.jsx`). They stop during a break and after a lost
  bet (`server/push-notices.mjs:8-13`). One says a followed match starts soon. The other says "Today's accumulators are posted"
  (`:101`). Neither names BetPredict in its own text or says how to stop it. The device record has a creation date
  (`scripts/lib/db.mjs:72`) but not which wording was agreed to.
- **Assessment [inference].** "A match you follow starts at 15:00" is a reminder someone asked for. "Today's accumulators are posted" invites people
  back to the product and could be marketing, even though it is free. The opt-in is close to what is asked.
- **Gap.** Sender and stop address in the message, the wording agreed to, and proof of it.

### C5. The opt-out registry and permitted hours

- **Rule [unverified].**
  - Consumer Protection Act regulations of 15 April 2026 set up a national opt-out registry. All direct marketers must register before
    marketing: [Cliffe Dekker Hofmeyr](https://www.cliffedekkerhofmeyr.com/en/news/publications/2026/South-Africa/Dispute-Resolution/dispute-resolution-14-july-still-getting-spam-calls-south-africa-tightens-direct-marketing-regulations).
    Registration opened on 15 September 2026, and blocks are expected to be enforced from May 2027:
    [Bowmans](https://bowmanslaw.com/insights/south-africa-launch-of-the-national-opt-out-registry-direct-marketer-registration-draft-guidelines-and-more/).
    The fee is reported to start at R2,574 a year.
  - The guidelines were still a draft in October 2026 and aim at messages that are mainly promotional:
    [HSF Kramer](https://www.hsfkramer.com/notes/crt/2026-10/draft-opt-out-registry-guidelines-for-direct-marketing-in-south-africa).
    The April 2026 gazette is confirmed by the [Regulator's statement](https://inforegulator.org.za/wp-content/uploads/2026/04/MEDIA-STATEMENT-REGULATOR-NOTES-PUBLISHED-GAZETTE-OF-THE-CONSUMER-PROTECT-ACT-AMENDMENT-REGULATIONS-2026.pdf) **[read]**.
  - An older notice bars direct marketing to people at home on Sundays and public holidays, on Saturdays before 09:00 and after 13:00, and on
    other days between 20:00 and 08:00, unless they agreed: [GN R293](https://www.acts.co.za/consumer-protection/r293_prohibited_time_for_contacting_consumers),
    [Eversheds](https://www.eversheds-sutherland.com/en/south-africa/insights/a-south-african-guide-to-direct-marketing).
- **Now.** Quiet hours are 23:00 to 08:00, every day alike (`server/push-notices.mjs:29`).
- **Gap.** Only if the accumulators notice is direct marketing: registration, a monthly check of the list, and narrower hours. No source read
  mentions push notices or free services here. **Simplest way out:** leave that notice off at launch, or have the lawyer clear it.

### C6. A break from gambling may be health information

- **Rule [read].** Section 26 forbids processing information about a person's "health" unless section 27 allows it, for example with consent
  (27(1)(a)). Section 57(1)(d) requires the Regulator's *prior authorisation* to send such information to a country without adequate protection;
  ignoring that is an offence (section 59). The [prior-authorisation guidance](https://inforegulator.org.za/wp-content/uploads/2020/07/Revised-Guidance-Note-on-applications-for-Prior-Authorisation-adopted-by-Members-30-Jan14.pdf) (3.3.4)
  says that storage abroad counts, and that a binding agreement can supply the protection. New health-information regulations of 6 March 2026 define it
  as physical or mental health, but are aimed at insurers, medical schemes, employers and similar **[unverified]**:
  [Bowmans](https://bowmanslaw.com/insights/south-africa-popia-health-information-regulations-cross-the-finish-line/).
- **Now.** A break's start and end, and a one-way code of the address after deletion, are stored in the United States, with backups in France
  (`shared/legal.mjs:87`, `:100-101`). The form asks people to confirm that the break cannot be ended early, but does not mention how it is stored
  (`src/components/SelfExclusion.jsx`).
- **Assessment [inference].** People take breaks for many reasons, and the app never asks why. It may still suggest a gambling disorder.
  No South African source on this was found. The answer decides the legal ground for breaks, and makes C2 more urgent.
- **Do not weaken the break** while waiting: it protects people.

### C7. Bookmakers' names and prices (tracked, GO_LIVE 2.2 and 3.5)

- **Rule [unverified].** Section 15 of the National Gambling Act bars advertising or promoting unlawful gambling, misleading advertising and targeting minors,
  as the [National Gambling Board](https://www.ngb.org.za/wp-content/uploads/2025/12/NGB-Media-Release_Reporting-Non-Compliant-Gambling-Advertising.pdf) summarises it.
  Provincial law adds to it: the Supreme Court of Appeal's 2011 internet-casino judgment quotes section 71 of the Gauteng Gambling Act, under which the board told radio stations
  not to advertise an unlicensed online casino ([ZASCA 2011/155](https://www1.saflii.org/za/cases/ZASCA/2011/155.html)). In October 2025 the same court limited Gauteng
  bookmakers to sporting events ([ZASCA 2025/158](https://www.saflii.org/za/cases/ZASCA/2025/158.html)).
- **Now.** With a key, the app shows the best price with the bookmaker's name (`src/components/value.jsx:80`), from UK bookmakers for football
  (`scripts/lib/odds-api.mjs:92`) and US and UK ones for other sports (`:78`). The live site has no key, so it shows none (GO_LIVE 3.5).
- **Gap.** The Gauteng case suggests that a *publisher*, not only the operator, can be caught **[inference]**. Leaving the key unset keeps
  the risk away. Showing the price without the name would be a middle way to put to the lawyer.

**Do tips sites need a licence?** Still no sign of it. A search of the Western Cape and Gauteng Acts showed no licence type for tips, but neither Act was
read **[unverified]**. The answer of 22 December stands: probably not, because no stake is taken; the lawyer should confirm for each province.

### C8. Gambling law in motion

All **[unverified]**, as of 2026-12-28:

| What | State | Matters because |
|---|---|---|
| National Gambling Amendment Bill (2018) | In mediation between the two Houses since 2025; reported in November 2026 as [unlikely before 2027](https://www.dailymaverick.co.za/article/2026-11-15-south-africa-cant-win-a-bet-against-online-gambling.md) | It replaces the Board with a regulator |
| Remote gambling | The committee is weighing [its own bill](https://acts.co.za/news/blog/2025/11/national-assembly-committee-remote-gambling-bill); sources conflict on whether the 2024 bill lapsed | Would change what is lawful online |
| Government rules on gambling advertising | [Promised before July 2026](https://www.timeslive.co.za/news/south-africa/2026-02-20-south-africa-eyes-tighter-gambling-ad-rules-amid-rising-social-costs/); [not out by mid-August](https://awethu.amandla.mobi/petitions/publish-norms-and-standards-for-gambling-as-well-as-gambling-advertising-regulation-now-s); no later publication found | Could set warnings and limits for sites like this |
| Draft changes to the 2004 regulations | [Published for comment on 10 February 2026](https://www.ngb.org.za/latest-news/government-gazette-notice-amendments-to-the-national-gambling-regulations-2004/); about the register of excluded people and operators' controls | Aimed at licence holders |
| Advertising Regulatory Board's gambling code | Revision closed for comment on 28 February 2026; [no final version found](https://www.polity.org.za/article/advertising-regulatory-board-ups-the-ante-on-responsible-gambling-advertising-2026-02-23) | Adds rules for social media and timing |
| Private member's bill to ban betting promotions | [Consultation draft](https://igamingbusiness.com/legal-compliance/south-africa-bill-ban-gambling-advertising/) | Would hit any later affiliate plan |
| 20% tax on online betting | [Decision put off to the February 2027 budget](https://www.itweb.co.za/article/online-gambling-tax-still-in-consultation-phase/Pero3MZ3VGnqQb6m) | On operators, not on this site |

- **Now.** Every page carries a risk warning, "18+" and a link to support (`src/App.jsx:473`). The national helpline is on the support page only
  (`src/pages/ResponsibleGambling.jsx:17`). The number 0800 006 008 is still the one on the
  [foundation's site](https://responsiblegambling.org.za/), which also lists a WhatsApp line. The slogan was again not confirmed **[unverified]**.
- **Gap.** One more check in the week before launch, of the Gazette and the advertising code. Showing the helpline's name and number in the footer needs no legal
  answer; only the slogan and required wording do (tracked, 5.2).

### C9. What to do after a data leak (tracked, GO_LIVE 5.3)

- **Rule [read].** Section 22: tell the Regulator and the people affected "as soon as reasonably possible" (no number of hours). Only the police or a similar body, or
  the Regulator, can justify delaying the notice to people. Tell people in writing: by post, by email, in a prominent place on the website, or in the news. Say what may
  happen, what is being done, what they should do, and who got in, if known. Reports go through the
  [eServices portal](https://eservices.inforegulator.org.za/compromises/default.aspx), mandatory since 1 April 2025
  ([statement](https://inforegulator.org.za/wp-content/uploads/2025/04/MEDIA-STATEMENT-INVITATION-TO-REPORT-SECURITY-COMPROMISES-THROUGH-THE-eSERVICES-PORTAL-.pdf)).
  The [form guidelines](https://inforegulator.org.za/wp-content/uploads/2020/07/Guidelines-on-completing-a-Security-Compromise-Notification-ito-Section-22-POPIA.pdf) list the questions.
- **Enforcement is real [read].** In October 2026 the Regulator [fined FNB R1 million and a college R500,000](https://inforegulator.org.za/wp-content/uploads/2026/10/MEDIA-STATEMENT-REGULATOR-FINES-CJC-AND-FNB-FOR-POPIA-CONTRAVENTION.pdf);
  not reporting a leak in the prescribed manner was among the reasons for the second. Fines can reach R10 million (section 109(2)(c)). On 4 December it said that
  policies must work in practice, [not only exist on paper](https://inforegulator.org.za/wp-content/uploads/2026/12/MEDIA-STATEMENT-ENFORCEMENT-NOTICES-AGAINST-SHOPRITE-SASSA-PARLIAMENT.pdf).
- **Now.** `docs/OPERATIONS.md:147` covers incidents and a suspected account compromise (`:164`), but not this. The site cannot send email and has no way to show a notice to everyone.
- **Gap.** The procedure can be written now, with the officer's name left blank. A site-wide notice would provide one of the four legal ways to tell people.

### C10. The assistant points people to a closed UK charity

- **Fact.** GambleAware closed on 31 March 2026 **[unverified]**: [SBC News](https://sbcnews.co.uk/features/comment/2026/03/31/gambleaware-close-2026/),
  [its letter to Parliament](https://committees.parliament.uk/publications/52750/documents/293906/default).
- **Now.** The assistant is told to send people who seem in difficulty to BeGambleAware.org (`server/assistant.mjs:277`). README.md names it too (line 10). For a South African
  site that was the wrong service even while it was open. The support page has the right numbers.
- **Fix.** Point to the app's own Responsible gambling page and the South African helpline. The product research of today found this independently.

### C11. Business details beyond the draft pages

- **Rule [unverified].**
  - Electronic Communications and Transactions Act, section 43: a supplier offering goods or services by electronic transaction must publish its identity, contact details, and
    for companies the registration details and office bearers: [the Act](https://www.saflii.org/za/legis/num_act/ecata2002427.pdf),
    [Michalsons](https://www.michalsons.com/blog/info-that-must-be-on-your-website/366).
  - Companies Act, section 32: a company's name and registration number go on its notices and official publications, electronic ones included:
    [section 32](https://www.acts.co.za/companies-act-2008/32_use_of_company_name_and_registration_number).
- **Now.** `DETAILS` in `shared/legal.mjs` asks for the name, address, email, phone and postal address. It does not ask for the kind of business, a registration number or the directors.
- **Gap.** Whether a free site is caught is a question for the lawyer. If the owner is a company, those details are cheap to include.

### C12. How chances and records are described

- **Rule [unverified].** The Consumer Protection Act bars false, misleading or deceptive statements, and leaving an obvious misunderstanding uncorrected
  ([section 41](https://www.acts.co.za/consumer-protection/41_false_misleading_or_deceptive_representations), [section 29](https://www.acts.co.za/consumer-protection/29_general_standards_for_marketing_of_goods_or_services)).
  Whether it covers a free service was not confirmed.
- **Now: strong [code].** Hit rates carry sample sizes and show losses (`src/pages/Accumulators.jsx`, `TrackRecord`); value marks say "An estimate, not a guarantee"
  (`src/components/value.jsx:92`); profit is shown only for real prices (`src/pages/HowWeGrade.jsx:75`); the support page says that the odds favour the bookmaker. No
  "sure win" wording was found in the pages, components or notices.
- **Gap.** The tracker's description promises "BetPredict's winning accumulators" (`src/App.jsx:95`), though the page lists lost ones too. A line that mentions only the winners is
  the kind of claim these rules target.

### C13. United Kingdom (only if it is offered there)

- **Advertising unlicensed gambling is a crime** (Gambling Act 2005, [section 330](https://www.legislation.gov.uk/ukpga/2005/19/section/330/notes/data.htm)) **[unverified]**. The app asks for US bookmakers
  outside football (`scripts/lib/odds-api.mjs:78`), and those may hold no British licence **[inference]**. Enforcement is growing: a [consultation on sponsorship by unlicensed operators](https://www.gov.uk/government/consultations/consultation-on-banning-unlicensed-gambling-sponsorship/consultation-on-banning-unlicensed-gambling-sponsorship)
  opened in July 2026, and the Crime and Policing Act 2026 lets the Commission seek orders against domains.
- **Records in marketing must be proved** by independent, time-stamped proof before the event; a winning combination must have been tipped as one; claims must be representative
  ([ASA on tipsters](https://asa.org.uk/advice-online/betting-and-gaming-tipsters.html)) **[unverified]**. The app keeps when each pick was first seen (`firstSeenAt`, `scripts/lib/slate.mjs:12`), which helps, but nobody
  independent holds it. The "one unit per pick" profit is notional: do not use it in an advert there.
- Privacy law applies much as in the EU, below.

### C14. European Union (only if it is offered there)

- **AI Act [unverified].** The changes adopted in mid-2026 left the duty to tell people they are talking to an AI, and the one on published AI text, at 2 August 2026
  ([Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/eu-ai-act-unpacked-34-the-final-digital-omnibus-on-ai-key-amendments-to-the-a-102nber)). Marking AI output by machine-readable means was delayed to 2 December 2026 for older systems, and is mainly for
  whoever provides the AI system. Final guidelines came in July 2026; one summary says that the word "assistant" alone is not enough
  ([DLA Piper](https://www.dlapiper.com/en-gl/insights/publications/2026/08/the-eus-new-guidelines-on-ai-transparency)). **Now:** the panel is titled "Assistant" (`src/components/AssistantPanel.jsx:216`) and its button says "Ask the assistant" (`src/App.jsx:453`), but its first line
  says "AI answers" (`:226`). That is probably enough; "AI assistant" in the title costs nothing.
- **GDPR.** Unchanged since 22 December: offering the site there needs a representative, a legal ground for transfers, and processor contracts (C2 again) **[unverified]**.
- **Accessibility Act [unverified].** Service businesses with fewer than 10 staff and at most EUR 2 million turnover are exempt
  ([Irish guidance](https://www.ccpc.ie/business/enforcement/accessibility/european-accessibility-act-guidelines-for-microenterprises/)). The duty centres on selling online, which this site does not do now. The app already runs automatic accessibility checks.
- **Gambling adverts differ by country [unverified].** Italy has a near-total ban that a [2026 analysis](https://www.mondaq.com/italy/gaming/1772708/the-digital-impact-of-italys-gambling-advertising-ban-tipsters-streamers-and-market-asymmetry) applies to tipsters. Belgium bans most advertising. Germany bars advertising for
  unlicensed operators, and the Netherlands limits it by the audience's age.

**Suggestion for GO_LIVE 1.2:** South Africa only at launch still looks right. Nothing found here makes the UK or EU easier.

### C15. The draft privacy page against section 18

The page covers nearly everything in section 18(1). Two small gaps **[read]** against `src/pages/Legal.jsx`:

- 18(1)(h)(v) asks for the Regulator's **contact details**. The page only links to its website (`:128`), though the PAIA page gives an email address and number.
- Objections and corrections have official forms (1 and 2, in the [2018 regulations](https://inforegulator.org.za/wp-content/uploads/2020/07/20181214-gg42110-rg10897-gon1383-POPIA-Regulations-1.pdf)), and the business must help people use them free of charge. The 2025 changes
  reportedly also allow WhatsApp and phone, and set 30 days to say what was done **[unverified]**: [gazette](https://www.gov.za/sites/default/files/gcis_document/202504/52523gon6126.pdf). The page says only "write to us".

The information officer must also carry out a personal information impact assessment and keep a compliance framework
([guidance](https://inforegulator.org.za/wp-content/uploads/2025/07/Guidance_Note_on_Information_Officers_.pdf), 6.2.1 and 6.2.2) **[read]**. Neither exists, and neither was in the checklist. `shared/legal.mjs` holds most of the facts an assessment needs.

### C16. Data sources (tracked, GO_LIVE 2.1 and 2.4)

All **[unverified]** except the code.

| Source | New since 22 December | What to do |
|---|---|---|
| The Odds API | [Terms](https://the-odds-api.com/terms-and-conditions.html) updated 31 August 2026: commercial display is fine, reselling the data is not. An extract speaks of bookmaker names used only to identify and compare, without implying endorsement | Read in full before adding a key |
| TheSportsDB | [Its docs](https://www.thesportsdb.com/documentation) offer the shared free key `123` to anyone; the "not for production" and credit rules come from others. The app uses that key by default (`scripts/lib/results.mjs:239`) and shows no credit | Add the credit; ask about the key |
| football-data.org | The [terms](https://api.football-data.org/register) ask for a "Football data provided by" credit. The app words it differently (`src/pages/Sources.jsx:168`). Nothing on commercial use | Match the exact wording; ask |
| Statarea | Its [policies page](https://www.statarea.com/help/policies) claims all rights in its databases | Ask, or have the lawyer weigh it |
| Sportskeeda | Terms still not found | Read, or switch off |
| FootballWhispers, DailySports, JohnnyBet | **The tips apply to 9 June 2026 only** (`scripts/lib/slate.mjs:100`, `:175`), so they add nothing to any day now | Remove the set: that closes this row without asking three sites |
| NVIDIA through OpenRouter | See C1 | See C1 |

### C17. Links to tips sites

Matches and tips link to the page they came from (`src/components/MatchRow.jsx:132`, `src/components/MatchDetails.jsx:313`), and Data sources links to each provider (`src/pages/Sources.jsx:137`). Such sites often
carry bookmakers' adverts and affiliate links, perhaps for operators without a South African licence **[inference; the sites were not opened]**. The app earns nothing from them and the links
are credits. Ask the lawyer in the same question as C7.

### C18. Names and logos

The app shows team and competition names as text only. No badge, crest or bookmaker logo was found, and the site's own rules block images from elsewhere (`vercel.json:47`). Using a name to say which match is meant is
usually defended as descriptive use, "consistent with fair practice", under section 34(2) of the [Trade Marks Act](https://www.saflii.org/za/legis/consol_act/tma1993121/) **[unverified]**; no case on betting or tips was found. **Keep it that way:** no logos without a licence.

### C19. Age gate (tracked, B-10)

Nothing appears before the visitor says "I am 18 or older", except support (`src/components/AgeGate.jsx`). No rule was found that asks a tips site for more **[unverified]**. POPIA adds a reason to care: a "child" is anyone under 18, and information about
children may not be processed without a parent's consent or another ground (sections 34 and 35) **[read]**. A child who clicks through and opens an account puts the site there. Sign-up itself does not repeat the question; a line in the acceptance box would.

## Unverified or open

- **Not read:** the National Gambling Act and its regulations, every provincial Act, the advertising code, the Consumer Protection, ECT, Companies and Trade Marks Acts, the 2025 POPIA and 2026 consumer regulations, the draft registry
  guidelines, and all UK and EU law. Quotes from these are not given here; the summaries come from search extracts.
- **Not found:** the page of the exact AI model in use; the NVIDIA trial terms; Sportskeeda's and TheSportsDB's terms; whether Redis's addendum covers the free plan; the responsible-gambling slogan; any South African source on push notices under
  the consumer rules, on breaks as health information, or on tips sites.
- **Conflicting:** whether the 2024 Remote Gambling Bill has lapsed.
- **Not checked:** what is set on the live site. The code's defaults are described here; the live AI model, for one, may differ.
- **Hosts to allow to settle these:** gov.za, parliament.gov.za, pmg.org.za, acts.co.za, saflii.org, ngb.org.za, thedtic.gov.za, thencc.org.za, arb.org.za, westerncape.gov.za, wcgrb.co.za, ggb.org.za, responsiblegambling.org.za, legislation.gov.uk,
  gamblingcommission.gov.uk, asa.org.uk, ico.org.uk, eur-lex.europa.eu, digital-strategy.ec.europa.eu, openrouter.ai, build.nvidia.com, vercel.com, redis.io, the-odds-api.com, football-data.org, api.football-data.org, thesportsdb.com,
  statarea.com, sportskeeda.com.

## Sources

**Read for this research**, all on inforegulator.org.za, 2026-12-28 (long documents: the parts cited):

- Protection of Personal Information Act 4 of 2013: sections 1, 11, 14, 18 to 23, 26, 27, 35, 57, 59, 69, 72, 107 and 109
- Promotion of Access to Information Act 2 of 2000: section 51 as amended
- Regulations under POPIA, 14 December 2018: regulations 2 to 4; Form 4
- Guidance notes: direct marketing (2024); information officers (2025); prior authorisation; children (2021); completing a section 22 notification
- Media statements: 7 April 2025 (reporting portal), 21 April, 2 June, 26 October, 4 December and 9 December 2026
- Draft regulations on health information, notice of 26 September 2025 (the invitation only)

**BetPredict's code and docs**, cited in place.

**Seen only as search extracts:** every other link above.

## For the owner and their lawyer

Beyond the questions already in [GO_LIVE.md](../GO_LIVE.md) 2.2. The first four affect the live site today.

1. **Close sign-ups until the privacy page is published?** (C3) Suggested: yes. *Owner.*
2. **The assistant at launch:** off, or on with a paid model that keeps nothing? (C1) Suggested: off until such a model is chosen. *Owner.*
3. **Is a written data agreement in force with Vercel on Hobby, and with Redis on the free plan?** (C2) Ask both companies in writing. If Vercel says no, 3.1 becomes a blocker whether or not the site makes money. *Owner, then lawyer.*
4. **Is a self-exclusion break "health" information?** (C6) If so: which ground in section 27, what must the form say, and is prior authorisation needed to store it abroad? *Lawyer.*
5. **Is "Today's accumulators are posted" direct marketing?** (C4, C5) If so: is the opt-in enough, must BetPredict join the opt-out registry, and which hours apply? Or launch without that notice. *Lawyer, then owner.*
6. **Does a publisher commit an offence by naming unlicensed bookmakers, or by linking to tips sites that advertise them?** (C7, C17) Would prices without names be acceptable? Until answered, leave the odds key unset. *Lawyer.*
7. **Do the ECT Act (section 43) and Consumer Protection Act apply to a free site?** (C11, C12) Must the business type, registration number and directors be shown? *Lawyer; the owner supplies the details.*
8. **Who will write the impact assessment and compliance framework?** (C15) Claude can draft the facts from the code; the information officer must own it. *Owner.*
9. **One last check of the Gazette and advertising code in the week before launch.** (C8) *Lawyer.*
10. **Remove the hand-collected tips of 9 June 2026?** (C16) Suggested: yes; nothing on the site needs them. *Owner.*

## Can be built in code now

Each is one small task. None fills in the owner's details. Those marked † change what users can do, so ask the owner first.

| # | Task | Finding | Files |
|---|---|---|---|
| 1 | Point the assistant, and the README, to the app's Responsible gambling page and the South African helpline instead of BeGambleAware.org; test that the prompt names no closed service | C10 | `server/assistant.mjs`, `README.md`, `tests/server/assistant.test.mjs` |
| 2 | † A setting that closes new sign-ups, with a plain message in the form; sign-in keeps working | C3 | `server/config.mjs`, `server/auth.mjs`, `src/components/AccountDialogs.jsx`, tests |
| 3 | Show "Do not type personal details" in the assistant panel, and title it "AI assistant" | C1, C14 | `src/components/AssistantPanel.jsx`, tests |
| 4 | † A setting that sends OpenRouter's `data_collection: "deny"` and `zdr: true` with every request, streamed or not, with a clear message when no provider qualifies. Off until a model that qualifies is chosen | C1 | `scripts/lib/openrouter.mjs`, `server/config.mjs`, `.env.example`, `tests/server/openrouter-stream.test.mjs` |
| 5 | Write the data-leak procedure: section 22's rules, the portal, what the form asks, which logs to keep, a draft message to users; leave the officer's name blank | C9 | `docs/OPERATIONS.md` |
| 6 | A site-wide notice an administrator can turn on, shown above every page, before the 18+ question and during a break | C9 | `server/admin.mjs`, `server/app.mjs`, `src/App.jsx`, `src/pages/Admin.jsx`, tests |
| 7 | Name BetPredict in each phone notice, say where to turn it off, and store the version and date of the wording agreed to; list that in the privacy facts and the export | C4 | `server/push-notices.mjs`, `server/push.mjs`, `scripts/lib/db.mjs`, `src/components/PushSwitch.jsx`, `shared/legal.mjs`, `server/account-export.mjs`, tests |
| 8 | † Narrower hours for the accumulators notice only: not from 20:00 to 08:00, on Sundays or on Saturdays outside 09:00 to 13:00 (public holidays need a list); followed-match reminders stay as they are | C5 | `server/push-notices.mjs`, `src/components/PushSwitch.jsx`, tests |
| 9 | Put the national helpline's name and number in the footer, from the existing list; leave the slogan out until confirmed | C8 | `src/App.jsx`, `src/pages/ResponsibleGambling.jsx`, tests |
| 10 | Add the Regulator's contact details and links to Forms 1 and 2 to the draft privacy page | C15 | `src/pages/Legal.jsx`, tests |
| 11 | Add empty details to ask for: kind of business, registration number, directors; optional, so a sole trader is not blocked from publishing | C11 | `shared/legal.mjs`, `src/pages/Legal.jsx`, `docs/LEGAL_PAGES.md`, `tests/scripts/legal.test.mjs` |
| 12 | Credit TheSportsDB beside the others, and use football-data.org's own credit wording once read | C16 | `src/pages/Sources.jsx`, tests |
| 13 | † Remove the hand-collected tips of 9 June 2026, their source entry and their row in GO_LIVE 2.4; first check that no stored record still needs the three names | C16 | `scripts/lib/slate.mjs`, `scripts/fetch-predictions.mjs`, `shared/sources.mjs`, `src/lib/catalog.js`, `docs/GO_LIVE.md`, tests |
| 14 | Reword the tracker's description so that it does not mention only winners | C12 | `src/App.jsx`, tests |
| 15 | Draft the facts for the impact assessment from `shared/legal.mjs`, marked as a draft for the information officer | C15 | a new file in `docs/` |
| 16 | Add the new questions here to the checklist (C2 to 3.1; C3; C4 to C6 to 2.2; C15) | all | `docs/GO_LIVE.md`, `ENTERPRISE_PROGRESS.md` |

Suggested order: 1, 3, 2, 5, then the rest.
