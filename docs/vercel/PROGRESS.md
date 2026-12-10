# BetPredict on Vercel: progress

One entry per iteration, newest last (VERCEL.md 20.0.1).

## 2026-12-10, iteration 1: bootstrap

**Item:** bootstrap (20.0.1): branch, the four state files, facts, plan.

**Changes**
- Created the branch `vercel/deploy` from `main` at `11983fa`.
- Added `docs/vercel/FACTS.md`, `PLAN.md` (V-1 to V-16), `OWNER_ACTIONS.md` (OA-1 to OA-6)
  and this file. No application code changed.

**Commands run (read-only on Vercel)**
- `vercel --version`: 68.9.0. `vercel whoami`: `ultron13`.
- `vercel teams ls`: `belo-s-projects`, plan **hobby**.
- `vercel project ls --scope belo-s-projects`: `flashin`, `test-app`, `instant`, `saas`.
  No `betpredict` project; none was created or linked.
- The official Vercel and Upstash docs were read for FACTS (URLs there).

**Findings that shape the plan**
- Hobby functions run for 300 s at most.
- Legacy Cron Jobs on Hobby run once a day at most, ±59 min. **Vercel Schedules** (Beta)
  run on Hobby every 15 min at most with 15 min jitter, in an IANA time zone, up to 5,000
  runs a month. The hourly update and the local-midnight ticket build can therefore stay
  on Vercel (V-6). GitHub Actions is the fallback (OA-3).
- Functions have a read-only filesystem apart from `/tmp` (V-7).
- The docs don't say how a Vite `dist/` sits next to a zero-config Express function. V-1
  settles it by test.
- Two things are not confirmed by the docs: whether Upstash supports EVAL/MULTI, and
  whether the integration's `REDIS_URL` is `rediss://`. Both are checked on the real
  database (V-11).
- `engines.node: ">=20.12"` would resolve to Node 26 on Vercel (V-14).
- The environment variable table in VERCEL.md 20.0.5a matches every name the code reads
  in `server/`, `scripts/` and `src/`. `CRON_SECRET` is still to be added (V-4).

**Baseline `npm run verify`: failed, 4 of 1277 tests**
- The machine's load average was 12 to 14, from processes outside this project (`gjs`,
  `python3.12`, `uvicorn`). Three tests failed again when their files were re-run alone,
  all on time:
  - `ALG-FIT-01` (dixon-coles) took 3.2 s and then 9.6 s against its 2 s limit.
  - `UI-A11Y-01` assistant panel (12 s) and `builder` "starts empty…" (43 s) hit their
    timeouts. Both were already recorded as flaky under load in `docs/ralph/PROGRESS.md`.
  - `builder` "shows more matches" failed only in the full run.
- The tree is identical to `11983fa`, whose GitHub CI run (48479969784) passed all four
  jobs today.
- No test was changed. The gate is **not** counted as green for this iteration: re-run on
  an idle machine before V-1 code lands.

**Commit:** see `git log` (docs only).

**Next:** V-1 (serverless entry point and routing), after a clean `npm run verify`.
