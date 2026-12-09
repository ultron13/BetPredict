# Operations: backup, restore, rollback and incidents

BetPredict keeps everything in one Redis: users, sessions, saved accumulators (with their audit
trail), conversations, settings, slates and history (key layout: README, "Application data").
The JSON files in `public/data/` are snapshots the server can rebuild; Redis is the source of
truth. So the plan below is mostly about Redis.

## What protects the data

| Layer | What it covers | What it does not |
|---|---|---|
| AOF (`--appendonly yes`, `scripts/redis-up.sh`) | A crash or restart of Redis: at most about 1 s of writes lost | Losing the Docker volume or the disk; a bad write (it is faithfully kept) |
| RDB snapshots inside the volume (`save 3600 1 300 100 60 10000`) | The same, as a fallback file | The same |
| **Off-volume backups** (`npm run redis:backup`) | Losing the volume, the host, or data (restore an earlier copy) | Writes after the last backup |

## Backups

```bash
npm run redis:backup                       # -> backups/redis-<UTC time>.rdb + .sha256, keeps 14
bash scripts/redis-backup.sh <container> <dir> <keep>
```

The script asks Redis for a background save, waits for it to succeed, and copies the snapshot
out of the container. It only reads from the live server, so it is safe while the app is serving.
`backups/` is git-ignored: the files hold password hashes and user data. Copy them off the host
(object storage with encryption at rest, or another machine) and keep them private.

Schedule it, e.g. every 6 hours with cron (add next to the jobs `scripts/setup-cron.sh` installs):

```cron
15 */6 * * *  cd /path/to/BetPredict && bash scripts/redis-backup.sh betpredict-redis backups 28 >> logs/backup.log 2>&1
```

With a managed Redis (REDIS_URL pointing elsewhere), use the provider's snapshots instead and
rehearse their restore the same way.

## Restore (rehearsed)

```bash
npm run redis:restore -- backups/redis-<time>.rdb            # -> container betpredict-redis-restore on :6380
bash scripts/redis-restore.sh <file.rdb> <container> <port>
```

The script checks the `.sha256`, creates a **new** container and volume (it refuses to use the
live container's name), loads the snapshot, rebuilds the append-only file, and restarts the
container with the same settings as the live one. If the key count differs after that restart,
it fails.

Check the restored copy before switching to it:

```bash
PORT=3099 REDIS_URL=redis://127.0.0.1:6380 AUTO_UPDATE_MINUTES=0 node server/index.mjs &
curl -s localhost:3099/api/health          # {"status":"ok","redis":true,...}
curl -s localhost:3099/api/slate | head -c 300
```

Switch over:

1. Stop the API (`SIGTERM`; it drains connections) and the cron jobs.
2. Set `REDIS_URL` to the restored instance, or stop the old container and start the restored
   one on 6379 (`docker rm -f betpredict-redis-restore`, then `docker run ... -v
   betpredict-redis-restore-data:/data -p 6379:6379 ... --appendonly yes` under the live name).
3. Start the API and check `GET /api/health`. Sign in, open a saved accumulator, and load the
   day's slate.
4. Keep the old volume until the new one has run for a day.

Anything written after the backup was taken is lost, including accounts and saved accumulators.
Slates and results for that period come back on the next `npm run update` / settle run.

**Drill record:** 2026-12-09, local container, 76 keys (72 strings, 4 sorted sets). Every
key's value matched the live instance after restore. 76 keys after a container restart. An API
on the restored copy served the same slate as live (2026-12-09, 300 matches, 66 tickets).
Rehearse again after any change to the scripts or the Redis version, and at least quarterly.

## Rolling back a release

- **Code:** deploy the previous commit (`git checkout <tag or sha> && npm ci && npm run build`,
  restart). The API holds no state of its own besides Redis.
- **Data:** releases do not run destructive migrations. `npm run migrate` steps are additive
  and safe to repeat, and old code ignores fields it does not know (e.g. a tracked bet's
  `audit`, B-08). So a code rollback does not need a data restore. If a release did write bad
  data, restore the last backup taken before it, as above.
- Take a backup right before each deploy: `npm run redis:backup`.

## Incidents

- Every API response carries `X-Request-Id`. 500 responses return it as `requestId`, and the
  `request_failed` log line has the same id. Ask the user for it, then search the JSON logs for
  it.
- `GET /api/health` is 503 when Redis does not answer within the timeout. Check `docker ps`,
  `docker logs betpredict-redis`, and disk space (AOF growth).
- Settlement and mixed-leg stamping are idempotent. Re-running `npm run settle` after an
  outage is safe, and a settled result is never flipped by a later conflicting score.
