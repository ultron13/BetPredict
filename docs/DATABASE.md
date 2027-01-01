# Database (Redis)

Redis 7 is the only store. This page lists every key the code writes (the key registry below;
`tests/scripts/redis-keys.test.mjs` fails when code writes a key family it does not list), then
covers integrity, retention, migrations and access patterns.
Backups and restore are in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).

## Key registry

Audited 2026-12-19 (enterprise iteration 36). `{…}` is a variable part. Every key with a
variable part either expires or sits in a set that bounds it, except users' own records, kept
until they are deleted.

| Key | Type | Lifetime | Written by | Holds |
|---|---|---|---|---|
| `schema:version` | string | permanent | `scripts/migrate.mjs` | last applied migration |
| `settings` | string (JSON) | permanent | `db.mjs` | validated settings; defaults fill gaps |
| `user:{id}` | string (JSON) | until deleted | `db.mjs` | account: lower-case email, password hash, role, MFA, self-exclusion end, accepted versions of the terms, own monthly limit |
| `user:email:{email}` | string | until deleted | `db.mjs` | user id; uniqueness claimed with `SET NX`, for 60 s until the account is saved with it (one `MULTI`), so a sign-up that fails frees the address; a change of address and a deletion swap or remove it in the same step as the account |
| `exclusion:email:{sha256}` | string | until the break ends (TTL) | `db.mjs` | end of a self-exclusion break kept when its account is deleted or changes email during it; the key is the SHA-256 of the address, never the address; `createUser` refuses that address until it expires |
| `users:index` | sorted set | permanent | `db.mjs` | user ids by creation time |
| `users:lastused` | sorted set | permanent; an entry goes with its account | `db.mjs` | user ids by last sign-in (iteration 138); where none was recorded, by the first daily check. Read by the job that deletes unused accounts |
| `session:{sha256(token)}` | string (JSON) | key TTL, 30 days | `db.mjs` | session; only the token's hash is stored |
| `user:{id}:sessions` | sorted set | until deleted; expired entries dropped on each new session | `db.mjs` | session hashes by expiry |
| `acca:{id}` | string (JSON) | until deleted | `db.mjs` | saved accumulator with `rev` and `audit` |
| `user:{id}:accas` | sorted set | until deleted; at most 200 | `db.mjs` | accumulator ids by last update |
| `calls:{userId}` | string (JSON) | until deleted; the newest 500 | `db.mjs` (`updateCalls`) | the reader's own calls with their results (iteration 210), one list an account; written in one step with the account's `ver` |
| `conv:{id}` | string (JSON) | until deleted; last 100 messages | `db.mjs` | assistant conversation and its slip |
| `user:{id}:convs` | sorted set | until deleted | `db.mjs` | conversation ids by last update |
| `user:{id}:mfafail` | sorted set | trimmed to the last hour on read; deleted with the account | `db.mjs` | wrong second-factor codes, for the per-account limit (iteration 80) |
| `mfa:used:{id}:t:{step}`, `mfa:used:{id}:r:{hash}` | string | 3 minutes (time step) or 1 day (recovery code) | `db.mjs` | a spent code, claimed with SET NX so it works once (iteration 81) |
| `push:keys` | string (JSON) | permanent | `db.mjs` | the site's key pair for notices to devices, made on first use (iteration 151). If it is lost, a browser subscribes again at its owner's next visit |
| `push:device:{sha256(address)}` | string (JSON) | key TTL: its sign-in's life | `db.mjs` | a device that gets notices: account, session, push address and keys, choices, followed names, closed match notices, time zone; removed when the session is gone |
| `user:{id}:push`, `push:index` | sorted sets | until deleted; expired entries dropped on use; at most 10 an account | `db.mjs` | device ids by expiry, for the account and over all |
| `push:sent:{device}:{sha256(notice)}` | string | 2 days (TTL) | `db.mjs` | a notice claimed with SET NX before it is sent, so each goes once |
| `job:{id}` | string (JSON) | while indexed | `db.mjs` | a job run (fetch, settle, cron steps, backup) |
| `jobs:index`, `jobs:failures` | sorted sets | latest 200 / up to 500 failures, trimmed on write | `db.mjs` | job ids by start time |
| `jobs:lastok:{type}` | string (JSON) | permanent, one per job type | `db.mjs` | the last successful job of that type (S-10) |
| `admin_audit:{id}` | string (JSON) | while indexed | `db.mjs` | an admin action: ids, before and after |
| `admin_audit:index` | sorted set | newest 1000 | `db.mjs` | audit ids by time |
| `usage:tools:calls`, `usage:tools:errors` | sorted sets | permanent; one member per tool name | `db.mjs` | assistant tool call and error counts |
| `cache:{key}` | string (JSON) | key TTL | `db.mjs` (`cacheSet`) | `cache:assistant-quota` (until the OpenRouter allowance resets), `cache:stats:fd:{path}` (football-data.org answers), `cache:calls-settled` (the local day every account's calls last got their results, `account-calls.mjs`) |
| `slate:{date}` | string (Brotli-packed JSON) | key TTL, 31 days | `store.mjs` | a day's slate: matches, tips, odds, probabilities, results, tickets |
| `slate:index` | sorted set | trimmed to 31 days | `store.mjs` | retained dates by day number; the next days' slates are stored without an entry (I-20) |
| `slate:rev` | string (counter) | permanent | `store.mjs` | bumped on every slate write or trim; stored summaries are valid for one value |
| `summary:{name}` | string (packed JSON) | key TTL, 1 hour | `store.mjs` | `summary:stats` and `summary:dates`, computed from the retained slates |
| `archive:ledger:{date}` | string (Brotli-packed JSON) | permanent | `store.mjs` (`saveLedgerDay`, from `settle.mjs`) | a slate date's graded predictions, one row each (`track-record.mjs` ledger rows with a fixture id); rewritten while the date is retained, kept as last graded after |
| `archive:ledger:dates` | sorted set | permanent | `store.mjs` | archived dates by day number |
| `posted:log` | sorted set | permanent; about 400 bytes an entry, 3 to 9 a day | `store.mjs` (`appendPosted`) | the fingerprints of the accumulators as posted, by place in the chain (`posted-record.mjs`); an entry and its file are added by one Lua script, only while the newest entry is the one it follows |
| `posted:index` | hash | permanent; about 70 bytes an entry | `store.mjs` (`appendPosted`) | fingerprint → its number in `posted:log`, so that one is found without reading the list; filled from the list when it lacks entries (`getPosted`) |
| `posted:file:{sha256}` | string (Brotli-packed text) | key TTL, 31 days | `store.mjs` (`appendPosted`) | the file itself, whose SHA-256 is its key |
| `lock:{name}` | string | `PX` TTL, 30 minutes | `store.mjs` | `lock:refresh`: one fetch or settle at a time across replicas |
| `rl:{limiter}:{client}` | string (counter) | the limiter's window | `server/rate-store.mjs` (prefix set in `server/build.mjs`) | rate-limit hits; the client is the network, plus the account id for `account`; for `login` it is a hash of the network and the address typed (never the address); limiters `api`, `burst`, `login`, `register`, `account`, `assistant`, `assistant-stop`, `client-errors`, `refresh` |
| `idem:{sha256}` | string (JSON) | `PX` TTL, 24 hours | `server/idempotency.mjs` | an `Idempotency-Key` record: hash of scope (user or IP), method, path and key |

## Lookups and indexes

Matches, odds and predictions are not separate keys: they are fields of the day's slate
document, and every read finds them through the date.

| Lookup | How | Cost |
|---|---|---|
| A day's matches, tips and odds (`/api/slate?date=`) | one `GET slate:{date}`, cached in the process | one key |
| An accumulator leg's match (settlement, the tracker, mixed tickets) | the leg stores its `date`, sport and match id: `GET slate:{date}`, then the id within it | one key |
| Statistics, dates index, backtest, accumulator history | all retained slates in one `MGET`, computed in the process (cached 15 s) and stored as `summary:{name}` for cold instances | 31 keys, about once per scheduled run |
| Everything about one account (`POST /api/auth/export`, `server/account-export.mjs`) | the user's three sorted sets, `MGET`s of 10 conversations at a time, and the admin audit list; a new per-user key belongs there and in `deleteUser` | one account |
| A user's accumulators, conversations, sessions | the user's sorted set, then one pipelined `MGET` (B-28) | one set + its records |
| A user by email | `GET user:email:{email}` | one key |

No lookup scans keys (`SCAN` is used only by the backup dump), and none reads a slate it does
not need, so no secondary index is missing. An index by team or match id across dates would
only pay off with history beyond the 31 retained days or a per-team page; neither exists.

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
| Email addresses are unique | `user:email:{email}` claimed with `SET NX`; a change of address goes through `COMMIT_IF_VER_LUA`, which refuses a held one | `db.test.mjs` |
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
| Graded-prediction archive | permanent | one packed key per slate date, written at settlement (about 4.5 KB packed for the 421 graded predictions of 10 Dec 2026, so roughly 2 MB a year); read by `/api/backtest` and `/api/source-record` for the days before the retained window |
| Admin audit trail | newest 1000 entries | trimmed on write |
| Rate-limit counters | one window (1 minute to 1 hour) | key TTL |
| Sessions | 30 days | key TTL; revoked on sign-out, password change, disable or delete; expired entries leave the user's session index when a new session starts (before 2026-12-19 they stayed until sign-out) |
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
