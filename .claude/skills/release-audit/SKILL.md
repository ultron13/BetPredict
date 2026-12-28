---
name: release-audit
description: Independently audit the whole of BetPredict and say whether it is ready to go live - grading and track record, the numbers shown, breaks and responsible gambling, accounts and privacy, data sources, recovery, the daily pipeline, security, operations and usability. Use before a release or go-live, or when asked for a full audit, a release audit, "is it ready" or a production-readiness review. It reports and fixes nothing; to fix, use betpredict-iteration; for ideas and competitors, use betpredict-full-review.
---

# Auditing a release

One question: **can people rely on BetPredict in public, and if not, what stops it?** A wrong grade or a misleading
number, a break that lets someone back in, and one account's data reaching another matter more than everything
else. Ten findings that are real are worth more than a hundred that might be.

Whoever built it should not be the one to audit it. Start in a fresh session, or give the work to an agent that did
not write the code. If neither is possible, say so in the report.

## Rules

- **Change nothing in the product**, and commit, push and open nothing. Work in a separate clone at the commit being
  audited, and record that commit. Breaking code there to see a test fail is fine; put it back.
- **The repository is public.** Everything written goes in a folder named `betpredict-audit` *beside* the clone, never
  inside a checkout, an issue or a pull request. A cloud session loses that folder when it ends, so send the report to
  the owner. A vulnerability goes the way `docs/SECURITY.md` says: privately to the owner.
- **Run it, do not only read it**, on the local stack below.
- **The live site is only looked at**: `npm run smoke:prod` and a few pages in a real browser. No sign-up, no writes, no
  load, no break (it cannot be ended early), no made-up User-Agent to pass the bot guard. Never connect to its database.
- **No calls to the data sources.** Do not run `npm run fetch`, `settle`, `history:load` or `model:fit`: some sources
  forbid it, and football-data.co.uk is for the owner only (`betpredict-data-rules`). Use the fixtures in `tests/`.
- **Never print a real secret or a person's data.** Give its place and its kind.
- **Invent nothing**: no line numbers, results, CVEs, laws or capacity figures. "Not checked" is a good answer. Law is for
  the lawyer: report what the site does, not whether it is legal.

Do not stop to ask between areas. Stop for what could destroy data, cost money, or reach outside this machine.

## The local stack

From the clone, after `npm ci`. Do not copy a `.env` into it: it could point at the live database.

```bash
npm run build
E2E_PORT=4401 node e2e/server.mjs
```

That is the real app with sample data, in memory. For what depends on Redis, start your own on a spare port and stop only that one:

```bash
redis-server --port 6399 --save "" --appendonly no
REDIS_TEST_URL=redis://127.0.0.1:6399/15 npm test
```

## Steps

1. **Read the claims**: `README.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/OPERATIONS.md`,
   `docs/BACKUP_AND_RECOVERY.md`, `docs/GO_LIVE.md`, and what the site itself promises (`src/pages/HowWeGrade.jsx`,
   `src/pages/Numbers.jsx`). They are to be tested, not believed. Code that disagrees with a document is a finding.
2. **Set aside what is known and what is decided**: the register at the top of `ENTERPRISE_PROGRESS.md`, the boxes in
   `docs/GO_LIVE.md`, and the owner's decisions (Free and Pro last; the paid database once the app is fully built; the
   model off until it passes its test). List each once. It is a finding only if it is worse than they say. Leaving
   something for later does not make it safe: an open **Blocker** still counts in the verdict.
3. **Compare with the last audit**, if the owner has a report, and with the newest reviews in `docs/research/`. Test again
   each finding called fixed. List what changed since that commit, and begin there. Areas 1 to 4 are still done whole:
   a small change can break an old guarantee.
4. **Go through [the areas](areas.md) in order.** After each, save the findings and the coverage before starting the
   next. If they exist for this commit already, carry on from them. Short of time, cut from the bottom and say so.
5. **Try to disprove each finding** before writing it down: a check in another layer, a test, a recorded decision. Have
   another agent try to refute every Critical and High, if you can.
6. **Write [the report](report.md).** Open every line it cites, and check that the verdict follows from the findings.
7. **Answer** the owner in plain words: the verdict, the Critical and High findings in a line each, what is new or fixed
   since last time, and what was not checked.

A kind of fault that turns up twice belongs in the list at the end of the areas. Propose it; adding it is a change
of its own (`maintain-skills`).
