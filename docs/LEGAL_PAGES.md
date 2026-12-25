# Legal pages: privacy, terms, cookies, PAIA manual

Drafts written from the code (iterations 134 and 137). They are not legal advice, and a South African
lawyer must read and approve them before they are published. Background and sources:
[research/2026-12-22-GO_LIVE_COMPLIANCE.md](research/2026-12-22-GO_LIVE_COMPLIANCE.md).

## Where things are

| What | Where |
|---|---|
| The text | `src/pages/Legal.jsx` |
| What is stored, by whom, for how long; the missing details; the date shown | `shared/legal.mjs` |
| Whether visitors can see the pages | `LEGAL_PUBLISHED` in `shared/pages.mjs` |

Sign in as an administrator and open **Admin**, *Legal pages*, to read the drafts and see what is
missing. For anyone else `/privacy`, `/terms`, `/cookies` and `/paia` do not exist. The text is not secret,
though: it is in the site's public JavaScript files.

## To publish

1. Fill in every `value` in `DETAILS` (`shared/legal.mjs`). Each says whether you or your lawyer supplies it.
2. Have the lawyer approve the text, and put any changes in `src/pages/Legal.jsx`.
3. Set `LEGAL_UPDATED` (`shared/legal.mjs`) and `TERMS_VERSION` (`shared/pages.mjs`) to the date of the final text.
4. Set `LEGAL_PUBLISHED` to `true`, and add `privacy|terms|cookies|paia` to the page list in `vercel.json`.
5. Add the four paths to the page lists in `e2e/smoke.mjs`, `e2e/a11y.spec.mjs`, `e2e/mobile.spec.mjs` and
   `e2e/vitals.spec.mjs`.

The tests fail if a detail is still missing or `vercel.json` does not match. The pages then open for
everyone, before the 18+ question and during a break too, with links at the foot of every page.

## Accepting the terms

From then on (iteration 136) a new account must tick a box to accept the terms, and every existing account
is asked on its next visit; until it accepts, it sees that question instead of the pages. The legal and
support pages, account settings and sign-out stay open. A running break comes first. Each account keeps
the versions it accepted and when; "Download my data" includes them.

When the terms change later, always set `LEGAL_UPDATED`. Set `TERMS_VERSION` to the same date only if
people must accept again: every account is then asked. Correcting a typo does not need that.

The app asks; the API does not refuse an account that has not accepted yet, since signed-out visitors can
read the same predictions.

## The PAIA manual

`/paia` is the manual that section 51 of the Promotion of Access to Information Act asks of a private
body. It follows the Information Regulator's template, part by part, and shows the same lists of records and companies
as the privacy page, so the two cannot differ.

What it says about the law was read on 25 December 2026 on the Regulator's own site:

| What | Read in |
|---|---|
| The parts of the manual, and where it must be available | [Template for private bodies](https://inforegulator.org.za/wp-content/uploads/2020/07/PAIA-Manual-Template-Private-Body.pdf) (October 2021) |
| Small companies were exempt only until 31 December 2021; since 1 January 2022 every private body needs one, a sole proprietor included | [Guide to PAIA](https://inforegulator.org.za/wp-content/uploads/2020/07/PAIA-Guide-English_20210905.pdf) (September 2021), 9.2.3 to 9.2.6 |
| 30 days to answer, extended once by at most 30; no internal appeal; 180 days to complain or go to court | The same guide, 16.1.5, 22.1.2, 23.3 and 24.2 |
| R140 request fee, R2 a page | [Fees](https://inforegulator.org.za/paia-fees-structure-2/), private bodies |
| Form 2 for a request; Form 5 for a complaint | [Forms](https://inforegulator.org.za/paia-forms/) |

For the lawyer to check:

- The wording of section 51 itself. The Regulator's site did not show the text of the Act; the manual follows the template.
- Whether any exemption has been given since the guide. None was found.
- Whether someone asking for their own information pays the R140. The fee list says every requester;
  the manual says only that we *may* ask for it, and that "Download my data" is free.

After publishing: keep a printed copy, and the guide in two official languages, at the business address
for reading in office hours. The manual promises both.

## Accounts nobody uses

The privacy page must say when an unused account is deleted. **You choose the period:** set
`UNUSED_ACCOUNT_MONTHS` in `shared/legal.mjs` to a whole number of months, 12 or more. The pages then state it, and
the daily job starts deleting. While it is `null` the job deletes nobody.

- **What counts:** the last sign-in, plus the 30 days a sign-in lasts. With 24 months, an account goes about
  25 months after its last sign-in. An account whose sign-ins were not recorded yet counts from the job's first run.
- **Never deleted:** administrators, blocked accounts (their address could otherwise register again), accounts
  on a break, and accounts still signed in.
- **What goes:** the account and everything it saved, at once. It stays in the daily backups for about 30 days.
- **Nobody is warned:** BetPredict cannot send email yet. That is why the period should be long; 24 months is
  the suggestion.
- **At most 50 a day**, longest unused first, so a mistake cannot empty the site in one night. Each deletion is
  logged as `account_deleted` with `reason: unused` and the account number.
