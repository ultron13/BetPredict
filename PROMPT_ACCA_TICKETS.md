# Ralph task: multiple accumulator tickets per size, mixed sports

Follow the iteration protocol in `PROMPT.md` §0: orient, baseline, tests first, implement,
`npm run verify`, update `BUILD_STATUS.md` and `TEST.md`, commit, stop. Also follow its
non-negotiable rules in §4. This file replaces PROMPT.md's backlog for this loop only: work
only on the task below.

> **Done (loop 3, 2026-12-05); extended 2026-12-07.** Sizes 2, 4 and 5 were added (11 sizes, 66
> tickets; the page still opens on 6), so `ACCA_AI_MAX` now defaults to 11. Repetition fixes and
> the AI-summary retry are ACCA-T-11..15 in `TEST.md`. The numbers below are the original brief;
> `README.md` → *BetPredict accumulators* describes the current rules.

## Goal

Today the Accumulators page (`/accumulators?size=N`) shows **one** ticket per size (6, 8, 10,
13, 16, 20, 25 and 30). Change it so that each size offers **6 different tickets**, and tickets
mix **sports** as well as markets. For example, one ticket can hold football, ice hockey and
handball legs. The current slate supports this: 483 eligible legs across 265 open matches in
8 sports.

## Rules for the tickets (`shared/accumulators.mjs`)

1. **Real legs only.** Use `legCandidates` (real tips, gradable) with one leg per match and no
   settled matches. Never invent a leg to reach 6 tickets.
   - *Decision (iteration 1, 2026-12-05):* once the retired model is hidden, only 2 legs on the
     2026-12-04 slate have a probability estimate. So a leg qualifies if its estimate is ≥ 50 %,
     **or** it has no estimate but at least one expert source backs it. A leg without an
     estimate stores `prob: null`. A ticket with any such leg has combined chance, fair odds and
     band set to null, and the UI shows "Not available".
   - Legs with an estimate below 50 % stay excluded.
2. **Six per size, deterministic.** `TICKETS_PER_SIZE = 6`. The same slate always gives the
   same tickets.
3. **Different, not cosmetic.** No two tickets of the same size have the same set of matches.
   Where the pool allows, two tickets of the same size share at most `floor(size / 2)`
   matches. Build ticket k greedily, penalising matches already used by tickets 1…k−1 of that
   size, and relax the overlap limit only when the pool runs out. Record `overlapMax` on each
   ticket.
4. **Mixed sports.** Real legs exist today almost only in football (40 matches, plus 1
   basketball), because no Odds API key is set. Mixing is therefore enforced by rule, and becomes
   visible once more sports have predictions (widen the Odds API sport groups, rugby included,
   in `scripts/lib/odds-api.mjs`; this needs `THE_ODDS_API_KEY`). When at least 2 sports have candidates, every ticket includes at least 2
   sports, and no single sport takes more than two-thirds of a ticket's legs unless the pool
   forces it (record that as `sportCapRelaxed: true`). Keep the existing rule that no market
   group takes more than half the legs.
5. **Ticket identity.** Each ticket stores `id` (`<date>-<size>-<n>`), `ticket` (1–6), a short
   neutral `label` describing how it was built (e.g. "Strongest legs", "Widest sport mix";
   never "safe", "banker" or "sure"), `sports` counts, `markets` counts, combined chance and
   band, "1 in N", and the existing fields.
6. **Shortfalls are honest.** If a size cannot produce 6 distinct tickets, build as many as
   it can and store `ticketsBuilt` and `reason`. The page says "4 of 6 tickets: only N
   qualifying matches".
7. **Backward compatible.** Old slates have one accumulator per size and no `ticket` field.
   Normalise them on read as ticket 1 of 1. Grading (`gradeAccumulator`) and `accumulatorStats`
   work per ticket. The 31-day track record per size counts every ticket and also reports
   `tickets`.
8. **AI summaries** (`scripts/lib/acca-ai.mjs`): 48 sequential free-tier calls are too many.
   Summarise at most `ACCA_AI_MAX` tickets (env, default 8: ticket 1 of each size). The other
   tickets show "No AI summary for this ticket". Document `ACCA_AI_MAX` in `.env.example` and
   the README.

## UI (`src/pages/Accumulators.jsx`)

- Size tabs stay. Under them, a **ticket switcher** (Ticket 1–6, keyboard accessible,
  `aria-pressed` or tabs) is stored in the URL as `?size=6&ticket=2`. Each ticket shows its
  label, sport chips (e.g. "⚽ 3 · 🏒 2 · 🤾 1"), market chips, combined chance and band, the
  legs table, and its **own** working Copy selections, Open in builder and Track as placed.
- Optional: a compact "All 6 tickets" overview row (legs, sports, chance) that jumps to a
  ticket.
- 18+ and responsible-gambling notice as today. No "safe" wording. Every control works.

## Assistant context

`describeAccumulators` in `server/assistant.mjs` must stay bounded: list every ticket briefly
(size, ticket, chance band, sports), not every leg, so prompts stay small.

## Rebuild without re-scraping

Add `npm run rebuild-accas [date]`. It loads the slate (Redis, falling back to
`public/data/predictions.json`), rebuilds `accumulators` with the new code, saves it, and
re-materialises the snapshot without fetching any providers. Use it for the manual check.

## Stretch (only if the iteration-2 work is done and green): rugby

Rugby is not in `SPORTS` yet. Add it only if bettingexpert (or another permitted source) has a
rugby fixtures page that its `robots.txt` allows. Then add the key (`rugby`, draws: true) with a
parser test on a saved HTML fixture. Otherwise, record in `BUILD_STATUS.md` what would be
needed. Never fake rugby data.

## Tests (add them to TEST.md as `ACCA-T-*` and tick them when they pass)

- ACCA-T-01 ★ Each size builds 6 tickets on a pool large enough; ids are unique; output is deterministic.
- ACCA-T-02 ★ No two tickets of a size have the same match set; overlap ≤ floor(size/2) when the pool allows.
- ACCA-T-03 ★ With ≥ 2 sports in the pool, every ticket has ≥ 2 sports and no sport > 2/3 of the legs (unless `sportCapRelaxed`).
- ACCA-T-04 ★ Every leg is one of `legCandidates`; one leg per match; no settled matches.
- ACCA-T-05 A small pool gives fewer tickets with `ticketsBuilt` and `reason`; none are padded.
- ACCA-T-06 ★ Old single-accumulator slates normalise to ticket 1 and still grade; `accumulatorStats` counts tickets.
- ACCA-T-07 AI summaries are requested for at most `ACCA_AI_MAX` tickets.
- ACCA-T-08 ★ UI: the ticket switcher changes the legs table, URL `ticket` is honoured, Copy, Open in builder and Track as placed act on the selected ticket.
- ACCA-T-09 The assistant's accumulator context stays under a fixed character budget with 48 tickets.
- ACCA-T-10 `rebuild-accas` rebuilds from a stored slate without any `fetch` call.

## Iteration plan (max 2 iterations)

- **Iteration 1:** domain (`shared/accumulators.mjs`), pipeline wiring
  (`scripts/fetch-predictions.mjs`, `acca-ai.mjs` cap), stats and normalisation, and
  ACCA-T-01..07. Verify and commit.
- **Iteration 2:** UI ticket switcher, assistant context, `rebuild-accas`, README and
  `.env.example`, ACCA-T-08..10. Run `npm run rebuild-accas` and confirm in the built app (or
  in the snapshot JSON) that every size has 6 tickets with mixed sports. Record this as a
  manual check. Verify and commit. Then rugby only if there is time.

When ACCA-T-01..10 all pass, `npm run verify` is green and the rebuilt slate shows 6
mixed-sport tickets for every size, end the loop in this order:

1. As your **last tool call**, run `rm -f .claude/ralph-loop.local.md`. The stop hook checks
   that file first, so the session stops even if the hook misses the promise (it reads the
   session log and can run before your last message is written there). This is the same as the
   user running `/ralph-loop:cancel-ralph`.
2. Then end your final message with this line, with no tool call after it:

<promise>ACCA TICKETS DONE</promise>

Never output that phrase or remove the state file otherwise.
