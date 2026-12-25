# Legal pages: privacy, terms, cookies

Drafts written from the code (iteration 134). They are not legal advice, and a South African
lawyer must read and approve them before they are published. Background and sources:
[research/2026-12-22-GO_LIVE_COMPLIANCE.md](research/2026-12-22-GO_LIVE_COMPLIANCE.md).

## Where things are

| What | Where |
|---|---|
| The text | `src/pages/Legal.jsx` |
| What is stored, by whom, for how long; the missing details; the date shown | `shared/legal.mjs` |
| Whether visitors can see the pages | `LEGAL_PUBLISHED` in `shared/pages.mjs` |

Sign in as an administrator and open **Admin**, *Legal pages*, to read the drafts and see what is
missing. For anyone else `/privacy`, `/terms` and `/cookies` do not exist. The text is not secret,
though: it is in the site's public JavaScript files.

## To publish

1. Fill in every `value` in `DETAILS` (`shared/legal.mjs`). Each says whether you or your lawyer supplies it.
2. Have the lawyer approve the text, and put any changes in `src/pages/Legal.jsx`.
3. Set `LEGAL_UPDATED` to the date of the final text.
4. Set `LEGAL_PUBLISHED` to `true`, and add `privacy|terms|cookies` to the page list in `vercel.json`.
5. Add the three paths to the page lists in `e2e/smoke.mjs`, `e2e/a11y.spec.mjs`, `e2e/mobile.spec.mjs` and
   `e2e/vitals.spec.mjs`.

The tests fail if a detail is still missing or `vercel.json` does not match. The pages then open for
everyone, before the 18+ question and during a break too, with links at the foot of every page.

## Not covered

- A PAIA manual, which South African law asks for separately. The Information Regulator has a template.
- Asking people to accept the terms when they sign up, and again when they change.
- A tool to correct an account's email address, and a time limit for accounts nobody uses.
