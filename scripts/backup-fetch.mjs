// Download the newest good off-site Redis backup from the private Blob store (V-12):
//
//   vercel env pull .env.local --environment development --yes   # BLOB_READ_WRITE_TOKEN
//   npm run redis:backup-fetch -- [--out backups/cloud]
//   npm run redis:backup-accept      # the newest copy is right although many accounts are gone (OPERATIONS.md)
//   RESTORE_URL=redis://127.0.0.1:6379/14 npm run redis:dump-restore -- <file> --to-env RESTORE_URL
//
// The files are written mode 600: they hold account data.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { acceptBackup, dumpsIn, listBackups } from '../server/backup.mjs'

/**
 * Save the newest good dump and its .sha256 into `dir`; returns { file, skipped }. Newer copies marked suspect (most
 * accounts missing: an emptied database) are skipped and counted: they are not what a restore needs.
 */
export async function fetchLatestBackup({ blob = null, dir = 'backups/cloud', env = process.env }) {
  if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set: run `vercel env pull .env.local --environment development --yes` and load it')
  const store = blob ?? (await import('@vercel/blob'))
  const { dumps, good } = dumpsIn(await listBackups(store))
  const newest = good.at(-1)
  if (!newest) throw new Error(dumps.length ? 'every backup in the Blob store is marked suspect (docs/OPERATIONS.md)' : 'no backups in the Blob store yet')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  for (const p of [newest, `${newest}.sha256`]) {
    const got = await store.get(p, { access: 'private', useCache: false })
    if (!got || got.statusCode !== 200) throw new Error(`could not download ${p}`)
    await writeFile(join(dir, basename(p)), Buffer.from(await new Response(got.stream).arrayBuffer()), { mode: 0o600 })
  }
  return { file: join(dir, basename(newest)), skipped: dumps.filter((p) => p > newest).length }
}

/* v8 ignore start -- CLI entry */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--out')
  const run = process.argv.includes('--accept') ? acceptBackup() : fetchLatestBackup({ dir: i === -1 ? undefined : process.argv[i + 1] })
  run
    .then((out) => console.log(JSON.stringify(out)))
    .catch((e) => { console.error(e.message); process.exit(1) })
}
/* v8 ignore stop */
