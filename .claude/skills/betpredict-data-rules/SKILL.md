---
name: betpredict-data-rules
description: The rules for BetPredict's data sources, model files, AI allowance and compliance-sensitive content. Read before touching a scraper or results source (scripts/lib/*), the model pipeline (scripts/model-fit.mjs, config/models), AI summaries or the assistant, bookmaker names or odds display, or anything a user's data passes through.
---

# Data, sources and compliance rules

## Owner-only data

- **Claude never fetches football-data.co.uk.** The owner runs `npm run history:load` and
  `npm run model:fit` on their own machine (OPERATIONS.md, "Weekly model refit").
- Do not commit `config/models/football-dc.json` or the football-data CSVs. A model file is
  committed only when a division gets a `model` verdict (register: "Needs live data ...").

## Sources and their terms (docs/research/2026-12-22-GO_LIVE_COMPLIANCE.md)

- **Blocking go-live:** bettingexpert's terms (§12) prohibit all scraping; SoccerVital's forbid
  reproducing the service; SportsMole's allow personal, non-commercial use only. They need
  written permission or must be switched off before a public launch (owner's decision).
- football-data.org asks for attribution (its terms, clause 7.1); Data sources
  shows it (iteration 121); keep it there.
- Enforced in code since iteration 79: these sources carry `use: 'restricted'` in
  `shared/sources.mjs` and `sourceGate` keeps them off unless `SOURCE_TERMS=personal` or
  `SOURCES_PERMITTED` lists them. Any new code that reads a source (slate build, settlement,
  backfill) must go through `sourceGate(id, { env })`; never fetch a restricted host directly.
- Do not add a new scraped source without reading its terms, recording them in `terms`, and
  setting `use: 'restricted'` if they forbid this use.

## Grading and results

See `betpredict-settlement`: grade only when the final score settles a pick for certain,
otherwise void.

## AI allowance

The free OpenRouter model allows about 50 requests a day, shared by the day's ticket summaries
(`ACCA_AI_MAX`, 11), mixed-batch summaries (`ACCA_MIXED_AI_MAX`, 4 per batch, up to 6 batches)
and the assistant. Any new AI use must fit that budget or have its own setting and limit. The AI
only describes legs; it never picks, adds or removes a selection, and never gives staking advice.

## Responsible gambling and users' data

- No urgency, "dropping odds" prompts, loss-chasing nudges, guaranteed-outcome wording or stake
  suggestions. Respect self-exclusion breaks everywhere (UI, API and the
  stored files under `/data`), and after a restore (`npm run redis:keep-breaks`).
- Notices (`shared/notices.mjs`; to a phone, `server/push-notices.mjs`): facts only, off until asked for, none during a
  break, at night or after a tracked bet lost. A new kind keeps every one of these, in the app and on the phone.
- The monthly limit (`shared/spend-limit.mjs`) blocks nothing, is never shown as money "left", and its amount stays out of
  logs and the administrators' list.
- Showing named bookmakers is a legal question in South Africa (National Gambling Act s15):
  do not add affiliate links or new bookmaker promotion without the owner's go-ahead.
- POPIA/GDPR: personal data stays out of logs and metric labels; no third-party scripts,
  analytics or trackers without the owner's decision (they would need a consent notice).
- A new browser key, cookie, stored record or company that receives data must be added to
  `shared/legal.mjs` (the privacy and cookies pages and the PAIA manual); a test checks the first three. Never fill in a
  gap in `DETAILS` by guessing: the owner or their lawyer supplies it (`docs/LEGAL_PAGES.md`).
- A new kind of per-user record must be added to `deleteUser` (`scripts/lib/db.mjs`) and to
  "Download my data" (`server/account-export.mjs`), secrets excepted.
- Free vs Pro tiers wait for go-live (`betpredict-iteration`).
