# Rollback and recovery on Vercel

**Status:** procedures from the CLI's help and Vercel's docs. None has been run yet: there
is no deployment.

## Roll back the app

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
- **Cloud backups and a restore drill are V-12** (owner action OA-6: choose backup
  storage). Until that is done, there is no tested restore for the cloud database.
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
