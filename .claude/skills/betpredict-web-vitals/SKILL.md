---
name: betpredict-web-vitals
description: Measure a BetPredict page's load speed (LCP), layout shift (CLS) and which element and request set them, on the same slow-phone profile as the CI page-speed check. Use before and after any change aimed at load time or layout shift, and when the vitals check fails or nears its ceiling.
---

# Measure LCP and CLS

The CI check is `e2e/vitals.spec.mjs` (Playwright project `vitals`): 12 pages, 375 px touch
viewport, CPU throttled 4x, 150 ms latency, 1.6 Mbps down, a pinned clock, ceilings in
`config/budgets.json` `webVitals` (LCP 4 s, CLS 0.1). It logs `vitals <path> LCP ... CLS ...`
and each named shift with the elements that moved.

## Steps

1. **Build** (`npm run build`): the e2e server serves `dist/`.
2. **Baseline:** run the check and keep its lines:
   ```bash
   npx playwright test -c .claude/skills/betpredict-verify/scripts/pw.config.mjs e2e/vitals.spec.mjs --project vitals --trace off --reporter=list 2>&1 | grep -E "vitals /|passed|failed"
   ```
3. **Find the LCP element:** copy `scripts/lcp-probe.spec.mjs` from this skill to
   `e2e/zz-lcp.spec.mjs`, set its `PATHS`, and add `|zz-lcp` to the `vitals` project's
   `testMatch` in `playwright.config.mjs` **temporarily** (keep a copy of the file first). Run it
   like step 2 with `e2e/zz-lcp.spec.mjs`. It prints each LCP candidate (time, element, size).
4. **Read the cause from the code**, not the numbers alone. Iteration 78: the Builder's chunk was
   preloaded, but `src/App.jsx` held the page behind a skeleton until the whole slate arrived;
   the fix was the `slateLater` route flag.
5. **Re-measure** (three runs; take the spread, not one number) and check CLS did not rise.
6. **Clean up:** delete `e2e/zz-lcp.spec.mjs` and restore `playwright.config.mjs`
   (`git status` must show neither).

Local Chromium is older than CI's: CI figures differ (fonts draw at other widths; iteration 71).
Record both when they matter.

## The main script is near its budget

`node .claude/skills/betpredict-web-vitals/scripts/main-script.mjs` lists what fills it and which
exports only on-demand pages use. Move those to a file of their own (a module is never split between
chunks), or load a part with `lazyParts` (`src/lib/lazyPart.jsx`); its `load` fetches it ahead of need,
so nothing waits on a tap. Done so far: match details and the Tracker's reports (iteration 150);
the builder's selections, the provider list, `DaySwitch` and the statistics behind the 95% range (iteration 206).
In a move, check that no line changed but the imports, and that a tap which now waits for a file says so when it fails.
