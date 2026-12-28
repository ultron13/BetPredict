// What a skill in .claude/skills must keep true (tests/scripts/skills.test.mjs, iteration 183).

const TOP = /^(?:api|config|docs|e2e|public|scripts|server|shared|src|tests|\.claude|\.github)\//
const ROOT_FILE = /^[\w.-]+\.(?:md|json|js|yml)$|^\.env\.example$/

const unique = (/** @type {string[]} */ list) => [...new Set(list)]

/** Repository paths in backticks; patterns, placeholders and temporary specs (e2e/zz-*) are left out. @param {string} text */
export const repoPaths = (text) => unique([...text.matchAll(/`([^`\s]+)`/g)]
  .map((m) => (m[1] ?? '').replace(/:\d+(?:-\d+)?$/, ''))
  .filter((p) => (TOP.test(p) || (ROOT_FILE.test(p) && /^[A-Z.]|^(?:package|vercel|skills-lock|tsconfig)/.test(p))) && !/[*<>{}]|\/zz-/.test(p)))

/** Names after `npm run`. @param {string} text */
export const commands = (text) => unique([...text.matchAll(/npm run ([a-z][\w:-]*)/g)].map((m) => m[1] ?? ''))

/** Relative Markdown links. @param {string} text */
export const links = (text) => unique([...text.matchAll(/\]\(([^)\s#]+)[^)]*\)/g)].map((m) => m[1] ?? '').filter((l) => !/^[a-z]+:/.test(l)))

/**
 * @param {{ name: string, files: { file: string, text: string }[], exists: (path: string) => boolean, scripts: string[] }} skill
 *   `exists` answers for a path from the repository's root or from the skill's folder
 */
export function problems({ name, files, exists, scripts }) {
  const main = files.find((f) => f.file === 'SKILL.md')
  if (!main) return ['SKILL.md is missing']
  const head = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(main.text)
  if (!head) return ['SKILL.md has no name and description in its front matter']
  const out = []
  if (head[1] !== name) out.push(`its name is "${head[1]}", not that of its folder`)
  if (!/\b(?:use|read)\b/i.test(head[2] ?? '')) out.push('its description does not say when to use it')
  if ((head[2] ?? '').length > 1024) out.push('its description is over 1,024 characters')
  for (const { file, text } of files) {
    for (const p of repoPaths(text)) if (!exists(p)) out.push(`${file} names ${p}, which does not exist`)
    for (const l of links(text)) if (!exists(l)) out.push(`${file} links to ${l}, which does not exist`)
    for (const c of commands(text)) if (!scripts.includes(c)) out.push(`${file} runs "npm run ${c}", which does not exist`)
  }
  return out
}
