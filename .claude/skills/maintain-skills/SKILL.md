---
name: maintain-skills
description: Keep the skills in .claude/skills current. Use after changing architecture, commands, rules or conventions, when moving or deleting a file a skill names, when a skill turns out to be wrong, when the same lesson has been learned twice, or when asked to add, update or check a skill.
---

# Keeping skills current

A skill that is wrong is worse than none, because it is believed.

**Update one in the same commit** when a change moves a file it names, alters a command, adds or removes a rule, or
teaches something that cost an hour to learn. The owner asked on 2026-12-22 that the skills always be kept current:
do not wait to be asked.

**Add one** when a kind of work recurs and has rules that the code does not make obvious. Do not add one for a single
task, or to repeat what `docs/` or the code already says. Link instead.

## Ours and other people's

- **Ours**: `betpredict-*`, `release-audit` and this one. Change them freely, and list a new one in `.claude/skills/README.md`.
- **Installed** (`brainstorming`, `research` and the rest, pinned in `skills-lock.json`): README.md, *Agent skills*, says how
  they are kept. Never run `npx skills update`: it replaces them and drops the project's additions.

## Shape

- `.claude/skills/<name>/SKILL.md`, with `name` (the same as the directory) and `description` in the front matter.
- The description decides whether it is ever read. Say what it covers and when to use it, in the words someone would
  use to ask ("run iteration N", "is it ready").
- Keep it to about a page: what must stay true, the steps, the traps. Longer lists go in a file beside it, linked. Give
  the reason for a rule, and the iteration or date that taught it.
- The repository is public: no secrets, no personal data, no weakness that is still open.
- A skill cannot give permission. Pushing to `main`, merging, deleting and spending still need the owner's word.

## Check

```bash
npx vitest run tests/scripts/skills.test.mjs
```

It fails if one of ours is malformed, is missing from the list, or names a file, link or `npm run` command that no longer
exists. It cannot tell whether a rule is still true, so reread the skill as someone who has never seen this repository.
A path that is absent on purpose goes in the test's `ABSENT` list with its reason.

## Diagrams

The ones in `docs/ARCHITECTURE.md` and `README.md` are read before the code, so they are kept like skills. Change one in
the same commit as a new service, scheduled job, store or connection. Draw an arrow only for a connection you have found
in the code, in the direction it is opened. They are plain text: look at them in a fixed-width view, as a shifted line
breaks the picture. If one becomes Mermaid, render it before pushing: one that does not parse is an error box on GitHub.
