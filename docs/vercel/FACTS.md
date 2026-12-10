# Vercel facts this plan relies on

Every fact was read on **2026-12-10** from the official page named next to it (VERCEL.md
20.0.6). Later iterations re-check a fact before changing anything that depends on it, and
add the date of the re-check. "Not stated" means the page did not say. Where that happens,
the plan treats the behaviour as unknown and tests it on a preview deployment instead of
assuming it.

## Account (read with the CLI, 2026-12-10)

| Fact | Evidence |
| --- | --- |
| CLI installed, version 68.9.0, signed in as `ultron13` | `vercel --version`, `vercel whoami` |
| Team `belo-s-projects` ("Belo's projects") is on the **Hobby** plan | `vercel teams ls` |
| Existing projects: `flashin`, `test-app`, `instant`, `saas`. **No `betpredict` project exists** | `vercel project ls --scope belo-s-projects` |
| The repository has no `vercel.json`, `.vercelignore` or `.vercel/` link yet | `ls` |

## Express on Vercel

Source: https://vercel.com/docs/frameworks/backend/express

- Zero-config deployment. The entry file must import `express` and be one of `app`,
  `index` or `server` (`.js/.cjs/.mjs/.ts/.cts/.mts`), at the root or under `src/`.
- The entry file must "export the application as a default export of the module or use a
  port listener".
- `express.static()` "will be ignored and will not serve static assets". Static files go in
  `public/**`, which is served from the CDN.
- The app runs as one Vercel Function with Fluid compute on by default. Bundle limit: 250 MB.
- The page says nothing about a Vite build in `dist/` next to an Express function. How
  BetPredict's `dist/` and `/api/*` share one project is therefore **unverified**. V-1
  settles it on a preview deployment and records the result here.

## Functions: duration, memory, body size, filesystem, Node version

| Fact | Source |
| --- | --- |
| Hobby with Fluid compute: default and **maximum duration 300 s**. Pro: max 800 s | https://vercel.com/docs/functions/configuring-functions/duration |
| `maxDuration` is set in `vercel.json` under `functions` (glob key → `{ "maxDuration": n }`) or in the dashboard. No Express-specific example is given | same |
| A timeout returns 504 `FUNCTION_INVOCATION_TIMEOUT`. `waitUntil()` work shares the same limit and is cancelled at timeout | https://vercel.com/docs/functions/limitations, duration page |
| Memory: Hobby 2 GB, 1 vCPU | https://vercel.com/docs/functions/limitations |
| Request and response bodies: 4.5 MB each (streamed responses excepted) | same |
| "Vercel functions have a read-only filesystem with writable `/tmp` scratch space up to 500 MB." Files in `/tmp` belong to one instance and do not persist | https://vercel.com/docs/functions/runtimes |
| Node versions available: 26.x (default), 24.x, 22.x. `engines.node` in `package.json` overrides the project setting; ranges such as `>=22.0.0` map to the latest major (26.x) | https://vercel.com/docs/functions/runtimes/node-js/node-js-versions |

**Consequence:** `package.json` says `"node": ">=20.12"`, which Vercel would resolve to
26.x. The Docker image runs Node 22 and local development runs Node 20. V-14 pins the
version deliberately.

## Scheduled work

**Cron Jobs (legacy).** Sources: https://vercel.com/docs/cron-jobs,
https://vercel.com/docs/cron-jobs/manage-cron-jobs and
https://vercel.com/docs/cron-jobs/usage-and-pricing.

- They are declared under the `crons` key in `vercel.json`, as `{ path, schedule }`, and
  always in UTC.
- Vercel calls them with a GET request to the production deployment only ("Cron jobs run
  only on production deployments").
- They send `Authorization: Bearer <CRON_SECRET>`. A deployment keeps the value it had at
  build time.
- **Hobby:** once per day at most, at any point within the scheduled hour (±59 min). An
  hourly expression fails the deployment.
- There are no retries. Runs can be duplicated, can overlap, or can be missed. Vercel
  advises idempotent jobs and a Redis lock.
- The pages call Cron Jobs "a legacy feature and will be migrated to Schedules in the
  future". No removal date is given.

**Schedules (Beta).** Sources: https://vercel.com/docs/schedules, `/schedules/configuration`,
`/schedules/limits`, `/schedules/concepts`, `/schedules/handle-runs` and
`/schedules/migrate-from-cron-jobs`.

- "Available in Beta on all plans." The limits may change before general availability.
- They are declared under the top-level `schedules` key in `vercel.json`, which maps a name
  to `{ schedule, timezone?, jitter?, path | function | topic, requestMethod? }`.
- `timezone` takes an IANA name (UTC by default) and follows daylight-saving changes. So
  `Africa/Johannesburg` midnight can be written directly.
- **Hobby:** at most every 15 minutes, always with 15 minutes of jitter. Up to 100 static
  schedules per deployment and 5,000 runs per billing period.
- Path targets get a POST by default (GET with `requestMethod`) and carry
  `Authorization: Bearer <CRON_SECRET>`.
- Production schedules start Active. Preview branch schedules start **Inactive** until
  someone enables them.
- There are no retries for path targets. A duplicate delivery is possible, and
  `executionId` stays the same across duplicates. A late run is skipped once it falls past
  its jitter window plus the shortest interval (at least 10 minutes).
- Keeping both `crons` and `schedules` for one route makes it run twice.
- The `vercel.json` reference page did not show a `schedules` section when it was read.
  The Schedules pages themselves define the key.

**Hourly update, run budget.** Hourly fetch plus settle is 2 × 24 × 31 ≈ 1,488 runs. One
midnight ticket build adds 31. Summary batches, if they run every 15 minutes overnight,
add up to about 2,976 more. All of that stays under 5,000 runs a month. V-6 does the exact
count.

## Environment variables

| Fact | Source |
| --- | --- |
| Scopes: Production, Preview (all branches or one branch; a branch value overrides the general one), Development, Custom | https://vercel.com/docs/environment-variables |
| Variable types are Config (readable) and Secret (write-only after saving) | same |
| A change applies only to new deployments, so redeploy after changing a variable | same |
| 64 KB in total per deployment | same |
| `vercel env add NAME --environment preview` reads the value from stdin (`... < file` or a pipe). `--sensitive` marks a Secret. `--value` puts the value in shell history, so it is never used here. Requires CLI ≥ 64.6.0 (installed: 68.9.0) | https://vercel.com/docs/cli/env |

VERCEL.md 20.0.5a shows the positional form `vercel env add NAME preview`. The docs show
`--environment`. OWNER_ACTIONS uses the documented flag form.

## Redis

| Fact | Source |
| --- | --- |
| Vercel KV is gone. External Redis connects through the Marketplace. Upstash is the provider the docs name | https://vercel.com/docs/redis |
| The Upstash integration sets `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL` and `REDIS_URL` | https://upstash.com/docs/redis/howto/vercelintegration |
| Upstash supports native Redis TCP and HTTPS REST, "client protocol up to version 8.4" | https://upstash.com/docs/redis/overall/rediscompatibility |
| Eviction is **disabled by default**; writes are rejected when the size limit is reached | https://upstash.com/docs/redis/features/eviction |
| "Persistence is always enabled": every write goes to memory and to block storage. Paid tiers also replicate | https://upstash.com/docs/redis/features/durability |
| Free tier: 250 MB of data (the comparison table says 256 MB), 500K commands a month, 10 GB bandwidth a month, 10,000 commands per second, 1 database | https://upstash.com/docs/redis/overall/pricing |

**Not confirmed by the docs read:**
- whether `REDIS_URL` from the integration is a `rediss://` TCP URL;
- whether `EVAL` (Lua) and `MULTI`/`EXEC` work (the EVAL reference page returned 404).

The app needs both, for locks, rate limits, the B-02 transactions and B-30. They are
checked against the real database once the owner provisions it (OA-1, V-11) by running the
Redis integration tests against it.

**Command budget, to measure:** the hourly update, rate limits and sessions all use
commands. 500K a month is about 16K a day. V-11 measures real usage on the preview before
anyone relies on the free tier.

## Functions in `api/`, routing, upload (read 2026-12-10, iteration 2)

| Fact | Source |
| --- | --- |
| Without a framework, "Vercel creates a separate function for each supported source file in the root `api/` directory". `.mjs` files run as native ES modules | https://vercel.com/docs/functions/quickstart, https://vercel.com/docs/functions/runtimes/node-js |
| Node functions get helper getters (`req.body`, `req.query`, `req.cookies`). `req.body` is parsed lazily. They are switched off with the environment variable `NODEJS_HELPERS=0` | https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration |
| Passing an Express app as an `api/` function's default export is **not stated** on these pages, and neither is how the helpers interact with Express's body parser. To be tested on the preview (V-11), with `NODEJS_HELPERS=0` set | same |
| Vite SPA deep links: `"rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]`. "Precedence is given to the filesystem prior to rewrites being applied" | https://vercel.com/docs/frameworks/frontend/vite, https://vercel.com/docs/project-configuration/vercel-json |
| Whether a function reached through a rewrite sees the original path or the destination is **not stated**. `server/vercel.mjs` handles both (the `__path` parameter). Passing `:path*` into the destination's query is unverified; check on the preview | https://vercel.com/docs/project-configuration/vercel-json |
| `.vercelignore` works like `.gitignore` and is used by CLI uploads. CLI default ignores include `.git`, `.vercel`, `node_modules`, `.env.local` and `.env.*.local`, **but not `.env`** | https://vercel.com/docs/deployments/vercel-ignore, https://vercel.com/docs/deployments/build-features |

## The `betpredict` project, link and first deployment (iteration 9, 2026-12-10)

- **Created** with `vercel project create betpredict --scope belo-s-projects`. As read back
  from the API:
  - no Git connection at first (`link`: none). Connected on 2026-12-10 (`link`: github
    `ultron13/BetPredict`, `productionBranch` `main`);
  - Node 26.x (V-14 pins 22.x);
  - no deployments yet; no build settings (`vercel.json` supplies them);
  - `ssoProtection` `all_except_custom_domains`: Standard Protection (Vercel
    Authentication) is on for every deployment URL except custom domains. Docs: "New
    projects start with Standard Protection and Vercel Authentication."
- **`vercel link --yes --project betpredict`** wrote:
  - `.vercel/project.json` (`orgId`, `projectId`, `projectName`);
  - `.env.local` with a downloaded `VERCEL_OIDC_TOKEN` (not read);
  - a `.env*` line in `.gitignore`, narrowed by the loop to `.env.local` so `.env.example`
    stays visible.
  Both files are git-ignored, and `.vercelignore` already keeps `.env.*` out of uploads.
- **Docs, https://vercel.com/docs/cli/deploy:** "The first deployment of a new project is
  always a production deployment, even when you omit `--prod`."
  - `vercel deploy` has `--environment <production|preview|…>`. The docs do not say whether
    an explicit `--environment preview` overrides the first-deployment rule.
  - Not tested: a wrong guess would be a production deployment, which 20.0.2 forbids
    without owner approval.
- **Git connection** (https://vercel.com/docs/git): once connected, every branch push makes
  a preview and a push to the production branch (`main`) makes a production deployment.
  The loop does not connect Git (`vercel git connect` is not an allowed action).
- **Protected previews:** `vercel curl <url>` adds a protection-bypass token (docs:
  deployments/environments; syntax still to read on its own page). Automation can send
  `x-vercel-protection-bypass` instead. Protection is not to be disabled (20.0.7).

## Vercel Blob on Hobby (read 2026-12-10, https://vercel.com/docs/vercel-blob/usage-and-pricing)

- **Included each month:** "1GB/month" storage, "First 10,000" simple operations, "First
  2,000" advanced operations, "First 10 GB" data transfer. This is "shared across all
  Vercel services in your project".
- **Over a limit:** "you will not be able to access Vercel Blob if limits are exceeded ...
  wait until 30 days have passed". No charge on Hobby.
- **Operations:** advanced operations are upload, copy, list, set TTL and create store.
  "Delete operations are free". Private and public stores are priced the same.
- **Created here:** `vercel blob create-store betpredict-backups --access private --region
  cdg1`, connected to production and development. The connection set
  `BLOB_READ_WRITE_TOKEN` (type Config).

## Redis for previews (seen 2026-12-10, from the CLI and the Vercel API)

- **Upstash:** a second Upstash database for the team was refused: "Upstash for Redis has
  no free plan available for this team, for example because the free tier is already in
  use. Choose a paid plan".
- **Redis Cloud** (`vercel integration add redis`) first needs its marketplace terms
  accepted by the owner. Its plan after that: "Redis/30 MB", cost "One free database per
  account", `paymentMethodRequired: false`.
- **Metadata:** `Region iad1`, `StorageType RAM only`, `HighAvailability None`. It sets only
  `REDIS_URL` (`rediss://`).
- `vercel storage update <store> -e production` narrows a store's environments, and
  `--dry-run` shows the plan first.

## Still to check (open questions, not facts)

- Whether the Hobby plan's terms allow this use (commercial use). Read the Vercel fair-use
  and terms pages before production (V-16) and tell the owner. Nothing is assumed.
- Deployment Protection defaults for previews on Hobby, which affect how smoke tests reach
  a preview (V-11).
