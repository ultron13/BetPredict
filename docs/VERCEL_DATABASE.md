# Database on Vercel: Redis

Redis is the only database. It holds slates, accounts, sessions, rate limits, locks and job
records. There is no other store and no migration.

## Production's database since 2026-12-17: Redis Cloud `betpredict-redis-preview`

- **Why it moved.** Production ran on Upstash `betpredict-redis` (free tier). By 2026-12-15/16
  it had used up its monthly quota (500K commands, 10 GB bandwidth), about a week after it
  was created. Upstash then refused every command, even `PING`, with `ERR This database has
  reached current Fixed plan limits`. `/api/health` gave 503 `redis:false`, the data routes
  503, and every schedule failed, the daily backup included. The owner chose to move to
  another Redis rather than pay for Upstash.
- **What was done (2026-12-17):**
  1. the newest good backup, `redis/redis-2026-12-15T02-15-19Z.ndjson` (231 keys, checksum
     verified), was restored into `betpredict-redis-preview` after its 7 throwaway preview
     keys were flushed (owner's approval, same-day verified backup, per Rules below):
     `RESTORE_URL=… node scripts/redis-dump.mjs restore <file> --to-env RESTORE_URL --allow-remote`;
  2. `vercel storage update betpredict-redis -e development --yes` (Upstash off production);
  3. `vercel storage update betpredict-redis-preview -e production --yes`;
  4. `vercel redeploy <production URL> --target production`; then `/api/health` 200
     `redis:true`, and the 18:06 UTC fetch built the 2026-12-17 slate.
  `vercel storage` needs a newer CLI than v56 (v69 was used).
- **Lost:** everything written between the 2026-12-15 02:15 UTC backup and the lockout
  (accounts, saved bets and job records of those days). Slates were rebuilt by the fetch.
- **The database now:** Redis Cloud, free plan "Redis/30 MB", region iad1, policy
  `noeviction`, connected to **production only** (`REDIS_URL`, `rediss://`).
  **RAM only, no persistence:** a restart of that database loses everything since the last
  daily backup. This is a stopgap; see OA-11 in `docs/vercel/OWNER_ACTIONS.md`.
- **Previews have no database** until OA-11 is done: a preview answers 503.
- **Upstash `betpredict-redis`** stays connected to development only, unused. Its quota
  resets monthly; it is not to be reconnected to production on the free tier.

## Keeping usage small (2026-12-17)

Measured on a cold local server against a copy of production's data (Redis `INFO stats`):

| Cold request | Before | After |
|---|---|---|
| `/api/health` (every page load, every 15 min per open tab) | 210 commands, 915 KB | 9 commands, 27 KB |
| `/api/slate` | 6 commands, 824 KB | 6 commands, 27 KB |
| `/api/stats` | 9 commands, 7.7 MB | 6 commands, 46 KB |
| `/api/dates` | 9 commands, 7.7 MB | 6 commands, 7.6 KB |
| Whole database | 9.4 MB | 1.7 MB |

- **Slates and stored summaries are Brotli-packed** (`scripts/lib/store.mjs`, `pack`/`unpack`):
  stored as `br1:` + base64 of Brotli (quality 9) of the JSON. A 1.5 MB slate is ~35 KB.
  Values without the tag are read as plain JSON, so older data and restored backups still
  work. Text, not bytes, so the backup dump and `redis-cli` are unchanged.
  `npm run repack-slates` packs slates written before (keeps their TTL; run outside :01/:31).
- **Job lists use one `MGET`** (`listBy` in `scripts/lib/db.mjs`), not one `GET` per record.
- **`/api/health` reads only the two last-success job records** (`jobs:lastok:cron:settle`,
  `jobs:lastok:cron:backup`); the 200-job list only when one is missing.
- Each `/api` request still costs one `EVAL` for the shared rate limit (B-29).

## Before 2026-12-17: Upstash `betpredict-redis` (provisioned 2026-12-10)

- **Provider:** Upstash for Redis, through the Vercel Marketplace. Free tier: 256 MB,
  500K commands and 10 GB bandwidth a month.
- **Name:** `betpredict-redis`. **Region:** `iad1`, the same region as the project's
  functions.
- **Previews had their own database (V-18, 2026-12-10):** `betpredict-redis-preview`, Redis
  Cloud through the Vercel Marketplace, free plan "Redis/30 MB", region iad1, created with
  `vercel integration add redis --name betpredict-redis-preview --meta Region=iad1
  --no-connect --no-env-pull --no-claim`. Upstash gives a team one free database, and that
  one was production's. Since 2026-12-17 it is production's database (above).
- **Install, once:**
  ```
  vercel --scope belo-s-projects integration add upstash/upstash-kv --name betpredict-redis \
    --meta primaryRegion=iad1 -e production -e preview --no-env-pull --no-claim
  ```
  The integration sets `REDIS_URL` (and `KV_*`, which the app does not use).
- **Upstash defaults** (FACTS.md): persistence always on; eviction off by default, so data
  is never dropped for space.
- **To check on the live database (V-11/V-12):** that `EVAL` works (the lock release
  script) and the exact URL scheme.

## Client behaviour (`scripts/lib/store.mjs`, built in V-8)

- `rediss://` URLs use TLS; this is read from the URL.
- One client per process or function instance. Concurrent callers share one connect.
- **No offline queue:** commands fail at once while disconnected instead of waiting.
- **Connect timeout 5 s.** A client that never connected retries once, then fails.
  Measured: about 20 ms for a refused connection, 10.0 s for a host that never answers.
  Before V-8 it took 39 s.
- After a connection drops, it keeps reconnecting on the old schedule (21 retries, up to
  3 s apart).
- **Not covered:** a server that accepts the connection and then stops answering. Only the
  function's 300 s limit bounds that; `/api/health` has its own 2 s limit.

## Data lifetime

- Slates live 31 days (TTL) with a sorted index. Account and session data have their own
  TTLs (`docs/DATABASE.md`).
- Packed, a month of slates is about 1 MB; before packing (2026-12-17) a day's slate was
  ~1.5 MB in Redis, and a month would not have fit in the 30 MB database.

## Backups (V-12)

Upstash has no `BGSAVE` or dump file, so `scripts/redis-backup.sh` (Docker) cannot be used.
`scripts/redis-dump.mjs` makes a **logical** copy instead.
- **Read-only for the source:** it uses only `SCAN`, `TYPE`, `GET`, `ZRANGE` and `PTTL`.
- **Format:** NDJSON (a header line, then `{k, t, ttl, v}` per key), with a `.sha256`
  beside it. Both files are mode 600; they hold account data.
- **Types:** strings, sorted sets, hashes, sets and lists. Anything else stops the dump with
  an error rather than being skipped.
- **Not a point-in-time snapshot:** keys written during the dump may or may not be in it.
  Run it away from 00:00–00:15 local time.

Usage. The URL comes from a named variable, never the command line:

```
vercel env pull /tmp/prod.env --environment production --yes --scope belo-s-projects
SRC_URL=$(grep '^REDIS_URL=' /tmp/prod.env | cut -d= -f2- | tr -d '"'); rm /tmp/prod.env
SRC_URL=$SRC_URL npm run redis:dump -- --from-env SRC_URL --out <backup folder>
```

Restore with `RESTORE_URL=<target> npm run redis:dump-restore -- <file> --to-env RESTORE_URL`.
It checks the `.sha256`, refuses a non-empty target unless `--replace` is given, and refuses
a non-private host unless `--allow-remote` is given. Restoring into the cloud database also
needs a verified backup taken the same day and the owner's written approval (20.0.3). Then set the breaks
started since the backup again with `npm run redis:keep-breaks` (BACKUP_AND_RECOVERY.md).

**Drill, 2026-12-10:**
- **Dump of production:** 15 keys (13 strings, 2 sorted sets; families `cache`, `job`,
  `jobs`, `slate`), 1.77 MB, in 11.9 s from South Africa.
- **Restore** into an empty local scratch database: 333 ms.
- **Re-read:** identical keys, types and values, and TTLs within 10 minutes of the dump.
- **Refusals:** both checked (non-empty target, remote host).
- **Clean-up:** the scratch database was cleared and the dump deleted afterwards.

**Scheduled off-site copies (owner's request, 2026-12-10: on a different system):**
- **Where:** the private Vercel Blob store `betpredict-backups`, in **cdg1 (Paris)**. The
  data lives with another provider (Upstash) in another region (iad1).
- **How:** the `backup-daily` schedule (04:15 Africa/Johannesburg) calls
  `POST /api/cron/backup` (`server/backup.mjs`). It dumps every key, uploads
  `redis/redis-<UTC time>.ndjson` and its `.sha256` (private, never overwritten), and keeps
  the newest **30** good ones. A copy with fewer than half of the last good one's accounts gets a
  `.suspect` file beside it, and then nothing is deleted (iteration 216). If it did not succeed, `backup-missed` tries again hourly from 05:15 to
  09:15 (iteration 178). A call to `/api/cron/backup` itself always makes a new copy, unless the
  answer is `skipped` (`locked`): then call again.
- **Proven 2026-12-10:**
  - backup on production 200 in 1.9 s, 24 keys, 1.8 MB;
  - downloaded with `npm run redis:backup-fetch`;
  - restored into an empty scratch database, with identical keys and values.
- **Hobby Blob allowance** (docs, 2026-09-23): 1 GB storage, 10,000 simple and 2,000
  advanced operations, 10 GB transfer a month. The backup uses about 93 advanced
  operations (2 uploads and 1 list a day), one download of a copy a day, and about 54 MB. Over a limit, Blob stops for 30
  days (no charge).
- **Restore from the newest off-site copy:**
  ```
  vercel env pull .env.local --environment development --yes   # BLOB_READ_WRITE_TOKEN
  set -a; . ./.env.local; set +a
  npm run redis:backup-fetch -- --out backups/cloud
  RESTORE_URL=redis://127.0.0.1:6379/14 npm run redis:dump-restore -- backups/cloud/<file> --to-env RESTORE_URL
  ```
  Into the cloud database, add `--allow-remote --replace`, but only with the owner's
  written approval.
- **Contents:** a dump also contains short-lived `lock:*` and `rl:*` (rate-limit) keys. They
  expire by themselves (the longest `rl:*`, sign-up, after an hour). `rl:login:*` names are
  hashes; dumps made before iteration 95 (2026-12-23) can hold the addresses typed at sign-in in
  the 15 minutes before them.

## Rules

No `FLUSHDB`, key renames or data migrations against the cloud Redis without a verified
backup taken the same day and the owner's written approval.
