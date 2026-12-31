# Deploying BetPredict to Vercel

**Paused (owner, 2026-12-31):** no deployments for now. Vercel has answered 402 `DEPLOYMENT_DISABLED`
since 2026-12-29. Work stays on its branch, unmerged (a merge to `main` deploys), and is tested
locally with `npm run demo` until the owner says otherwise.

**Status (2026-12-10):** deployed by the owner.
- **Production:** https://betpredict-xi.vercel.app
- **Preview:** `betpredict-kpjbzaa3a-belo-s-projects.vercel.app`
- **Redis:** since 2026-12-17, `betpredict-redis-preview` (Redis Cloud, free 30 MB, iad1),
  after Upstash `betpredict-redis` (2026-12-10 to 2026-12-17) ran out of its free monthly
  quota. Details and the stopgap's limits: `docs/VERCEL_DATABASE.md`.

## Workspace and project

- **Team:** `belo-s-projects` (Hobby plan). **Project:** `betpredict`. No other project
  is used or changed.
- **Connected to GitHub** (`ultron13/BetPredict`, owner's decision 2026-12-10, `vercel git
  connect`). The production branch is `main`:
  - every push to `main` deploys production;
  - other branches make **no** deployment, by the owner's decision of 2026-12-10.
    `vercel.json` sets `git.deploymentEnabled` to `{ "**": false, "main": true }`. Any
    matching rule that is true wins, so `main` still deploys.
  - **To get a preview again:** run `vercel deploy` from a checkout. That deploys to the
    preview database. Or remove the `git` block.
- **Working method:** work on a branch, let CI pass, then merge into `main`.
  Anything merged into `main` goes live.
- **By hand:** `vercel deploy --prod` from a checkout still works, for example for a hotfix.
- **`main` is protected on GitHub** (2026-12-10, owner's decision). Changes reach `main`
  only through a pull request whose `secrets`, `verify`, `e2e` and `image` CI checks have
  passed on a branch that is up to date with `main`.
  - No approving review is required: the owner pre-approved merges once checks are green.
  - The rules apply to admins too. Force pushes and deleting `main` are refused.
  - A direct push to `main` was tested and refused (`GH006 ... 4 of 4 required status
    checks are expected`).
  - Settings: GitHub → Settings → Branches, or `gh api repos/ultron13/BetPredict/branches/main/protection`.
- **Linked once** with `vercel link --yes --project betpredict --scope belo-s-projects`.
  This wrote `.vercel/project.json` and `.env.local`; both are git-ignored.
- **Deployment Protection:** off, by the owner's decision (OA-7): everyone can open the app
  and its preview URLs.

## Project configuration (`vercel.json`)

- `buildCommand`: `npm run build:vercel` (Vite build, then removes `dist/data`).
- `outputDirectory`: `dist`.
- **Rewrites:** `/api/:path*` → the one function; everything else → `/index.html`.
- **Headers:** Helmet's security headers on non-API paths, and long immutable caching on
  `/assets/*`.
- **Schedules:** see `VERCEL_OPERATIONS.md`.
- A test (`tests/server/vercel-config.test.mjs`) checks the file's keys, rewrites, headers,
  schedules and Node version.

## Before any deployment

```
npm run verify          # lint, types, tests with coverage, build: must be green
npm run e2e             # when UI or routes changed
```

## First deployment (once only)

Vercel makes a new project's first deployment production, and refuses a preview
(`first_deployment_production`, seen 2026-12-10). So:

```
vercel deploy --prod --scope belo-s-projects
```

The owner approved deploying this project on 2026-12-10.

## Preview deployments (every one after the first)

```
vercel deploy --environment preview --scope belo-s-projects
```

- The URL is protected. Use `vercel curl <url>/api/health` or a protection-bypass header
  to test it.
- Preview schedules start Inactive.
- Preview and production share one Redis: a preview writes real data.

## Production deployments

```
vercel deploy --prod --scope belo-s-projects
```

Or promote a checked preview: `vercel promote <deployment-url>`.

## Checking a deployment (run on production 2026-12-10; Redis steps still open)

1. `vercel inspect <url>`: state Ready, Node 22 in the build log.
2. `GET /api/live` gives 200. `GET /api/health` gives 200 with `"redis":true`.
3. `GET /` gives the app shell. A deep link such as `/results` gives the app too, not a
   404.
4. `GET /api/predictions` gives data from Redis.
5. `POST /api/cron/fetch` without a token gives 401.
6. `/data/predictions.json` is not served (dropped from the build).

## CI/CD

- **GitHub Actions `CI`** runs lint, types, tests, the build and e2e on every push. It
  does not deploy.
- `.github/workflows/schedule.yml` can call the cron endpoints by hand. It is switched off
  as a scheduler (`VERCEL_OPERATIONS.md`).
