---
name: betpredict-full-review
description: Run a comprehensive review of BetPredict with four background research agents (code review, UX and accessibility, product features against competitors, go-live compliance), then merge their findings into the register in ENTERPRISE_PROGRESS.md. Use when the user asks for a full review, "what can we still add or improve", or research before go-live. For a verdict on whether it is ready to release, use release-audit.
---

# Full review with research agents

The user asked for this explicitly on 2026-12-22, so spawning agents is expected here. Start all
four in one message, in the background, each with a fresh context; keep working meanwhile.

## Common brief (put it in every prompt)

- Repo `/home/user/BetPredict`; it is a predictions/tips site that never places bets.
- Read the register at the top of `ENTERPRISE_PROGRESS.md` first; do not report tracked or
  accepted items. Free vs Pro tiers are deferred: do not propose them.
- Write **only** `docs/research/<YYYY-MM-DD>-<TOPIC>.md`; change no other file; never commit.
- Follow `.claude/skills/research/SKILL.md` for sources and the file shape. Never invent a
  citation or number; mark unreadable sources **unverified** and list the hosts to allow.
- Do not fetch football-data.co.uk. Scratch work goes in the session's scratchpad.
- Final message: the top findings in a few lines and the file path.

## The four agents

1. **CODE_REVIEW**: correctness of settlement, grading, money/odds maths, dates and time zones,
   stats; security (auth, CSRF, MFA, authorization per route, scrapers, the assistant's tools);
   reliability (timeouts, Redis, locks, Vercel cron); performance; frontend state; vacuous tests.
   Each finding: file:line, failure scenario, severity P0-P3, confidence (run / read /
   plausible), fix. Prefer 15 solid findings over 50 weak ones; keep reproduction scripts.
2. **UX_REVIEW**: build, serve the e2e server, drive every page with Playwright (Chromium at
   `/opt/pw-browsers/chromium`) at 375x812 and 1280x800; clarity of probabilities, odds, EV,
   yield, CLV; responsible-gambling tone; keyboard, focus, dialogs, contrast, 320 px and 200%
   zoom, reduced motion; empty, loading and error states (block `/api` routes); navigation.
3. **PRODUCT_FEATURES**: what comparable tipster, prediction and odds products offer and how
   they show trust (verified records, timestamps, CLV); a ranked backlog with value, effort for
   this codebase, responsible-gambling risk, dependencies.
4. **GO_LIVE_COMPLIANCE**: research for the owner and their lawyer (say it is not legal
   advice): South Africa (National Gambling Act, advertising code, POPIA), UK and EU next, the
   data sources' terms, AI disclosure, cookie consent; end with "For the owner and their lawyer"
   and "Can be built in code now".

## Afterwards

1. Check the top findings yourself (run the reproduction scripts) before relying on them.
2. Commit the four files (`docs(research): ...`) and add each confirmed, untracked finding to the
   register in its group (decisions, live data, deployment, code debt), with the file as source.
3. Tell the user the top items across all four, which are confirmed, and propose the order to
   fix them (P1 correctness first).
