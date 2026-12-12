# 20. VERCEL FULL-STACK CLOUD DEPLOYMENT — MANDATORY MISSION

## 20.0 HOW THIS FILE IS RUN, AND BINDING DECISIONS (READ FIRST)

Sections 20.1–20.21 below are the full mission. This section turns them into a resumable
loop and settles three conflicts they had with the repository. **Where 20.0 and a later
section disagree, 20.0 wins.** The owner can change 20.0; the loop cannot.

### 20.0.1 Running it

```
/ralph-loop:ralph-loop "Read VERCEL.md in the repo root and do exactly one iteration as section 20.0 describes." --max-iterations 20 --completion-promise "BETPREDICT ON VERCEL VERIFIED"
```

- This is a **separate loop from RALPH_LP.md** (the hardening loop). Never run both at
  once. RALPH_LP.md never deploys; deployment work lives only here.
- Branch: each loop run works on its own branch: the first step of every iteration is `npm run loop:branch`. Iteration 1
  gets a new `loop/<task>-<start time>` branch cut from the newest `main`; later iterations
  stay on it. If it fails, stop and report it; never discard changes to get past it. Never
  commit to `main`, which deploys production. Commit each iteration, then ship it with
  `npm run loop:ship` (owner's rule, 2026-12-11). It pushes the branch, opens a pull request,
  waits for the four CI checks, merges when they are green, and checks production after the
  deploy. On `checks_failed`, fixing it is the next iteration's task. Never merge by hand,
  never use `--admin`, never tag or rewrite history. (`vercel/deploy`, the
  first run's branch, was merged into `main` and deleted on 2026-12-10.)
- State lives in `docs/vercel/`:
  - `PLAN.md`: the work items, same template and statuses as `docs/ralph/BACKLOG.md`
    (id `V-n`, priority, area, acceptance, status `open | in-progress | done | blocked`).
  - `PROGRESS.md`: one dated entry per iteration (item, what changed, commands run and
    their real output summary, commit, next step).
  - `OWNER_ACTIONS.md`: everything only the owner can do (20.0.5), with exact commands.
  - `FACTS.md`: every Vercel capability or limit this plan relies on, each with the
    official docs URL and the date it was checked (20.0.6).
- Iteration 1 bootstraps: run `npm run loop:branch`, create the four files if missing, fill `FACTS.md`, then
  turn 20.0.4 into `PLAN.md` items. Later iterations: read the four files, pick the
  highest-priority `open` item not blocked, do it fully (code + tests + docs), run
  `npm run verify` (and `npm run e2e` when UI or routes change), commit, log, stop.
- An item that needs an owner action is marked `blocked` with the action written in
  `OWNER_ACTIONS.md`; the loop moves on to other items instead of stopping.
- **Ending the loop.** There are two ways it ends; both are done by the loop itself, because
  the stop hook can miss a promise (it reads the session log, sometimes before the last
  message is written there, and then starts an iteration with nothing to do):
  1. **Verified:** every 20.19 acceptance row is met with evidence in `PROGRESS.md`. Write the
     20.20 report to `docs/vercel/REPORT.md` and commit it; as the **last tool call** run
     `rm -f .claude/ralph-loop.local.md`; then end the final message with
     `<promise>BETPREDICT ON VERCEL VERIFIED</promise>` on its own line.
  2. **Waiting on the owner:** every item still open is `blocked` on an owner action. Write the
     report the same way, stating plainly that deployment is **not** verified and listing the
     actions from `OWNER_ACTIONS.md`; commit; as the last tool call run
     `rm -f .claude/ralph-loop.local.md`; and **do not** print the promise. Never spend
     iterations doing nothing. After the owner acts, they start the loop again with the same
     command and it continues from `PLAN.md`.
- Removing the state file is the same as the owner running `/ralph-loop:cancel-ralph`. Do it
  only in the two cases above, never to escape hard work.

### 20.0.2 Conflict 1 resolved — what the loop may deploy

| Action | Allowed? |
| --- | --- |
| `vercel whoami`, `vercel project ls`, `vercel env ls`, `vercel logs`, `vercel inspect` | Yes, read-only, scope `belo-s-projects` |
| `vercel link --scope belo-s-projects` to a **new** project named `betpredict` | Yes, once. Never link to or change `flashin`, `test-app`, `instant`, `saas` or any other existing project |
| `vercel` (preview deployment) of the `vercel/deploy` branch | Yes, after `npm run verify` passes |
| `vercel env add NAME preview` for **non-secret** values (e.g. `AUTO_UPDATE_MINUTES=0`, `TRUST_PROXY=1`, `SECURE_COOKIES`, `SLATE_TZ`, `APP_URL`, `CORS_ORIGIN`) | Yes |
| Adding or reading **secret** values (API keys, `REDIS_URL`, `CRON_SECRET`, `MFA_KEY`, `METRICS_TOKEN`, `ADMIN_PASSWORD`) | No. The owner adds them (20.0.5). The loop may list names only |
| `vercel --prod`, `vercel promote`, `vercel rollback` on production, domains, DNS, deployment protection, billing, plan upgrades, Marketplace installs | **No**, unless `docs/vercel/PRODUCTION_APPROVAL.md` exists, was created by the owner, and names the exact action and date. The loop must never create, edit or "complete" that file |

### 20.0.3 Conflict 2 resolved — Redis stays the system of record

BetPredict keeps **Redis as its only database** (users, sessions, saved bets, slates,
history, audit log). There is **no PostgreSQL migration**: 20.4's provider list and the
line "Ensure Redis is not the only source of truth" do not apply. Durability comes from:

- A **managed, persistent Redis** reachable from Vercel over TLS (`rediss://`), for example
  Upstash Redis from the Vercel Marketplace, or another managed Redis the owner chooses.
  It must support `MULTI`/`EXEC` and `EVAL` (Lua), which the app uses (locks, rate limits).
  Record the provider's persistence and eviction settings in `FACTS.md`; eviction must be
  off (`noeviction`) for the data keys.
- **Off-host backups**: `npm run redis:backup` against the cloud Redis on a schedule
  (GitHub Actions or Vercel Cron writing to storage the owner picks), plus a documented
  **restore drill** into a scratch database, run once and logged with real output.
- No `FLUSHDB`, key renames or data migrations against the cloud Redis without a verified
  backup taken in the same iteration and an owner-written approval line in
  `PRODUCTION_APPROVAL.md`.

### 20.0.4 Conflict 3 resolved — the serverless refactor

The app today is a long-running Express server. These parts do not work as Vercel Functions
and must change. Keep the container route (`server/index.mjs`, Docker, docker-compose)
working: every change below is additive or switched by environment.

1. **Entry point.** Export the Express app built in `server/app.mjs` for Vercel (no
   `app.listen`, no signal handlers, no timers at import time). `server/index.mjs` keeps
   listening and shutting down gracefully for Docker and local use. Serve the Vite build
   (`dist/`) as static output and route `/api/*` (and `/healthz`, `/readyz`, `/metrics` if
   kept) to the function. Confirm the exact current Vercel mechanism (zero-config Express
   export vs. `api/` function + rewrites) in `FACTS.md` before choosing.
2. **No auto-updater timers.** `server/auto-update.mjs` runs a `setTimeout` chain and the
   local-midnight ticket build. On Vercel it is off (`AUTO_UPDATE_MINUTES=0`); the same
   work runs from **scheduled endpoints** (item 4).
3. **No child processes.** `server/refresh.mjs` spawns `scripts/fetch-predictions.mjs` and
   `scripts/settle.mjs`. On Vercel, call their exported `run()` functions in process
   (`scripts/fetch-predictions.mjs`, `scripts/settle.mjs`, `scripts/rebuild-accas.mjs`).
   Keep spawning on the container route if it is safer there.
4. **Scheduled endpoints**, e.g. `POST /api/cron/fetch`, `/api/cron/settle`,
   `/api/cron/summaries`, `/api/cron/tickets`:
   - require `Authorization: Bearer $CRON_SECRET` (constant-time compare; 401 otherwise;
     never logged);
   - take the existing Redis lock (`acquireLock`/`releaseLock` in `scripts/lib/store.mjs`)
     and write a job record (started, finished, status, counts, error) readable by admins;
   - are idempotent: a second call for the same slate date and step does nothing harmful;
   - each fit inside the function time limit in `FACTS.md`. The AI summaries step (about
     11 sequential OpenRouter calls, up to 60 s each, with retries) must run in batches
     that resume where the last run stopped, never one long call;
   - the midnight ticket build (owner decision 2026-12-08: built in the app at local
     midnight, `SLATE_TZ`) runs from a schedule converted to UTC, with the job record
     preventing a second build that day.
5. **Schedules.** Vercel Cron schedules are UTC and their frequency depends on the plan.
   Check the owner's plan and the limits in `FACTS.md`. If the plan cannot run the hourly
   update, the fallback is a GitHub Actions `schedule:` workflow that calls the same
   endpoints with the secret from GitHub Actions secrets (owner adds the secret). Do not
   upgrade the plan.
6. **No disk writes on Vercel.** `scripts/fetch-predictions.mjs`, `scripts/rebuild-accas.mjs`
   and `materialise` in `scripts/lib/results.mjs` write under `public/data/`. On Vercel the
   filesystem is read-only apart from temporary space: skip these writes (behind an
   environment check) and serve slates, history and stats from Redis through the API. The
   committed `public/data` files must not be served as if fresh; the UI's stale-slate
   notice must reflect the Redis data's real age.
7. **Already done, verify only:** shared Redis rate limits (B-29, `server/rate-store.mjs`)
   and atomic lock release (B-30). Set `TRUST_PROXY=1` so client IPs come from Vercel's
   proxy header. `/metrics` counters are per instance on Vercel: say so in the docs or
   protect and drop it; do not present per-instance numbers as global.
8. **Redis connections.** Reuse one client per function instance; set connect and command
   timeouts; `/readyz` reports Redis down instead of hanging.

### 20.0.5 Owner actions (the loop writes these to `docs/vercel/OWNER_ACTIONS.md`)

1. Provision the managed Redis (20.0.3) and connect it to the `betpredict` project.
2. Add secrets exactly as 20.0.5a shows (piped from `.env` or generated, never typed on the
   command line or pasted in chat), preview first, production later:
   `vercel env add OPENROUTER_API_KEY preview`, same for `FOOTBALL_DATA_API_KEY`,
   `REDIS_URL` (if the integration did not add it), `CRON_SECRET`, `MFA_KEY`, `METRICS_TOKEN`,
   `ADMIN_PASSWORD` and `THE_ODDS_API_KEY` if used (the loop lists every name the code reads from
   `server/config.mjs` and `scripts/`).
   The app does **not** use `OPENAI_API_KEY`.
3. Decide the scheduler: Vercel Cron (plan permitting) or GitHub Actions; add
   `CRON_SECRET` to GitHub Actions secrets if the latter.
4. Review the preview deployment, then authorize production by writing
   `docs/vercel/PRODUCTION_APPROVAL.md` yourself (action, date, your name).
5. Domains and DNS, if wanted, are done by the owner.

### 20.0.5a Environment variables: the complete list and how to add them

**`OPENAI_API_KEY` is not used by BetPredict: do not add it.** The AI features use
`OPENROUTER_API_KEY`. The CLI error comes from the second argument: `vercel env add NAME ENV`
takes `ENV` = `production`, `preview` or `development`, and the value comes from **stdin**
(or a prompt), never as that second argument. Never use `--value "<secret>"`: it lands in
shell history.

**Pattern for a secret already in `.env`** (sends the value without printing it):

```bash
val() { grep -m1 "^$1=" .env | cut -d= -f2- | tr -d '\r\n'; }   # helper, prints nothing itself
val OPENROUTER_API_KEY    | vercel env add OPENROUTER_API_KEY preview
val FOOTBALL_DATA_API_KEY | vercel env add FOOTBALL_DATA_API_KEY preview
```

Repeat with `production` instead of `preview` once production is approved (20.0.2). If the
CLI asks for a Git branch for a preview variable, press Enter to apply it to all preview
branches. Check with `vercel env ls` (it shows names, not values).

**Pattern for a generated secret** (created, sent, never shown):

```bash
openssl rand -base64 32 | tr -d '\n' | vercel env add MFA_KEY preview
openssl rand -hex 24    | tr -d '\n' | vercel env add METRICS_TOKEN preview
CRON_SECRET=$(openssl rand -hex 32)
printf %s "$CRON_SECRET" | vercel env add CRON_SECRET preview
printf %s "$CRON_SECRET" | gh secret set CRON_SECRET     # only if GitHub Actions is the scheduler
unset CRON_SECRET
```

Use **different** generated values for preview and production, and a **separate Redis
database** for preview, so a preview can never touch production users. `MFA_KEY` must never
change once production accounts use two-step sign-in.

**Pattern for a plain setting:** `printf %s 0 | vercel env add AUTO_UPDATE_MINUTES preview`.

| Variable | Secret | Needed on Vercel | Value | Who adds it |
| --- | --- | --- | --- | --- |
| `OPENROUTER_API_KEY` | yes | yes (AI summaries, assistant) | from `.env` | owner |
| `FOOTBALL_DATA_API_KEY` | yes | yes (stats, settlement) | from `.env` | owner |
| `REDIS_URL` | yes | yes | `rediss://…` from the managed Redis (often added by the integration) | owner / integration |
| `CRON_SECRET` | yes | yes (scheduled endpoints) | generated | owner |
| `MFA_KEY` | yes | yes (two-step sign-in) | generated, 32 bytes | owner |
| `METRICS_TOKEN` | yes | optional (`/api/metrics`) | generated, ≥ 24 chars | owner |
| `THE_ODDS_API_KEY` | yes | optional (real odds) | the-odds-api.com key, if you have one | owner |
| `THESPORTSDB_KEY` | yes | optional (premium scores) | premium key, if any | owner |
| `ADMIN_PASSWORD` | yes | **no** (only for the local `npm run create-admin` script) | — | — |
| `OPENROUTER_MODEL` | no | optional | `nvidia/nemotron-3.5-super-vl:free` (as in `.env.example`) | loop |
| `AUTO_UPDATE_MINUTES` | no | yes | `0` (schedules replace the timer, 20.0.4) | loop |
| `TRUST_PROXY` | no | yes | `1` | loop |
| `SECURE_COOKIES` | no | yes | `1` | loop |
| `SLATE_TZ` | no | yes | `Africa/Johannesburg` | loop |
| `APP_URL` | no | yes | the deployment URL (preview URL, later production URL) | loop |
| `CORS_ORIGIN` | no | optional | unset unless another site reads the API | loop |
| `RATE_LIMIT_PER_MIN` | no | optional | `120` | loop |
| `ASSISTANT_RATE_PER_MIN` | no | optional | `10` | loop |
| `ACCA_AI_MAX` | no | optional | `11` (lower it if summaries hit the time limit) | loop |
| `ODDS_API_FOOTBALL_LEAGUES` | no | optional | unset (default top five leagues) | loop |
| `HTTP_BACKOFF_MS` | no | optional | unset (default 800) | loop |
| `NODEJS_HELPERS` | no | yes | `0` (Express parses request bodies itself; Vercel helpers off, FACTS.md) | loop |
| `NODE_ENV`, `PORT` | no | **no** (Vercel sets them) | — | — |
| `BLOB_READ_WRITE_TOKEN` | yes | yes (daily backups, V-12) | set by connecting the Blob store `betpredict-backups` | integration |
| `VERCEL` | no | **no** (Vercel sets it to `1`) | — | —; read by the config since V-17: an unset `REDIS_URL` is then an error |

The loop re-checks this table against every `process.env`/`env.` name in `server/` and
`scripts/` each iteration it touches configuration, and adds any new name here.

### 20.0.6 Verify, do not assume

The loop must not rely on remembered Vercel behaviour. Before using any of these, read the
current official Vercel docs and record the facts with URLs in `FACTS.md`: Express /
Node.js function support and entry-point rules; function maximum duration and memory on
the owner's plan; Cron Jobs (schedule syntax, UTC, frequency per plan, the `CRON_SECRET`
header, retries and duplicate runs); filesystem limits; environment variable scopes;
Marketplace Redis options. Any feature named in 20.1–20.21 that the docs do not show is
recorded as "not available" and an alternative chosen; never invent configuration keys.

### 20.0.7 Rules that still apply from RALPH_LP.md

No bets, no betting sites, no real money, no passwords. Never print or commit a secret
(including in `vercel env pull` output: if pulled, the file stays git-ignored and is never
read into logs). Never fabricate test results, deployment URLs or measurements. Never
loosen a test, lint rule, coverage gate or CI job. Never disable deployment protection or
weaken authentication to make a check pass.


## PRIMARY DEPLOYMENT OBJECTIVE

Deploy the complete BETPREDICT application to Vercel using the user's existing Vercel workspace:

https://vercel.com/belo-s-projects

Vercel is the preferred cloud deployment platform for this project.

The objective is to deliver a fully functional, production-oriented, cloud-hosted BETPREDICT application.

This is NOT a frontend-only deployment.

The deployment architecture must support all application layers, including:

- Frontend application.
- Backend application.
- REST APIs or existing API architecture.
- Authentication and authorization.
- Database connectivity.
- Prediction engine.
- Odds and calculation services.
- Background processing.
- Scheduled tasks.
- External API integrations.
- File and image storage, if required.
- Caching and session management.
- Monitoring and application logging.
- Production environment configuration.

All components must communicate correctly in the deployed environment.

## 20.1 VERCEL ACCOUNT AND PROJECT DISCOVERY

Begin by inspecting the existing Vercel setup.

Use the Vercel CLI or available authenticated Vercel integration.

Target workspace:

`belo-s-projects`

Workspace URL:

`https://vercel.com/belo-s-projects`

Perform the following:

1. Check whether the Vercel CLI is installed.
2. Verify Vercel authentication.
3. Identify the authenticated account and team.
4. Inspect existing projects in the target workspace.
5. Identify any existing BETPREDICT Vercel project.
6. Inspect existing deployments.
7. Inspect connected Git repositories.
8. Review existing build configuration.
9. Review environment configuration without exposing secrets.
10. Identify the production domain and deployment configuration, if already configured.

Do not automatically create duplicate projects.

If BETPREDICT already exists, inspect and reuse the correct project.

If multiple possible projects exist, establish which one corresponds to the actual BETPREDICT repository before proceeding.

If authentication is unavailable, provide exact instructions for connecting the Vercel CLI.

Never request the user's Vercel password or expose access tokens.

## 20.2 VERCEL ARCHITECTURE ASSESSMENT

Inspect the existing BETPREDICT technology stack before choosing a deployment architecture.

Determine:

- Frontend framework.
- Backend framework.
- Runtime requirements.
- API architecture.
- Database.
- Redis or caching requirements.
- Background workers.
- Scheduled jobs.
- File storage.
- External integrations.
- WebSocket or real-time requirements.
- Long-running processes.
- CPU-intensive prediction calculations.

Evaluate the suitability of Vercel for every component.

Choose the simplest reliable architecture that supports the actual application requirements.

Do not force incompatible technologies into serverless functions.

### Preferred architecture

Where compatible with the existing application, prefer:

- Vercel for frontend hosting.
- Vercel Functions or supported backend services for APIs.
- Managed PostgreSQL for persistent relational data.
- Managed Redis-compatible infrastructure where caching or queues require it.
- Vercel Blob or suitable object storage for uploaded files.
- Vercel Cron or supported scheduling infrastructure for recurring tasks.
- Vercel Workflows or Queues for durable asynchronous processing where appropriate.
- External managed workers or Vercel Daemons where continuous background processing is genuinely necessary.

Use the existing technology stack wherever practical.

Do not introduce additional infrastructure without justification.

## 20.3 FULL-STACK BACKEND DEPLOYMENT

The backend must be fully functional after deployment.

If the backend currently runs as a traditional persistent server, determine whether it can safely operate using Vercel's supported backend deployment model.

Evaluate the following alternatives:

### Option A — Native Vercel Backend

Use the framework's supported Vercel runtime and API routing.

Appropriate for request-response workloads.

### Option B — Vercel Services

Where supported and appropriate, deploy frontend and backend services together.

Use private service bindings for internal communication where supported.

### Option C — Container-Based Backend

If the backend requires a traditional HTTP server, system dependencies or container runtime, evaluate Vercel's supported container deployment capabilities.

### Option D — Managed External Backend

If the backend requires persistent processes or infrastructure unsuitable for Vercel, deploy it to an appropriate managed hosting platform while keeping the frontend and supported application services on Vercel.

Do not sacrifice reliability to achieve an artificial single-platform deployment.

The final architecture must be documented with a clear explanation of every external service.

### Backend requirements

- Secure API endpoints.
- Production-grade error handling.
- Request validation.
- Authentication middleware.
- Authorization middleware.
- Database connection management.
- Proper timeouts.
- Rate limiting.
- CORS configuration.
- Structured logging.
- Health checks.
- Graceful failure handling.

Avoid in-memory session storage and local filesystem persistence across function invocations.

Use durable external storage for application state.

## 20.4 DATABASE AND PERSISTENT STORAGE

Inspect the existing database and determine whether it is compatible with the selected deployment architecture.

Prefer managed database infrastructure.

Evaluate suitable providers such as:

- Vercel Marketplace PostgreSQL integrations.
- Neon PostgreSQL.
- Supabase PostgreSQL.
- Other managed PostgreSQL providers where justified.

Preserve the existing database technology if migration is unnecessary. For BetPredict this is decided: Redis stays, no PostgreSQL migration (20.0.3).

### Database requirements

Implement or verify:

- Secure production connectivity.
- Connection pooling.
- Appropriate connection limits.
- SSL/TLS connections.
- Database migrations.
- Schema consistency.
- Index optimization.
- Transaction safety.
- Backup configuration.
- Recovery procedures.
- Data retention policies.

Never assume that a locally working database is accessible from Vercel.

Never use temporary serverless filesystem storage as a persistent database.

Never automatically overwrite or migrate a production database without explicit authorization and a verified recovery plan.

### Redis and caching

If BETPREDICT already uses Redis:

- Preserve the existing Redis business logic.
- Identify a Vercel-compatible managed Redis provider.
- Configure secure connections.
- Validate TLS where supported.
- Configure connection pooling or reuse appropriately.
- Implement sensible TTL policies.
- Verify cache invalidation.
- Redis is the system of record for BetPredict (20.0.3): make it durable with managed persistence, off-host backups and a tested restore, instead of adding a second database.

Do not remove Redis merely to simplify deployment.

## 20.5 PREDICTION ENGINE CLOUD COMPATIBILITY

The prediction engine is a critical component.

Evaluate whether its current execution model is suitable for Vercel.

Identify:

- CPU-intensive calculations.
- Long-running predictions.
- Historical data processing.
- Model inference.
- External data collection.
- Scheduled match analysis.
- Bulk prediction generation.
- Resource-intensive analytics.

Use synchronous Vercel Functions for workloads that fit the configured execution limits.

Use durable asynchronous processing for tasks that exceed request lifetimes.

Where necessary, introduce:

- Job queues.
- Background processing.
- Workflow orchestration.
- External managed workers.
- Retry handling.
- Idempotent job execution.
- Job status tracking.

A user request must not silently fail because a serverless function terminates.

Prediction jobs must have reliable status tracking and persistent results.

Never generate fabricated prediction results to compensate for failed background processing.

## 20.6 VERCEL CRON AND SCHEDULED TASKS

Inspect all existing scheduled jobs.

Identify recurring tasks such as:

- Match data synchronization.
- Upcoming fixture updates.
- Odds updates.
- Prediction generation.
- Prediction settlement.
- Historical performance calculations.
- Data cleanup.
- Scheduled reporting.

Move suitable recurring jobs to Vercel Cron or the currently supported Vercel scheduling mechanism.

Ensure scheduled endpoints:

- Require authentication.
- Validate execution authorization.
- Prevent unauthorized manual execution.
- Are idempotent.
- Handle duplicate invocations.
- Record execution history.
- Log failures.
- Support safe retries.

Do not assume scheduled execution is exactly once.

Use a database-backed job lock or equivalent coordination where required.

For tasks requiring durable execution, use a workflow or queue architecture instead of relying on a short HTTP request.

## 20.7 VERCEL PROJECT CONFIGURATION

Inspect and configure the appropriate project files.

Potential configuration files include:

- `vercel.json`
- `.vercelignore`
- `.gitignore`
- `package.json`
- Framework configuration.
- Monorepo configuration.
- Runtime configuration.
- Build scripts.

Only create or modify configuration when required.

Configure:

- Correct framework preset.
- Root directory.
- Build command.
- Install command.
- Output directory.
- Node.js or other supported runtime version.
- Function configuration.
- API routing.
- Rewrites and redirects.
- Headers.
- Cron schedules.
- Regional deployment preferences.
- Build caching where appropriate.

If the application is a monorepo, identify the correct application root and configure each Vercel project or service appropriately.

Do not introduce conflicting configurations.

Use the current official Vercel documentation for supported configuration and runtime capabilities.

## 20.8 ENVIRONMENT VARIABLES AND SECRETS

Create a complete environment variable inventory.

For each variable, document:

- Name.
- Purpose.
- Required or optional status.
- Application component.
- Environment scope.
- Whether it contains sensitive information.

Separate configuration for:

1. Development.
2. Preview.
3. Production.

Examples, only where required by the existing codebase:

`DATABASE_URL`
`DIRECT_DATABASE_URL`
`REDIS_URL`
`AUTH_SECRET`
`JWT_SECRET`
`NEXT_PUBLIC_APP_URL`
`API_BASE_URL`
`ODDS_API_KEY`
`SPORTS_DATA_API_KEY`
`CRON_SECRET`
`STORAGE_ACCESS_KEY`

These are examples, not instructions to invent variables or credentials.

### Security rules

- Store production secrets in Vercel environment variables.
- Use encrypted/secret variable types for credentials.
- Never commit secrets.
- Never expose private variables using public frontend prefixes.
- Never print secret values.
- Never copy production secrets into preview environments without justification.
- Validate required variables at startup.
- Document how each secret is provisioned.
- Redeploy after environment changes where required.

Generate an `.env.example` containing placeholder values only.

Do not invent production API credentials.

If required credentials are missing, identify them and request the minimum necessary user action.

## 20.9 FRONTEND AND BACKEND INTEGRATION

Ensure that the deployed frontend communicates with the deployed backend correctly.

Validate:

- API base URLs.
- Internal service bindings.
- Authentication cookies.
- Secure cookie settings.
- CORS.
- CSRF protection.
- Redirect URLs.
- OAuth callbacks.
- Webhook URLs.
- Public and private environment variables.
- Error responses.
- API timeouts.

Avoid hardcoded localhost references.

Search the entire codebase for:

- `localhost`
- `127.0.0.1`
- Development-only URLs.
- Hardcoded ports.
- Local database connections.
- Development secrets.

Replace development-only assumptions with environment-aware configuration.

Ensure browser requests use publicly accessible API routes or appropriately configured private service integrations.

## 20.10 DOMAIN AND HTTPS

Inspect the existing Vercel project domain configuration.

Use the existing Vercel-provided domain initially.

If a custom domain already exists, preserve and verify its configuration.

Configure:

- HTTPS.
- Canonical application URL.
- Secure redirects.
- Authentication callback URLs.
- CORS origins.
- Cookie domain and security attributes.
- Webhook endpoint URLs.

Do not purchase domains or modify external DNS records without authorization.

## 20.11 CI/CD AND GIT INTEGRATION

Establish a reliable deployment pipeline.

Connect the correct Git repository to the correct Vercel project where not already configured.

Use the following release model:

### Development

- Local development.
- Local tests.
- Development database.
- Development credentials.

### Preview

- Isolated preview deployments.
- Preview environment variables.
- Safe testing.
- No accidental production data modification.
- Automated build verification.

### Production

- Protected production branch.
- Successful quality gates.
- Controlled releases.
- Production environment variables.
- Deployment verification.
- Rollback readiness.

Implement Git-based deployments where appropriate.

Ensure that each deployment can be traced to a Git commit.

## 20.12 PRE-DEPLOYMENT QUALITY GATES

Before deployment:

1. Run dependency installation.
2. Run lint.
3. Run type checks.
4. Run unit tests.
5. Run integration tests.
6. Run production build.
7. Validate database migrations.
8. Scan for exposed secrets.
9. Run applicable dependency security audits.
10. Check for unsupported runtime APIs.
11. Validate all environment requirements.
12. Review deployment configuration.

Resolve deployment-blocking issues.

Do not bypass quality gates to force a successful deployment.

## 20.13 PREVIEW DEPLOYMENT

The first deployment must be a preview deployment whenever the target project already has a production deployment.

Use the authenticated Vercel CLI.

Typical workflow:

`vercel link`

`vercel pull`

`vercel build`

`vercel deploy --prebuilt`

Use the appropriate flags and workflow supported by the installed CLI version.

Do not assume the project is correctly linked simply because the CLI is authenticated.

Verify the actual team, project and repository mapping.

Test the preview deployment before considering production release.

## 20.14 PRODUCTION DEPLOYMENT

Production deployment is the final release stage.

Before production:

- Verify preview deployment.
- Verify database connectivity.
- Verify authentication.
- Verify core prediction workflows.
- Verify external API integrations.
- Verify scheduled tasks.
- Verify application security.
- Verify monitoring.
- Verify rollback procedures.

Use:

`vercel --prod`

ONLY after obtaining explicit user authorization for production deployment, which for this loop means an owner-written `docs/vercel/PRODUCTION_APPROVAL.md` (20.0.2).

A production deployment can affect live users and data.

Do not deploy to production merely because the Ralph loop has finished.

If production authorization is unavailable, complete the preview deployment and clearly report that production release remains pending.

## 20.15 POST-DEPLOYMENT VERIFICATION

A successful CLI command is not proof that the application is working.

Verify the actual deployment status.

Confirm:

- Deployment reaches Ready.
- Correct project and team.
- Correct deployment URL.
- Frontend loads.
- Backend responds.
- Health endpoint works.
- Database connectivity works.
- Authentication works.
- Protected routes work.
- Prediction workflows work.
- API integrations work.
- Persistent data survives new requests.
- Scheduled jobs are registered where configured.
- Background processing completes.
- Logs contain no critical errors.

Run smoke tests against the actual deployed URL.

Check browser console errors and network failures.

Verify mobile and desktop behavior.

Where appropriate, execute end-to-end browser tests against the preview deployment.

Do not disable deployment protection or weaken authentication to make tests pass.

## 20.16 ROLLBACK AND DISASTER RECOVERY

Establish a practical rollback strategy.

Document:

- Previous stable deployment.
- Rollback procedure.
- Database migration compatibility.
- Environment variable recovery.
- External service dependencies.
- Deployment restoration.
- Data recovery requirements.

Ensure application releases are compatible with database migrations during deployment transitions.

Do not perform destructive rollback operations without authorization.

## 20.17 VERCEL MONITORING

Configure or document the appropriate Vercel operational features:

- Deployment logs.
- Runtime logs.
- Function errors.
- Build failures.
- Performance monitoring.
- Speed Insights where appropriate.
- Web Analytics where appropriate.
- Usage and resource monitoring.
- Alerts where available.

Ensure sensitive information is never included in monitoring output.

## 20.18 DEPLOYMENT DOCUMENTATION

Create:

`docs/VERCEL_ARCHITECTURE.md`

`docs/VERCEL_DEPLOYMENT.md`

`docs/VERCEL_ENVIRONMENT_VARIABLES.md`

`docs/VERCEL_DATABASE.md`

`docs/VERCEL_OPERATIONS.md`

`docs/VERCEL_ROLLBACK.md`

Include:

- Deployment architecture.
- Project configuration.
- Vercel workspace.
- Required integrations.
- Environment variables.
- Database setup.
- Backend deployment.
- Background jobs.
- Cron configuration.
- CI/CD.
- Preview deployment.
- Production deployment.
- Monitoring.
- Troubleshooting.
- Recovery procedures.

Document actual configuration and verified deployment behavior.

## 20.19 VERCEL DEPLOYMENT ACCEPTANCE CRITERIA

The Vercel deployment is accepted only when the applicable criteria have been verified.

| Requirement | Acceptance criteria |
|---|---|
| Vercel account | Correct workspace verified |
| Project | Correct BETPREDICT project identified |
| Frontend | Successfully deployed and accessible |
| Backend | Successfully deployed and responding |
| APIs | Critical endpoints verified |
| Database | Secure persistent connectivity verified |
| Authentication | Login and authorization verified |
| Predictions | Critical prediction workflow verified |
| External integrations | Actual connectivity verified |
| Background jobs | Durable execution verified where required |
| Scheduled jobs | Correct schedules and authorization verified |
| Secrets | Secure environment configuration verified |
| CI/CD | Build and deployment workflow verified |
| HTTPS | Secure access verified |
| Monitoring | Operational visibility established |
| Recovery | Rollback procedure documented and assessed |

Mark each item as:

- VERIFIED
- PARTIALLY VERIFIED
- BLOCKED
- NOT IMPLEMENTED
- NOT APPLICABLE

Never mark a requirement VERIFIED based on configuration alone.

## 20.20 VERCEL FINAL DELIVERY REPORT

Include a dedicated deployment report in the final Ralph loop summary.

Provide:

1. Vercel workspace.
2. Vercel project name.
3. Project identifier, if available.
4. Git repository and branch.
5. Deployment architecture.
6. Frontend deployment URL.
7. Backend deployment URL or service binding.
8. Database provider.
9. Redis provider, if applicable.
10. Background processing architecture.
11. Cron and scheduled task status.
12. Environment variable configuration status.
13. Build command and result.
14. Deployment status.
15. Preview URL.
16. Production URL, if authorized and deployed.
17. Smoke test results.
18. Outstanding deployment blockers.
19. Rollback procedure.
20. Remaining infrastructure costs and plan limitations.

Never expose secrets, access tokens, database passwords or private connection strings.

## 20.21 FINAL VERCEL EXECUTION DIRECTIVE

The objective is to leave BETPREDICT running as a fully integrated cloud application, not merely to produce a successful frontend build.

Inspect the existing architecture.

Design the correct cloud deployment model.

Implement the necessary compatibility changes.

Configure Vercel.

Configure persistent infrastructure.

Deploy a preview.

Test the entire application.

Resolve deployment failures.

Document the operational architecture.

Obtain explicit authorization before production deployment.

The final result must be a working, verifiable BETPREDICT full-stack deployment within the user's Vercel workspace.

**A frontend-only deployment does not satisfy this mission.**

**A successful build does not satisfy this mission.**

**A deployment marked Ready does not, by itself, prove that the application works.**

The application must pass actual end-to-end verification.
