# Owner actions

Only the owner can do these: they involve accounts, secrets, money or production
(VERCEL.md 20.0.2, 20.0.5). The loop never does them. It marks the items that wait on one as
`blocked` in `PLAN.md`. Each action has its status and exact commands. **Never paste a secret
into a chat or type it on a command line.** Use the piped forms below.

Run every command from the repository root on the `vercel/deploy` branch, after the loop has
linked the project (V-10). Until then, add `--scope belo-s-projects` and pick the
`betpredict` project when prompted.

## OA-1 Provision a managed Redis · done 2026-12-10 (`betpredict-redis`, Upstash, iad1)

BetPredict keeps Redis as its only database (20.0.3).

1. Vercel dashboard → `belo-s-projects` → Storage (or Marketplace) → **Upstash for Redis** →
   create one database for **preview**, connected to the `betpredict` project, Preview
   environment only. A second database for production comes later (OA-4).
2. Keep **eviction off**, which is the Upstash default (FACTS). Eviction would delete users
   and history when the database is full.
3. Pick the region nearest the function region (Vercel's default is `iad1`, US East) or
   tell the loop which region you chose.
4. The integration adds `REDIS_URL` and `KV_*` variables. Check that `REDIS_URL` starts
   with `rediss://` without printing it:
   `vercel env ls` shows the name, and in the Upstash console the TCP endpoint should start
   with `rediss://`.
5. Free tier: 250 MB and 500K commands a month (FACTS). The loop measures real usage on the
   preview (V-11) before you rely on it.

## OA-2 Add the secrets (preview first) · done 2026-12-10 by Claude at the owner's request (docs/vercel/SETUP.md)

From `.env`, without printing the values:

```bash
val() { grep -m1 "^$1=" .env | cut -d= -f2- | tr -d '\r\n'; }
val OPENROUTER_API_KEY    | vercel env add OPENROUTER_API_KEY    --environment preview --sensitive
val FOOTBALL_DATA_API_KEY | vercel env add FOOTBALL_DATA_API_KEY --environment preview --sensitive
# only if you have them:
val THE_ODDS_API_KEY      | vercel env add THE_ODDS_API_KEY      --environment preview --sensitive
val THESPORTSDB_KEY       | vercel env add THESPORTSDB_KEY       --environment preview --sensitive
```

Generated, never shown:

```bash
openssl rand -base64 32 | tr -d '\n' | vercel env add MFA_KEY       --environment preview --sensitive
openssl rand -hex 24    | tr -d '\n' | vercel env add METRICS_TOKEN --environment preview --sensitive
CRON_SECRET=$(openssl rand -hex 32)
printf %s "$CRON_SECRET" | vercel env add CRON_SECRET --environment preview --sensitive
printf %s "$CRON_SECRET" | gh secret set CRON_SECRET   # only if OA-3 picks GitHub Actions
unset CRON_SECRET
```

- If the CLI asks for a Git branch, press Enter to apply the value to all preview branches.
- Check with `vercel env ls`, which shows names only.
- Do **not** add `OPENAI_API_KEY` (unused) or `ADMIN_PASSWORD` (used only by the local
  `npm run create-admin`).
- Use different generated values for production later. `MFA_KEY` must never change once
  accounts use two-step sign-in.
- A change only reaches new deployments: tell the loop when this is done, and it
  redeploys the preview.

## OA-3 Choose the scheduler · done 2026-12-10: Vercel Schedules (owner asked Claude to choose)

- **Vercel Schedules** (Beta). Works on Hobby: every 15 minutes at most, 15 minutes of
  jitter, local time zones, up to 5,000 runs a month (FACTS).
  - **Recommended.** It needs no extra secret outside Vercel.
  - It is a Beta product, so its limits may change.
- **GitHub Actions `schedule:`**. The loop writes the workflow but leaves it switched off.
  - GitHub may delay scheduled runs.
  - It needs `CRON_SECRET` in GitHub secrets (see OA-2) and the deployment URL.

What is configured now (V-6), times in Africa/Johannesburg:
- fetch every hour at :01, so 00:01 is the midnight ticket build;
- settle every hour at :31;
- summaries every 15 minutes from 00:00 to 03:45.

That is about 1,984 runs a month.

- **To use Vercel Schedules:** nothing more than `CRON_SECRET` (OA-2). Production schedules
  start Active once production is deployed. Preview schedules start Inactive.
- **To use GitHub Actions instead:**
  1. Add the repository secret `CRON_SECRET` and the repository variable `APP_URL`.
  2. Uncomment the `schedule:` block in `.github/workflows/schedule.yml`.
  3. Remove `schedules` from `vercel.json`, so nothing runs twice.

You can test the workflow before choosing: Actions → "Scheduled endpoints" → Run.

Reply with your choice, or write it under this heading.

## OA-4 Review the preview and approve production · done 2026-12-10: the owner approved deploying this project ("please deploy always for this project") and deployed production first

When the preview is up and the loop's smoke tests are logged in `PROGRESS.md`:

1. Open the preview URL and try the app yourself.
2. If you want production, create `docs/vercel/PRODUCTION_APPROVAL.md` **yourself**. Name
   the exact action (for example `vercel --prod` of commit `<hash>`), the date and your
   name.
   - The loop never creates or edits that file.
   - Before the loop deploys production, provision the production Redis and add the
     production secrets (OA-1 and OA-2 with `--environment production`, new generated
     values).
3. Read the Vercel Hobby terms on commercial use first (FACTS, open question). The loop
   reports what the terms say before production.

## OA-4a The first deployment of `betpredict` · answered 2026-12-10: the owner wrote "please deploy always for this project". Vercel refuses a first preview, so the first deployment is `--prod`, made once Redis exists

Vercel's docs say: "The first deployment of a new project is always a production deployment,
even when you omit `--prod`." The loop may not make a production deployment (20.0.2). The
CLI has `vercel deploy --environment preview`, but the docs do not say whether it overrides
that rule, and the loop will not find out by trying.

Choose one:
- **(a) Recommended:** make the first deployment yourself:
  `vercel deploy --environment preview --scope belo-s-projects` from this folder (it is
  linked). Even if Vercel makes it production, it lives only at a `*.vercel.app` address
  behind Vercel Authentication, with no secrets yet, and there is no Git connection. After
  that, the loop's `vercel` runs are ordinary previews.
- **(b)** Write `docs/vercel/PRODUCTION_APPROVAL.md` yourself, naming this exact action
  ("first deployment of betpredict, which Vercel may mark production") and a date. The loop
  then runs (a) itself.

Waiting on this does not hold up OA-1 or OA-2. Those are needed for the smoke tests anyway.

## OA-7 Deployment Protection is off · decided 2026-12-10: keep it off. The owner wrote: "as we want the public to be view website, all users should be able to access the app"

At creation `betpredict` had Standard Protection (`ssoProtection:
all_except_custom_domains`). On 2026-12-10 it reads as none, and an anonymous request to the
preview URL gets the app. The loop has never run a protection command and may not change it
(20.0.7).
- **Keep it off:** preview URLs are public, and previews write to the production database.
- **Turn it back on:** `vercel project protection enable betpredict --scope
  belo-s-projects`, or Settings → Deployment Protection. The production domain stays public
  either way.

## OA-8 Approve a rollback drill · done 2026-12-10: the owner asked for it to be implemented; `npm run vercel:rollback-drill` ran on production (back in 8.6 s, forward by 16.2 s)

To move the Recovery row from PARTIALLY VERIFIED to VERIFIED, the loop would run, on
production:
1. `vercel rollback <previous production deployment>`;
2. check the site;
3. `vercel promote <current deployment>` back.

A minute or two on older code (the same code apart from docs, so no visible change). Say
"approve the rollback drill" to allow it.

## OA-9 Push `vercel/deploy` so GitHub CI runs · done 2026-12-10 (owner asked; CI green)

The loop may not push. Pushing the branch runs CI on it; no deployment follows, because the
project has no Git connection.

## OA-10 Accept the Redis Cloud terms (previews' own database) · done 2026-12-10 (owner accepted; V-18 done)

You asked for previews to have their own database (V-18).
- **Upstash:** a second database would need a paid plan, because the team's free Upstash
  database is production's.
- **Free route:** Redis Cloud, from Redis itself, on the Vercel Marketplace. Its terms are
  yours to accept:
  1. open https://vercel.com/belo-s-projects/~/integrations/accept-terms/redis?source=cli
  2. read the terms (https://redis.io/legal/cloud-tos/) and accept them;
  3. start the loop again. It creates `betpredict-redis-preview` in iad1 on the free plan,
     moves previews onto it, and proves the separation.
- **Until then:** previews keep using the production database.
- **If you would rather pay for Upstash:** say so, and the loop uses Upstash instead.

## OA-11 A persistent production database, and previews' own again · open since 2026-12-17; the owner chose on 2026-12-27 to wait until the app is fully built

Production was moved to the free Redis Cloud database on 2026-12-17, after Upstash's free
quota ran out (`docs/VERCEL_DATABASE.md`). That database is a stopgap:
- **RAM only, no persistence:** if it restarts, production loses everything since the last
  daily backup (04:15 Africa/Johannesburg).
- **30 MB:** enough for now (about 2 MB after packing), but with little headroom.
- **Previews have no database:** a preview answers 503.

To end it, pick one and tell Claude which:
1. **Upstash pay-as-you-go** for `betpredict-redis` (Upstash console → the database → plan).
   Then Claude restores the newest backup into it, moves it back to production
   (`vercel storage update betpredict-redis -e production --yes`), and gives previews
   `betpredict-redis-preview` again.
2. **A paid Redis Cloud plan** with persistence on for `betpredict-redis-preview`, and a
   second database for previews.

## OA-5 Domain and DNS · optional

The `*.vercel.app` address is used until you decide otherwise. Buying a domain and
changing DNS are yours to do.

## OA-6 Backup storage · done 2026-12-10: the owner asked for backups on a different system; Claude chose a private Vercel Blob store in Paris (cdg1), daily, keeping 30 (docs/VERCEL_DATABASE.md)

Pick where off-host Redis backups go. The tool and a restore drill are done (V-12,
`npm run redis:dump`); only the destination and schedule are missing. Each dump is about
1.8 MB today and holds account data (password hashes, sessions), so it must stay private.

Options, simplest first:
- **(a) Recommended: a folder on your own machine**, e.g. `~/backups/betpredict`, filled
  by a daily systemd timer or cron job on this computer. It is free, has no new accounts,
  and the data never leaves machines you control. It only runs while the computer is on.
- **(b) A private bucket (Cloudflare R2 or S3)**, filled by a scheduled GitHub Action. It
  runs even when your computer is off. It needs a bucket, an access key as a repository
  secret, and `REDIS_URL` as a repository secret.
- **(c) Vercel Blob (private)**, filled by a Vercel schedule. Everything stays in Vercel.
  A dump of all keys inside a function needs a code change, and the free Blob allowance
  applies.

Reply with a letter (and a folder or bucket name). The loop then sets up and tests the
schedule.
