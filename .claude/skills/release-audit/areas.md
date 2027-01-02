# The areas, most important first

For each: what must be true, where to look, and what to try. Record what you ran, not only what you found.

## 1. Grading and the track record

**A grade is right, or the pick is void or pending.** Rules: `betpredict-settlement`.

- Look: `shared/predictions.mjs`, `shared/slip.mjs`, `scripts/settle.mjs`, `scripts/lib/results.mjs`,
  `scripts/lib/settlement.mjs`, `scripts/lib/pick-lock.mjs`, `scripts/lib/stats.mjs`, `scripts/lib/track-record.mjs`.
- Try, working each answer out by hand first: quarter lines, combined picks, half-time and corner markets, extra time and
  penalties, postponed and abandoned matches, the same teams on two days, two sports with the same names, a pick changed
  after kick-off, two sources that disagree, settling twice.
- Tips, tickets, tracked bets and the published hit rate must agree. Recount one rate from the settled picks behind it.

## 2. The numbers people see

**Every chance, price and amount is what it says it is, and says when it is an estimate, old or missing.**

- Look: `shared/odds.mjs`, `shared/value.mjs`, `shared/acca-math.mjs`, `shared/money.mjs`, `shared/metrics.mjs`,
  `shared/match-combos.mjs`, `scripts/lib/models/football-model.mjs`, `src/lib/format.js`.
- Try: recompute one of each by hand from the API's answer; all three odds formats; no price; one bookmaker; a failed
  source; yesterday's data; an empty day. The model must show nothing until it has passed its test.
- No sentence may be false in an empty, failed or offline state. No match may be in two of a day's combos.

## 3. Breaks, limits and responsible gambling

**A break cannot be shortened, avoided or forgotten, and nothing here pushes anyone to bet.**

- Look: `shared/self-exclusion.mjs`, `server/auth.mjs`, `server/app.mjs`, `server/push-notices.mjs`, `shared/notices.mjs`,
  `src/components/SelfExclusion.jsx`, `src/components/SpendLimit.jsx`, `src/pages/ResponsibleGambling.jsx`.
- Try, with a break running: every API route, signed in and out, another tab, the offline copy, phone notices, a shared
  link, a deleted account signing up again, two breaks at once, and restoring a backup made before the break.
- Read the wording for urgency, certainty, chasing losses and stake advice. Help must be reachable from every page.

## 4. Accounts and private data

**Nobody reads or changes another person's data, and people can take theirs out or delete it.**

- Look: `server/auth.mjs`, `server/mfa.mjs`, `server/accumulators.mjs`, `server/conversations.mjs`, `server/admin.mjs`,
  `server/account-export.mjs`, `server/unused-accounts.mjs`, `scripts/lib/db.mjs`, `shared/logger.mjs`.
- Try: list every route and call each signed out, as another member and as an administrator; a request without the
  `X-Requested-With` header; an old session after a password change; a second-factor code twice. Compare every key in
  `docs/DATABASE.md` with what the export contains and what deletion removes. Read the logs a run produced.

## 5. Data sources and what may be shown

**No forbidden source is read, and each one used is credited as its terms ask.** Rules: `betpredict-data-rules`.

- Look: `shared/sources.mjs`, `scripts/lib/http.mjs`, `scripts/lib/providers.mjs`, `scripts/fetch-predictions.mjs`.
- Try: follow every path to a restricted host (slate, settlement, backfill, manual commands) and show it passes
  `sourceGate`. Check that a broken or hostile page cannot put a false match or script on the site.

## 6. Keeping data

**What a person saved survives a restart, a bad deploy and two changes at once.**

- Look: `scripts/lib/db.mjs`, `scripts/lib/store.mjs`, `server/backup.mjs`, `scripts/redis-dump.mjs`, `scripts/migrate.mjs`.
- Try: dump your local Redis, restore it into an empty one, and compare the counts and one account. Two edits at once.
  Stop Redis in the middle of a save. Work out how much would be lost today, breaks included.

## 7. The daily run and bad days

**Each day appears without anyone's help, and one failure does not spoil the rest.**

- Look: `server/cron.mjs`, `vercel.json`, `server/refresh.mjs`, `server/auto-update.mjs`, `server/slo.mjs`.
- Try, with fixtures: a source that hangs, returns nothing or changes shape; the lock held; a job that runs out of time;
  Redis down; midnight in Johannesburg and in UTC; the end of the month. What does a visitor read in each case?

## 8. Attack and abuse

**A stranger cannot run up cost, change what others see, or run code.**

- Look: `server/bot-guard.mjs`, `server/rate-store.mjs`, `server/security-headers.mjs`, `server/assistant.mjs`,
  `server/slip-tools.mjs`, `server/share.mjs`, `.github/workflows/`.
- Try locally: markup in every stored field, oversized and malformed bodies, a forged client address, a guessed cron key,
  instructions to the assistant hidden in a match name or a saved bet. Run `npm audit --omit=dev`.

## 9. Running it

**The owner can tell that it is broken, and put it right from the documents alone.**

- Look: `docs/OPERATIONS.md`, `docs/VERCEL_ROLLBACK.md`, `server/config.mjs`, `.env.example`, `server/metrics.mjs`.
- Try: follow two of the runbook's incidents word for word. Start the server with each required setting missing. Check
  that every alert named can fire.

## 10. Growth

**It keeps working within the plans it runs on.** Use figures from the documents or measured locally; never load the live site.

- Look: `config/budgets.json`, `docs/VERCEL_ARCHITECTURE.md`, `docs/VERCEL_DATABASE.md`.
- Try: which limit is reached first as accounts, saved bets and days grow? Which routes read every record?

## 11. Using it

**Someone new can find, understand and check a pick on a phone, with a keyboard or a screen reader.**

- Look: `src/pages/`, `e2e/a11y.spec.mjs`, `e2e/mobile.spec.mjs`.
- Try each page at 320, 375 and 1280 px, at 200% zoom, with the keyboard only, in light and dark, and with the API failing.
  Is what a page says about itself true? Say what only a person with the real device could check.

## 12. Tests

**A test fails when the promise is broken.**

- Run `npm run verify` and the browser tests. Then, in the clone, break one rule in each of areas 1 to 4 and see whether a
  test notices. A promise that no test holds is a finding.

## Faults that have come back here

Look for these everywhere, not only where they were found.

- **Part of a pick is graded as if it were the whole**, or two graders disagree on one bet.
- **Fixed where it was found, and nowhere else**: one market, one reader or one script mended while its neighbours keep the
  fault. It happened four times with conditions on a pick (iterations 86, 200, 215, 217). Try the last audit's example everywhere.
- **The right team, the wrong match**: another day, another competition, another sport.
- **Read, then write**: two requests at once and the later one undoes the first.
- **A job skipped in silence** because a lock was held or the time ran out.
- **A list of places that is one short**: a rule added to the main path and missed in settlement, export, deletion, notices or offline.
- **A sentence that is false when something is missing**: "none", "0" or "being tested" where the truth is "could not be read".
- **Focus lost** when a button or dialog removes itself, or news that only a screen reader hears.
