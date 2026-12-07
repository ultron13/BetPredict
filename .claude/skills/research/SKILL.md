---
name: research
description: Investigate a question against high-trust primary sources and capture the findings as a Markdown file in the repo. Use when the user wants a topic researched, docs or API facts gathered, or reading legwork delegated to a background agent.
---

Spin up a **background agent** to do the research, so you keep working while it reads. Start it with a fresh context window.

Its job:

1. Investigate the question against **primary sources** (official docs, source code, specs, first-party APIs), not a secondary write-up of them. Follow every claim back to the source that owns it.
2. Write the findings to a single Markdown file, citing each claim's source.
3. Save it where the repo already keeps such notes; match the existing convention, and if there is none, put it somewhere sensible and say where.

## Before starting

- **Pin the question.** Restate it as one or two answerable questions, plus what the answer
  will be used for. If the scope is unclear in a way that changes which sources to read, ask
  one question first; otherwise state your reading of it and go.
- **Check what exists.** Look for earlier notes on the topic in the repo (e.g. `docs/research/`,
  `research_notes/`) and build on them instead of starting over.

## Sources

- Rank: the owner's own docs, specs and source code > peer-reviewed papers and standards >
  maintainers' posts > everything else. A secondary source may point you to a primary one; it
  does not replace it.
- **Access limits.** Paywalled or login-only sources (journal platforms, O'Reilly, private
  repos) cannot be read by a background agent. Say so, and use the best open equivalent
  (preprints, the author's copy, official docs) rather than citing what was not read.
- Never invent a citation, a quote, a number or a URL. If a fact could not be confirmed, mark it
  **unverified** and say what source would settle it.
- Date anything that changes (prices, limits, versions, API behaviour): "as of YYYY-MM-DD".

## The file

Use this shape unless the repo has its own:

```markdown
# <Topic>
_Researched <date> · question: <one line>_

## Answer
<the direct answer in a few sentences, with the main caveat>

## Findings
<one section per sub-question; every claim ends with its source link>

## Unverified or open
<what could not be confirmed, and why>

## Sources
<list of sources actually read>
```

If numbers in the findings can be checked by running code (formulas, conversions), run it and
keep the script next to the notes.

## If no background agent is available

Do the research in the foreground, tell the user it will take a while, and keep the same
source rules and file shape.
