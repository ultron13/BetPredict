// Gives every Ralph loop run its own branch (owner's rule, 2026-12-10). Each loop prompt runs
// `npm run loop:branch` first in every iteration:
//
// - iteration 1 creates `loop/<task>-<start time>` from the newest `main`;
// - later iterations of the same loop stay on it (or switch back to it);
// - starting the loop again gives a new start time, so a new branch.
//
// The branch name comes from `.claude/ralph-loop.local.md`, the state file the Ralph plugin
// writes when a loop starts: its `started_at`, and the task file the prompt names.
// `main` deploys production, so loop work never lands there directly: it is merged once CI
// and the preview pass.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

export const STATE_FILE = '.claude/ralph-loop.local.md'

// The task file a prompt names, and the short name its branches get.
/** @type {Array<[RegExp, (m: RegExpMatchArray) => string]>} */
const TASKS = [
  [/PROMPT_([A-Z0-9_]+)\.md/, (m) => m[1].toLowerCase().replaceAll('_', '-')],
  [/\bPROMPT\.md/, () => 'build'],
  [/\bVERCEL\.md/, () => 'vercel'],
  [/\bRALPH_LP\.md/, () => 'ralph-lp'],
]

/** @param {string} text the state file */
export function parseLoopState(text) {
  const startedAt = text.match(/^started_at:\s*"?([^"\n]+)"?\s*$/m)?.[1]
  if (!startedAt) throw new Error(`${STATE_FILE} has no started_at`)
  const prompt = text.split(/^---\s*$/m).slice(2).join('---').trim()
  return { startedAt, prompt }
}

/** @param {{ prompt: string, startedAt: string }} loop */
export function branchName({ prompt, startedAt }) {
  let task = 'task'
  for (const [re, name] of TASKS) {
    const m = prompt.match(re)
    if (m) { task = name(m); break }
  }
  const stamp = startedAt.replace(/\.\d+/, '').replace(/[-:Z]/g, '').replace('T', '-')
  return `loop/${task}-${stamp}`
}

const defaultGit = async (/** @type {string[]} */ args) => (await promisify(execFile)('git', args)).stdout

/**
 * @param {{ git?: (args: string[]) => Promise<string>, readState?: () => Promise<string> }} deps
 * @returns {Promise<{ branch: string, action: 'kept' | 'switched' | 'created', base?: string }>}
 */
export async function ensureLoopBranch({ git = defaultGit, readState = () => readFile(STATE_FILE, 'utf8') } = {}) {
  let text
  try {
    text = await readState()
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') throw new Error(`no active Ralph loop (${STATE_FILE} is missing)`)
    throw e
  }
  const branch = branchName(parseLoopState(text))
  const current = (await git(['branch', '--show-current'])).trim()
  if (current === branch) return { branch, action: 'kept' }

  const exists = await git(['rev-parse', '--verify', `refs/heads/${branch}`]).then(() => true, () => false)
  let base = 'main'
  if (!exists) {
    // Start from GitHub's main unless local main has commits not pushed yet (or GitHub is
    // out of reach).
    const fetched = await git(['fetch', 'origin', 'main']).then(() => true, () => false)
    const localAhead = fetched && await git(['merge-base', '--is-ancestor', 'origin/main', 'main']).then(() => true, () => false)
    base = fetched && !localAhead ? 'origin/main' : 'main'
  }
  try {
    // git refuses rather than overwrite local changes; nothing is discarded.
    await git(exists ? ['switch', branch] : ['switch', '-c', branch, base])
  } catch (e) {
    throw new Error(`could not switch to ${branch}: ${e instanceof Error ? e.message : String(e)}`)
  }
  return exists ? { branch, action: 'switched' } : { branch, action: 'created', base }
}

/* v8 ignore start -- CLI entry */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  ensureLoopBranch()
    .then((out) => console.log(JSON.stringify(out)))
    .catch((e) => { console.error(e.message); process.exit(1) })
}
/* v8 ignore stop */
