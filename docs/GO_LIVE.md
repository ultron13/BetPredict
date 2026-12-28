# Go-live checklist

What must happen before BetPredict is opened to the public, in the order to do it. Written 27 December
2026 (iteration 153). It gathers the open items of the register (`ENTERPRISE_PROGRESS.md`), the
[compliance research](research/2026-12-22-GO_LIVE_COMPLIANCE.md), [LEGAL_PAGES.md](LEGAL_PAGES.md) and
[OWNER_ACTIONS.md](vercel/OWNER_ACTIONS.md).

**This is not legal advice.** Where it says "lawyer", ask a South African gambling and privacy lawyer.

**How to use it.** Work down the steps; those in one stage can run side by side. Tick a box here when
the "Done when" is true. **Blocker** means do not launch without it. Never put a password, key or
token in this file: the repository is public.

| Stage | What | Who | Can start |
|---|---|---|---|
| 1 | Decisions | you | now |
| 2 | Questions sent out | you | now; answers can take weeks |
| 3 | Safe hosting | you, then Claude | now |
| 4 | Legal pages | you and the lawyer | after 1 |
| 5 | Changes to the site | Claude | after 1 and 2 |
| 6 | Final checks | you and Claude | after 3 to 5 |
| 7 | Free and Pro plans | Claude, then you | last |

The site already answers at https://betpredict-xi.vercel.app to anyone who has the address. If any
blocker worries you or the lawyer before launch, ask Claude how to close it to the public meanwhile.

## 1. Decisions (you)

- [ ] **1.1 Who runs BetPredict. Blocker.** The registered name of the person or company, its physical
  and postal address, a phone number, and an email address for privacy requests. *Holds up:* 2.2, 2.3, all of 4.
- [ ] **1.2 In which countries it is offered. Blocker.** Suggested: South Africa only at first. Every other
  country has its own gambling-advertising and privacy rules. *Holds up:* 2.2, 5.1.
- [ ] **1.3 When an unused account is deleted. Blocker** for the privacy page. Suggested: 24 months. Nobody
  is warned, as the site cannot send email. *Done when:* you have told Claude the number.
- [ ] **1.4 How long server logs are kept. Blocker** for the privacy page. Suggested: 30 to 90 days
  ([SECURITY.md](SECURITY.md)). The hosting plan (3.1) limits what is possible.
- [ ] **1.5 Whether to pay for an email service.** Without one, someone who forgets their password cannot get
  back in, and addresses are not checked. Not a legal blocker; decide knowingly.
- [ ] **1.6 A domain name.** Optional: the `vercel.app` address keeps working. Choose it before launch if you
  want one: a new address signs everyone out, and phone notices and installed apps stay with the old one.

## 2. Questions to send out (you)

Send these first: other people's answers take the longest.

- [ ] **2.1 The sources whose terms forbid this use. Blocker.** BetPredict keeps these three off:

  | Source | Its id | What its terms say |
  |---|---|---|
  | bettingexpert | `bettingexpert`, `bet` | all scraping is prohibited (§12) |
  | SportsMole | `sm` | personal, non-commercial use; anything else needs written consent |
  | SoccerVital | `sv` | no part of the service may be reproduced |

  For each: ask for written permission, or leave it off for good. *Done when:* every one has a yes in writing
  (keep the letter; Claude then lists its id in `SOURCES_PERMITTED`) or a decision to do without.
  `SOURCE_TERMS=personal` must not be set on the live site.
- [ ] **2.2 The lawyer. Blocker.** One appointment can cover:
  - May the site show prices and names of bookmakers not licensed in South Africa, without links? Is that
    promoting unlawful gambling (National Gambling Act, section 15, and the provincial Acts)?
  - Is confirming "I am 18 or older" enough for a site that takes no bets? What warning must every page carry?
  - May information be kept in the United States and France (POPIA, section 72)? Are the terms of Vercel and Redis enough?
  - May a blocked account be kept without limit, so that its owner cannot register again?
  - May the site show tips and results gathered from other sites that do not forbid it?
  - The draft pages, and the questions listed in [LEGAL_PAGES.md](LEGAL_PAGES.md).
- [ ] **2.3 Register the information officer. Blocker.** Free, online, with the
  [Information Regulator](https://eservices.inforegulator.org.za/). It is the head of the business unless you
  appoint someone; a person outside South Africa needs a deputy there. *Needs:* 1.1.
- [ ] **2.4 The sources still running. Blocker: read the terms, or switch the source off.** Admin, *Sources* turns off
  those listed there.

  | Source | What is open |
  |---|---|
  | Sportskeeda (`sk`) | terms never read |
  | FootballWhispers, DailySports, JohnnyBet (`curated`) | terms never read; a small set collected by hand |
  | Statarea (`sa`) | read on 7 December 2026; nothing found against the free page. Read again and save a dated copy |
  | football-data.org (`footballdata`) | does the free plan allow a public or paid site? The credit it asks for is shown. Ask info@football-data.org |
  | TheSportsDB (results) | its terms describe the free key as for development; a paid key is likely needed |
  | football-data.co.uk (model history) | publishes no licence; ask before a model fitted on it goes live |

- [ ] **2.5 The AI service.** What may OpenRouter and the company behind the free model keep or learn from people's
  questions? Some free models keep them for training. *Done when:* you know the answer for the model in use, or
  Claude has moved the assistant to one that keeps nothing. **Blocker** for the assistant, not for the site.

## 3. Safe hosting (you, then Claude)

- [ ] **3.1 A Vercel plan that allows this. Blocker once the site makes money.** The site runs on Hobby, which Vercel's
  [terms](https://vercel.com/legal/terms) limit to personal or non-commercial use. Paid plans, affiliate links,
  adverts, or paying someone to build it all count or may count. *Done when:* the project is on Pro, or Vercel has
  confirmed in writing that Hobby is fine.
- [ ] **3.2 A database that survives a restart. Blocker.** *You decided on 27 December 2026 to leave this until the app is fully built.* Production uses a free Redis Cloud plan that keeps everything
  in memory only. A restart loses every account, saved bet **and self-exclusion break** made since the daily
  04:15 backup. Choose one of the two paid options under OA-11 in [OWNER_ACTIONS.md](vercel/OWNER_ACTIONS.md);
  Claude then moves the data. *Done when:* the plan has persistence on and a restore has been rehearsed on it.
- [ ] **3.3 Be told when it is down.** Point an uptime monitor at `/api/health` and alert when it is not 200 or its text contains
  `"breach"` ([OPERATIONS.md](OPERATIONS.md)). A free one will do.
- [ ] **3.4 Two-step sign-in for administrators.** Turn it on for your own account (Account settings), store the
  recovery codes safely, then ask Claude to set `ADMIN_REQUIRE_MFA=1`.
- [ ] **3.5 Bookmaker prices, if the lawyer allows them (2.2).** The live site has no `THE_ODDS_API_KEY`, so it shows
  none from that service. With a key it can also mark value picks. Add the key in Vercel yourself, never in a chat.

## 4. The legal pages (you and the lawyer)

Drafts exist for privacy, terms, cookies and the PAIA manual. Sign in and open **Admin**, *Legal pages*.

- [ ] **4.1 Fill the 18 gaps. Blocker.** All are listed in `DETAILS` in `shared/legal.mjs`: yours come from stages 1 and
  2, the rest from the lawyer. Give them to Claude, who enters them exactly as given and never guesses one.
- [ ] **4.2 The lawyer approves the text. Blocker.** The approval and its date are one of the gaps.
- [ ] **4.3 Publish.** Claude follows "To publish" in [LEGAL_PAGES.md](LEGAL_PAGES.md). From then on new accounts must
  accept the terms, and existing ones are asked once.
- [ ] **4.4 Keep a printed copy** of the PAIA manual, and the Regulator's guide in two official languages, at your address.

## 5. Changes to the site that wait for the answers (Claude)

- [ ] **5.1 What visitors from other countries see** (1.2, 2.2): the whole site, no bookmaker names, or nothing.
  Not built. **Blocker** if the lawyer says bookmakers may not be shown.
- [ ] **5.2 The warning text on every page,** if the lawyer or the National Responsible Gambling Programme asks for set wording.
- [ ] **5.3 What to do after a data leak. Blocker.** Who tells the Regulator (on its eServices portal, since 1 April 2025) and
  the people affected, and what to collect. Not written; needs the name from 2.3.
- [ ] **5.4 Replacements for sources that stay off** (2.1, 2.4). Fewer sources mean fewer matches and tips.
- [ ] **5.5 Password reset and email checks,** if you chose an email service (1.5).

## 6. Final checks, in the last week

- [ ] **6.0** An independent audit says nothing Critical or High is open. In a **new** session, ask Claude for a release audit
  (`.claude/skills/release-audit/`): it reports and changes nothing, and sends you the report. *You, then Claude*
- [ ] **6.1** Restore the newest backup into an empty database and compare ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)). *Claude*
- [ ] **6.2** `npm run verify`, all browser tests and `npm run smoke:prod` pass on the version going live. *Claude*
- [ ] **6.3** Use it on your own phone and a computer: register, save a bet, get a notice with the site closed, download
  your data, delete that account. *You*
- [ ] **6.4** Someone who uses a screen reader tries the main pages; only automatic checks have been done. *You find them*
- [ ] **6.5** Start a break on a test account and check that every page and notice stays shut. It cannot be ended early,
  so do not use your own account. *You*
- [ ] **6.6** Every box marked **Blocker** above is ticked. *You*

Not needed for launch: the football model. It is published only once it proves itself against the
bookmakers, about mid to late January 2027 for the English Premier League, from your weekly refit.

## 7. Free and Pro plans (last)

You decided on 18 December 2026 that these come last, once the site is fully operational. The list is under "Final phase" in
`ENTERPRISE_PROGRESS.md`. They need a payment provider, prices, 3.1 and 1.5 done, and the lawyer's view on selling
tips (refunds, consumer law, tax). A break must also stop payments.
