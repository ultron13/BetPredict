# Backup and recovery: backups, restore, rollback

Monitoring, alerts and incident handling are in [OPERATIONS.md](OPERATIONS.md); the container
route is in [DEPLOYMENT.md](DEPLOYMENT.md).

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

**Is it running? (S-10)** On Vercel, `/api/health` → `slo.objectives.backup` and the admin
Data quality panel show how long ago the last successful backup was.
- Met within 26 h, missed (look soon) within 50 h, missed after that.
- "Unknown" means no backup has been tried here yet, or the database was emptied since the last one. Tries that all failed are a breach.
- Missed at once when the newest copy lacks most accounts of the last good one (OPERATIONS.md, "Accounts are missing").
  While that lasts no old copy is deleted, and the marked copies do not count towards the number kept. Both backup scripts do this.
- Alert on `breach`. `npm run smoke:prod` fails on it.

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
2. **Set the breaks started since the backup again** (next section), before anyone can sign in.
3. Set `REDIS_URL` to the restored instance, or stop the old container and start the restored
   one on 6379 (`docker rm -f betpredict-redis-restore`, then `docker run ... -v
   betpredict-redis-restore-data:/data -p 6379:6379 ... --appendonly yes` under the live name).
4. Start the API and check `GET /api/health`. Sign in, open a saved accumulator, and load the
   day's slate.
5. Keep the old volume until the new one has run for a day.

### Breaks started since the backup

A backup does not know of a self-exclusion break started after it was made, so a restore alone opens those accounts
again. With the API stopped, set them again from the best of these that you have; more than one is fine. A break is
only ever made longer, so repeating it does no harm.

```bash
export RESTORE_URL=redis://127.0.0.1:6380
# 1. The old database, if it still answers. Finds every break.
OLD_URL=redis://127.0.0.1:6379 npm run redis:keep-breaks -- --from-env OLD_URL --to-env RESTORE_URL
# 2. A newer copy made with `npm run redis:dump`, for example of the damaged database. Finds every break up to then.
npm run redis:keep-breaks -- backups/redis-<time>.ndjson --to-env RESTORE_URL
# 3. The API's log since the backup, as JSON lines (docker logs, or vercel logs --json).
npm run redis:keep-breaks -- api.log --to-env RESTORE_URL
```

It prints `found`, `accounts` (breaks now in force), `addresses` (email addresses kept closed) and `missing`.
`missing` counts accounts that are not in the backup: a log names an account by its number only, so that person could
sign up again. Sources 1 and 2 keep the address closed instead. A log also goes back only as far as it is kept
(GO_LIVE.md 1.4). If none of the three covers the time since the backup, breaks may be lost: tell the owner before
opening the site. `npm run redis:dump-restore -- <file> --replace` keeps the breaks in the database it writes over by itself.

### What is lost

Anything else written after the backup was taken is lost, including accounts and saved accumulators.
Slates and results for that period come back on the next `npm run update` / settle run.

**Drill record:** 2026-12-09, local container, 76 keys (72 strings, 4 sorted sets). Every
key's value matched the live instance after restore. 76 keys after a container restart. An API
on the restored copy served the same slate as live (2026-12-09, 300 matches, 66 tickets).
**Drill 2 (sweep 30):** 2026-12-09, current code at `6492cc8`. Backup of the live local instance
(87 keys: 64 `job`, 11 `cache`, 7 `slate`, and `usage`, `settings`, `schema`, `jobs`) into a scratch
folder, then restore into a new container on :6391. All 87 values were byte-identical (`DUMP`
compared key by key). The current API on the restored copy answered 200 on health, live, dates,
slate and stats, and its `/api/dates`, `/api/slate` and `/api/accumulators/history` bodies hashed
the same as live. (`/api/stats` differs every call, because of its `updatedAt` time.) Not covered:
the local instance had no user, session, audit, rate-limit or two-step keys. Those are tested
against real Redis in the db15 suite, not in a restore drill.

Rehearse again after any change to the scripts or the Redis version, and at least quarterly.

## Rolling back a release

- **Code:** deploy the previous commit (`git checkout <tag or sha> && npm ci && npm run build`,
  restart). The API holds no state of its own besides Redis.
- **Data:** releases do not run destructive migrations. `npm run migrate` steps are additive
  and safe to repeat, and old code ignores fields it does not know (e.g. a tracked bet's
  `audit`, B-08). So a code rollback does not need a data restore. If a release did write bad
  data, restore the last backup taken before it, as above.
- Take a backup right before each deploy: `npm run redis:backup`.

## Recovery objectives

These are what the current setup can deliver, not promises measured in production:

| | Target | Basis |
|---|---|---|
| **RPO** (data you can lose) | ≤ 6 h for accounts and saved bets, with the 6-hourly backup above; ~1 s for a Redis crash (AOF) | backup schedule; AOF `everysec` |
| **RTO** (time to serve again) | ~15 min on the same host from a local backup | the 2026-12-09 drill took a few minutes for 76 keys; most of the time is the switch-over checks |
| Slates and results | rebuilt from the sources by the next fetch and settle | `npm run update` |

Not covered: losing the host *and* its local backups (copy them off the host), and a region-wide
outage (there is no second site).

## Compose deployments

With `docker-compose.yml` the Redis container has a compose name. Pass it to the scripts:
`bash scripts/redis-backup.sh "$(docker compose ps -q redis)" backups 28`. The restore script
creates a separate container as above; to switch over, point the API at it (`REDIS_URL` plus
`docker network connect <compose network> betpredict-redis-restore`). Do **not** copy a `dump.rdb`
into the existing `redis-data` volume: with AOF on, Redis loads the append-only file and ignores
the snapshot. The restore script avoids this by loading into an empty volume with AOF off, then
turning AOF on.
