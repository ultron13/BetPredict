# The report

`betpredict-audit/<YYYY-MM-DD>-<short commit>.md`, in plain words first: the owner is not a programmer. Code goes in the evidence.

1. **Verdict**, in one line, with the commit:
   - **Not ready**: an open Critical or High, or an open **Blocker** in `docs/GO_LIVE.md`.
   - **Ready with conditions**: none of those, but a Medium that should be fixed by a named date.
   - **Ready**: neither.
   - Areas 1 to 4 not finished: **Cannot say**, whatever else was found.

   Say what is stopping it: the software, or a step that waits for the owner, the lawyer or a provider. They are different news.
2. **What to do first**: at most five things, in order, each with who does it.
3. **Since the last audit**: fixed and tested again, still open, came back, new.
4. **Findings**, worst first, each with the fields below.
5. **Known and decided**: one line each, with where it is recorded.
6. **Coverage**: for every area, what was run, what was only read, and what was not checked and why.
7. **How it was done**: date, commit, commands and results, who audited, and whether they had written any of the code.

## A finding

| Field | What goes in it |
|---|---|
| Title | what goes wrong, for whom |
| Severity | from the table below |
| Confidence | **run** (seen happening), **read** (followed in the code) or **suspected** |
| Where | file and line, opened again while writing |
| How it happens | the exact input, steps or timing |
| Result | what was seen, and what was expected |
| Tried to disprove | what was checked, and why it still stands |
| Fix | the smallest one, and the test that would hold it |

A **suspected** finding is never Critical or High: test it, or list it under what was not checked.

| Severity | Means |
|---|---|
| Critical | happening now or easy to cause: wrong grades published, a break bypassed, private data exposed, accounts lost |
| High | the same, but only in certain conditions; or the day's pages missing or misleading with nobody told |
| Medium | a feature is wrong or unusable for some people, and there is a way round |
| Low | small, cosmetic, or a risk for later |
