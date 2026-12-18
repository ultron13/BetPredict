# Database (Redis)

Redis 7 is the only store. The key layout is listed in the README under "Application data
(Redis key schema)"; this page covers integrity, retention, migrations and access patterns.
Backups and restore are in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).

## Access layer

All application data goes through `scripts/lib/db.mjs` on a small key-value interface:
`redisKv` (node-redis) in production and `memoryKv` (same semantics, TTLs included) in tests.
One contract suite runs against both, and `tests/scripts/db-redis.integration.test.mjs` runs
the Redis-only paths against a real server (CI service container, database 15). Slates go
through `scripts/lib/store.mjs`.

## Integrity guarantees

| Guarantee | Mechanism | Test |
|---|---|---|
| A record and its index entry are written together or not at all | `kv.batch()` → `MULTI/EXEC` (B-02) | `db.test.mjs` B-02 |
| The 200-per-user saved-accumulator limit holds under concurrent saves | count checked inside the transaction (B-02) | `db.test.mjs` |
| Two edits of one accumulator cannot silently overwrite each other; an edit cannot resurrect a deleted record | `rev` + optional `ifRev` (409 `conflict`); the write is a Redis compare-and-set, safe across API processes (B-04, B-20) | `db.test.mjs` B-04, integration test B-20 |
| Deleting a user removes every key in one step | all keys gathered, then one `batch()` (B-18) | `db.test.mjs` B-18 |
| Email addresses are unique | `user:email:{email}` claimed with `SET NX` | `db.test.mjs` |
| Stake, cash-out, currency and placement edits are traceable | server-written `audit` list on the record, last 50 (B-08) | `db.test.mjs` B-08 |
| Money is exact | integer minor units in `shared/money.mjs`; stored stakes normalised to whole cents (B-01) | `money.test.mjs` |
| Settlement is idempotent | a graded result is never re-graded; re-runs change nothing (B-09) | `settle-idempotent.test.mjs` |
| A second-factor code works once; secrets are unreadable in a copy | `user.mfa` holds the AES-256-GCM-encrypted secret, the last used time step and SHA-256 hashes of the recovery codes (B-31-b-1) | `mfa.test.mjs` |
| Admin changes are traceable | `admin_audit:{id}` + `admin_audit:index` written in one batch; ids only, before and after values (B-31-a) | `admin-audit-db.test.mjs`, `admin-audit.test.mjs` |
| Rate limits hold across API processes | `rl:<limiter>:<client>` counters: one Lua script per hit (`INCR`, expiry set on the first hit), expiring with the window (B-29) | `rate-store.test.mjs`, integration test B-29 |
| Only one fetch runs at a time across replicas | `SET NX PX` lock `refresh`, 30 min TTL, released by owner | `auto-update.test.mjs` |
| Corrupt JSON never crashes a read | parse errors are logged and the record skipped | `db.test.mjs` |

## Retention

| Data | Kept | How |
|---|---|---|
| Slates and results | 31 days | key TTL + `slate:index` trimmed; stored Brotli-packed (`br1:` + base64) since 2026-12-17 |
| Admin audit trail | newest 1000 entries | trimmed on write |
| Rate-limit counters | one window (1 minute to 1 hour) | key TTL |
| Sessions | 30 days | key TTL; revoked on sign-out, password change, disable or delete |
| Jobs | latest 200, failures up to 500 | trimmed on write |
| Conversations | last 100 messages each | trimmed on append |
| Users, saved accumulators | until the user deletes them (self-service, B-22) or an admin does | — |

## Migrations

`npm run migrate` (`scripts/migrate.mjs`) applies numbered migrations in order and records the
last one in `schema:version` after each succeeds. Every migration must be safe to re-run, and
schema changes so far have been **additive**: new fields (`rev`, `audit`) are read as
defaults on older records, so old code ignores them and a release can be rolled back without a
data restore. Current schema version: 1 (baseline settings).

## Persistence settings

`scripts/redis-up.sh` and `docker-compose.yml` run Redis with `appendonly yes` (fsync every
second: at most ~1 s of writes lost in a crash) plus the default RDB snapshots. There is no
replica. Memory use is small: the 2026-12-09 drill restored 76 keys.

## Known limits

- Listing a user's accumulators or conversations reads the index, then every record in one pipelined
  batch (B-28: 200 records went from a 55.7 ms to a 5.6 ms median on local Redis).
- The refresh lock (`lock:refresh`, `SET NX PX`, 30 min) is released with a Lua compare-and-delete
  (`RELEASE_LOCK_LUA`), so a holder whose lock expired and was re-taken cannot delete the new
  holder's lock (B-30; tested against real Redis).
- Stats are computed from the retained slates in the API process (cached 15 s), not stored aggregates.
  That is cheap at 31 days of slates; longer history would need stored aggregates.
- No encryption at rest beyond what the host or provider gives the volume. Backups hold password
  hashes and user data: store them encrypted (BACKUP_AND_RECOVERY.md).
