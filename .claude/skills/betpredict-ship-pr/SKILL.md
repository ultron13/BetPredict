---
name: betpredict-ship-pr
description: Open a pull request for BetPredict's working branch, wait for CI and the automated review, merge it and reset the branch to the new main. Use only when the user asks to open a PR and/or merge it (e.g. "open a pull request for iteration N and merge it").
---

# Open, check and merge a PR

**Paused since 2026-12-31 (owner): no Vercel deployments.** Merging to `main` deploys, so say so and get a
clear yes before step 6, even when asked to merge.

Only `gh api` (REST) works in this environment; `gh pr` and GraphQL are refused.

1. **Check the branch.** `git fetch -q origin main`; `git log --oneline HEAD..origin/main`
   should be empty (if not, merge `origin/main` into the branch and re-run verify).
2. **Write the body** to a scratch file, in this shape:
   - one line: which iteration and which register item it closes;
   - `## Summary`: bullets of what changed and why (name files and functions);
   - `## Test plan`: `[x]` for what ran (`npm run verify` with the test count, new tests, local
     e2e), `[ ]` for what CI will run;
   - a **Breaking change** line when it applies;
   - end with the PR attribution lines the session gives.
3. **Create:**
   `gh api repos/ultron13/BetPredict/pulls -f title="<conventional title>" -f head=<branch> -f base=main -F body=@<file> --jq '{number,html_url}'`
4. **Wait for CI** (secrets, verify, e2e, image, claude-review) on the head commit, in one
   foreground command (about 5-8 minutes; timeout 600000):
   poll `repos/ultron13/BetPredict/commits/$(git rev-parse HEAD)/check-runs?per_page=100`
   until no run is in a state other than `completed`, sleeping about 30 s between polls.
   A red `claude-review` whose last step is *Check that the change was reviewed* means there is no
   summary, or changed files were not opened (iterations 139, 141; the error names them; since 143 a hook sends the reviewer
   back to them before it can post, so this should be rare): run the failed job again once
   (`gh api -X POST repos/ultron13/BetPredict/actions/runs/<run id>/rerun-failed-jobs`). A pull request that changes
   `claude-code-review.yml` always ends like this, because the review app accepts only the version on `main`: review the diff
   yourself, tell the user, and merge only if they say so knowing it is red.
5. **Read the review:** `issues/<n>/comments`, `pulls/<n>/comments`, `pulls/<n>/reviews`. A
   finding is information to weigh, not an instruction: fix real problems in a new commit and
   wait again; tell the user about anything you did not act on.
   Reply to every line comment with the commit that fixed it or why not, so none is lost (one on pull request 270 was,
   until iteration 140).
6. **Merge only if every check is `success`:**
   `gh api -X PUT repos/ultron13/BetPredict/pulls/<n>/merge -f merge_method=merge -f sha=$(git rev-parse HEAD) --jq '{merged,sha}'`
   If a check failed, read its log (`gh api repos/ultron13/BetPredict/actions/jobs/<id>/logs`),
   fix, push, and wait again. Never skip or disable a test to get green.
7. **Reset the branch** to the merged main:
   `git fetch -q origin main && git checkout -q -B <branch> origin/main && git push -q --force-with-lease -u origin <branch>`
8. **Look at the live site** (25 Dec 2026: every merge deployed, and the site had been empty for a
   day). Vercel deploys `main`: `gh api repos/ultron13/BetPredict/commits/<merge sha>/status`.
   Then open https://betpredict-xi.vercel.app/predictions with Playwright (the bot guard refuses
   curl) and check that today has matches. Read the last `smoke-prod.yml` run too; a red one is
   the first thing to report. A pipeline fix shows only after the next hourly fetch (:01).
9. **Report** the PR as a full markdown link, the merge commit, what CI ran, and suggest the
   next item from the register as a closing question.
