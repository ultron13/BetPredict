---
name: claude-handoff
description: Hand the current conversation off to a fresh background agent that picks up the work immediately.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Write a handoff summary of the current conversation so a fresh agent can continue the work. Save it to the temporary directory of the user's OS, then launch a background agent seeded with it as its prompt: `claude --bg --name "<descriptive name>" -- "$(cat <summary file>)"`. Passing the file keeps the shell from running backticks or expanding `$` in the summary. It starts in the current working directory and returns immediately; the user manages it with `claude agents`.

Always pass `-n`/`--name` with a descriptive name (e.g. `--name "Fix login bug"`); it sets the display name shown in the job list, session picker, and terminal title.

Include a "suggested skills" section in the summary, naming which skills the next agent should call the Skill tool for.

Do not duplicate content already captured in other artifacts (specs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead.

Redact any sensitive information, such as API keys, passwords, or personally identifiable information, since the summary becomes the agent's prompt.

If the user passed arguments, treat them as a description of what the next session will focus on and tailor the summary accordingly.

## Summary shape

Keep it short enough to read in a minute:

1. **Goal**: what the next session should achieve, in one or two sentences.
2. **State**: what is done, with commit ids or file paths, and whether tests passed.
3. **Next steps**: an ordered list, the first one concrete enough to start without questions.
4. **Decisions and constraints**: choices the user made and rules to keep (e.g. "never place
   bets", "tests must stay green"). These are what a fresh agent most often gets wrong.
5. **Open questions** for the user, if any.
6. **Suggested skills**.

## Edge cases

- Create the file with a unique name (e.g. `mktemp "${TMPDIR:-/tmp}/handoff-XXXX.md"`), so two
  handoffs never overwrite each other.
- Check that this Claude Code version supports background agents (`claude --help` lists `--bg`).
  If it does not, save the summary anyway, tell the user the file path, and tell them how to
  start a session with it themselves.
- Never add `--dangerously-skip-permissions` or similar flags to the launch command. The new
  agent keeps the user's normal permission settings.
- After launching, report the agent's name and how to watch it (`claude agents`). If the launch
  printed an error, show it rather than claiming the handoff worked.
- Uncommitted work stays in the working tree, and the new agent will see it. Mention it in
  **State** so the agent does not mistake it for its own changes.
