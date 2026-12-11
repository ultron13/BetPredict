# O'Reilly Learning as an algorithm source (M-02): blocked by its terms

The owner asked (2026-12-11) for research on the algorithms in O'Reilly Learning
(https://learning.oreilly.com/home2/), read through the owner's logged-in browser with our
browser tools. PROMPT_MODEL.md requires checking the site's robots.txt and terms before
automating anything. Both were checked on 2026-12-11. **No browser was driven and no
O'Reilly book content was opened or read.**

## What was checked

| Document | Finding |
|---|---|
| `https://learning.oreilly.com/robots.txt` | No file (the response was `{ "message": "Not Found" }`), so robots.txt disallows nothing there. |
| `https://www.oreilly.com/robots.txt` | Claude's agents (`ClaudeBot`, `claude-web`, `Claude-SearchBot`) sit in the "Conditional - allow access, review quarterly" group. AI training scrapers (`GPTBot`, `anthropic-ai`, `CCBot` and others) get "no content access". |
| Terms of Service, `https://www.oreilly.com/terms/` | Covers the public site; nothing on automated access or AI. |
| **Membership agreement**, `https://learning.oreilly.com/membership-agreement/` (governs the learning platform the books are on) | **Forbids it.** See below. |

The membership agreement, quoted briefly:

1. "Any use of 'Web spiders,' or any other automated retrieval mechanisms (other than search
   and retrieval features of the Service), is strictly prohibited, and such prohibited uses
   include, without limitation, use to download or print content".
2. Users may not "retrieve, download or extract content accessed via the Service to develop
   any software program, including, without limitation, training a machine learning or
   artificial intelligence ('AI') system".
3. "Except as expressly permitted by this Agreement, content accessed via the Service may not
   be stored, reproduced, or transmitted in any form and/or by any means, including, without
   limitation, as input or a prompt to a machine learning or AI system, without the express
   prior written permission of the copyright owner."

Driving the browser with Playwright or `agent-browser` would be an "automated retrieval
mechanism" (clause 1). Claude reading the pages would transmit the content "as input or a
prompt to a … AI system" (clause 3). Using what was read to change BetPredict's code would
extract content "to develop any software program" (clause 2). robots.txt allowing Claude's
agents doesn't override the agreement the owner accepted as a member.

## Decision for this loop

M-02 is **BLOCKED**, as PROMPT_MODEL.md says ("If they forbid automated reading, stop that
item and mark it `BLOCKED` with the reason under 'Needs the user'. Don't work around it").
For the same reason, the owner shouldn't paste or upload book pages into a Claude session.

## What the owner can do instead

- **Get written permission:** ask O'Reilly (or the copyright holder of a specific book) for
  written permission to use its content with an AI assistant, as clause 3 allows. With that
  permission recorded in the repo, the item can be reopened.
- **Read yourself, ask for topics:** read the books yourself and tell Claude which techniques
  look worth trying, in a sentence each and without quoting the book. Claude then researches
  each technique from openly available primary sources (papers, package documentation), as
  `ALGORITHMS_RESEARCH.md` already does, and tests it here.
- **O'Reilly's own tools:** use any AI features O'Reilly provides inside the platform (its
  "search and retrieval features of the Service" are excepted in clause 1). Bring back only
  your own conclusions.

## What already covers the same ground

`docs/research/ALGORITHMS_RESEARCH.md` (2026-12-04) was written from public academic papers,
package documentation and author-published methods, for this same reason: "The user
originally asked for O'Reilly Learning sources, which require a login". It covers:
- Dixon–Coles, de-margining, proper scoring rules, calibration and walk-forward backtests;
- Elo, Glicko-2 and pi-ratings;
- pooling forecasts, and accumulator maths.

Its roadmap items 7, 8, 11, 12 and 13 are still open and need no O'Reilly material.
