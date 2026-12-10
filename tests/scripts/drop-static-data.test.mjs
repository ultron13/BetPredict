// V-7: the Vercel build ships no committed data snapshot; the API serves the data from Redis.
import { describe, it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropStaticData } from '../../scripts/drop-static-data.mjs'

describe('V-7 dropStaticData', () => {
  it('removes dist/data and keeps everything else', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'bp-dist-'))
    await mkdir(join(dist, 'data', 'upcoming'), { recursive: true })
    await writeFile(join(dist, 'data', 'predictions.json'), '{}')
    await writeFile(join(dist, 'data', 'upcoming', '2026-12-11.json'), '{}')
    await mkdir(join(dist, 'assets'))
    await writeFile(join(dist, 'assets', 'index-abc.js'), '')
    await writeFile(join(dist, 'index.html'), '<!doctype html>')
    await dropStaticData(dist)
    expect((await readdir(dist)).sort()).toEqual(['assets', 'index.html'])
  })

  it('is a no-op when there is no dist/data', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'bp-dist-'))
    await expect(dropStaticData(dist)).resolves.toBeUndefined()
  })
})
