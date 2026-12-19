// Download the newest off-site Redis backup from the private Blob store (V-12):
//
//   vercel env pull .env.local --environment development --yes   # BLOB_READ_WRITE_TOKEN
//   npm run redis:backup-fetch -- [--out backups/cloud]
//   RESTORE_URL=redis://127.0.0.1:6379/14 npm run redis:dump-restore -- <file> --to-env RESTORE_URL
//
// The files are written mode 600: they hold account data.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BACKUP_PREFIX } from '../server/backup.mjs'

/** Save the newest dump and its .sha256 into `dir`; returns { file }. */
export async function fetchLatestBackup({ blob = null, dir = 'backups/cloud', env = process.env }) {
  if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set: run `vercel env pull .env.local --environment development --yes` and load it')
  const store = blob ?? (await import('@vercel/blob'))
  /** @type {string[]} */
  const paths = []
  /** @type {string | undefined} */
  let cursor
  do {
    const page = await store.list({ prefix: BACKUP_PREFIX, cursor, limit: 1000 })
    paths.push(...page.blobs.map((b) => b.pathname))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  const newest = paths.filter((p) => p.endsWith('.ndjson')).sort().pop()
  if (!newest) throw new Error('no backups in the Blob store yet')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  for (const p of [newest, `${newest}.sha256`]) {
    const got = await store.get(p, { access: 'private', useCache: false })
    if (!got || got.statusCode !== 200) throw new Error(`could not download ${p}`)
    await writeFile(join(dir, basename(p)), Buffer.from(await new Response(got.stream).arrayBuffer()), { mode: 0o600 })
  }
  return { file: join(dir, basename(newest)) }
}

/* v8 ignore start -- CLI entry */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--out')
  fetchLatestBackup({ dir: i === -1 ? undefined : process.argv[i + 1] })
    .then((out) => console.log(JSON.stringify(out)))
    .catch((e) => { console.error(e.message); process.exit(1) })
}
/* v8 ignore stop */
