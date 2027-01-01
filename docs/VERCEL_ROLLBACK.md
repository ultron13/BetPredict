# Rollback and recovery on Vercel

**Status:** both proven on production on 2026-12-10.
- **App:** `npm run vercel:rollback-drill` rolled back in 8.6 s and forward again by 16.2 s.
- **Data:** a Blob backup was restored identically.

## Roll back the app

**Drill (any time):** `npm run vercel:rollback-drill` (`scripts/rollback-drill.mjs`). It:
1. notes the deployment production serves now;
2. rolls back to the previous Ready one and waits until `betpredict-xi.vercel.app` serves it
   with `/api/health` 200 and `redis:true`;
3. promotes the current one back and checks again.

It always promotes back, and if both steps fail it reports both. Run on 2026-12-10: back in
8.6 s, forward by 16.2 s, and all four schedules `active` afterwards.

**For real:**

Deployments are immutable, so going back means pointing production at an older one.

```
vercel ls betpredict --scope belo-s-projects              # find the last good deployment
vercel rollback <deployment-url> --scope belo-s-projects  # production now serves it
vercel rollback status betpredict --scope belo-s-projects
```

- Afterwards, `vercel promote <deployment-url>` makes a newer deployment current again.
- A rollback changes code only. Environment variables and Redis data stay as they are. If
  a deployment wrote bad data, restore the data separately (below).
- Schedules follow the production deployment's `vercel.json`.

## Stop traffic

`vercel project pause betpredict --scope belo-s-projects` shows visitors an error page.
`vercel project resume betpredict` undoes it. Use it if a release is harmful and no good
deployment exists.

## Recover data

- **Data in Redis is the only state.** Slates rebuild themselves: the next
  `/api/cron/fetch` builds today's slate from the sources. Accounts, sessions and history
  cannot be rebuilt; they need a backup.
- **Cloud backups:** `npm run redis:dump` / `npm run redis:dump-restore`
  (`docs/VERCEL_DATABASE.md`). A restore of a production dump was drilled on 2026-12-10.
  Scheduled copies wait on OA-6 (where backups are stored).
- **Restoring into the cloud database after data loss:**
  1. Dump what is there now (even if damaged).
  2. Get the owner's written approval.
  3. Run `npm run redis:dump-restore -- <file> --to-env RESTORE_URL --allow-remote
     --replace`. Breaks running in the database it writes over are kept.
  4. Set the breaks started since the backup again, from the dump of step 1 and from the logs: `npm run
     redis:keep-breaks` (BACKUP_AND_RECOVERY.md, "Breaks started since the backup"). Into an empty
     database this is the only thing that keeps them.
- **Local backups** (`npm run redis:backup`, `docs/BACKUP_AND_RECOVERY.md`) cover the local
  and Docker Redis only.
- **Never `FLUSHDB`** or rename keys in the cloud database without a backup verified the
  same day and the owner's written approval.

## Recover a secret

- `CRON_SECRET`, `METRICS_TOKEN`: generate new values and redeploy (see
  `VERCEL_ENVIRONMENT_VARIABLES.md`).
- `MFA_KEY` cannot be recovered from Vercel. The owner's copy is in
  `/home/belo/.config/betpredict/vercel-secrets.env`. Without it, users must set up
  two-step sign-in again.
