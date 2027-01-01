---
name: betpredict-iteration
description: Run one iteration of BetPredict's enterprise-upgrade loop (pick the top open item from the register in ENTERPRISE_PROGRESS.md, measure or write a failing test first, fix it, verify, record, commit and push). Use when the user says "run iteration N", "start N", "next iteration" or asks to fix an item from the register.
---

# One enterprise-upgrade iteration

The loop's state is `ENTERPRISE_PROGRESS.md`. Its top section, **"Open items: the single
register"**, is the only list of open work; the older status files (`BUILD_STATUS.md`,
`docs/ralph/*`, `docs/TECHNICAL_DEBT.md`, `ROADMAP.md`, ...) are history. Never repeat an item
marked `[x]`.

## Fixed decisions (do not re-ask)

- **Free vs Pro tiers are built last**, at go-live (owner, 2026-12-18). Do not start them, and
  never output `<promise>ENTERPRISE_READY</promise>` before that final phase is done.
- The owner refits the model on their machine; Claude never fetches football-data.co.uk
  (see `betpredict-data-rules`).
- **No Vercel deployments for now** (owner, 2026-12-31): keep work on the branch, do not merge to `main` or
  offer to, and check pages with `npm run demo` (see `betpredict-verify`) instead of the live site.
- One atomic improvement per iteration; no TODOs or half-finished files.

## Steps

1. **Orient.** `git status`, `git log --oneline -3`, read the register. Pick the item the user
   named, else the highest-value item that needs only code. Check it against the code first:
   the register can lag (iteration 75 found seven "open" items already done).
2. **Find the real cause before changing code.** Measure (for speed: `betpredict-web-vitals`),
   reproduce (a small node script in the scratchpad), or read the exact lines. Iteration 77
   found an unlisted reader of the old fields (`src/lib/auth.js`) only because it searched first.
3. **Test first.** Write the test that fails on the current code; after the fix, prove it fails
   without the fix (`git stash -q -- <src files>`, run, `git stash pop -q`).
4. **Implement** the smallest complete change. New files in `src/`, `server/` or `scripts/lib/`
   go in both `tsconfig.strict.json` and the list in `tests/scripts/strict-types.test.mjs`. No
   explicit `any` (a ratchet test bans it). A new page also goes in `shared/pages.mjs`, the `vercel.json`
   rewrite and the page lists of `e2e/*.mjs` and `tests/ui/a11y.test.jsx`.
   Text a visitor sees uses their words, not ours ("matches", not "slate"; "source", not "provider";
   "accumulator" and "selection", never "ticket", "slip" or "leg"):
   `tests/shared/wording.test.mjs` lists the banned ones.
5. **Verify** with `betpredict-verify` (all of `npm run verify`, plus the affected e2e specs).
6. **Record**, in the same commit:
   - `ENTERPRISE_PROGRESS.md`: a `[x]` entry with what was measured, the cause, the change and
     the tests; move the item out of the register into "Closed since ..."; add any new debt to
     the register, in the right group.
   - `docs/GO_LIVE.md`, the owner's checklist, when the change settles or adds something the launch waits for.
   - `CHANGELOG.md` (user-facing line, newest first), and README / `docs/*` where behaviour or a
     setting changed (every setting the code reads must be in `.env.example`: a test checks).
   - If a file, command or rule named in a skill changed, or the iteration taught a repeatable
     workflow, update or add the skill (`maintain-skills`; owner's standing request, 2026-12-22).
7. **Commit** with a conventional message (`feat(scope): ...`, `fix`, `perf`, `docs`, `test`;
   `!` and a `BREAKING CHANGE:` footer for a breaking API change), ending with the attribution
   lines the session gives. No model names in commits, PRs or code. **Push** to the session's
   branch only (`git push -u origin <branch>`).
8. **Report** with WrapUp, then a closing message that says what changed, what was verified and
   what was not (e.g. "e2e not run here"), and ends with one question: which item next, while
   deployments are paused. Do not open a PR or merge until asked; then use `betpredict-ship-pr`.
