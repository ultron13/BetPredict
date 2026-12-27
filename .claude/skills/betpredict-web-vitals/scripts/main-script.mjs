// What fills the main script (gzipped, each file on its own), and which exports in it are used only by
// pages that load on demand: candidates for a file of their own.
//   node .claude/skills/betpredict-web-vitals/scripts/main-script.mjs
import { build, transformWithEsbuild } from 'vite'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
const root = process.cwd() + '/'
const r = await build({ root, logLevel: 'silent', build: { write: false } })
const e = r.output.find((o) => o.isEntry); const ids = Object.keys(e.modules)
const uses = new Map()
for (const id of ids.filter((i)=>!i.includes('node_modules')&&!i.startsWith('\0'))) {
  const t = readFileSync(id,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'')
  for (const m of t.matchAll(/(?:import|export)\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s+'(\.[^']+)'/g)) {
    const f = resolve(dirname(id), m[3]); const s = uses.get(f) ?? new Set(); uses.set(f,s)
    if (m[1]) s.add('default'); for (const n of (m[2]??'').split(',')) if (n.trim()) s.add(n.trim().split(/\s+as\s+/)[0]) }
}
const out=[]
for (const id of ids) { if (id.includes('node_modules')) continue; const m=e.modules[id]; if(!m.code) continue
  let min=''; try { min=(await transformWithEsbuild(m.code,'x.js',{minify:true})).code } catch {}
  const un=m.renderedExports.filter((x)=>!(uses.get(id)?.has(x)))
  out.push([gzipSync(min).length, id.replace(root,''), 'used: '+[...(uses.get(id)??[])].filter(x=>m.renderedExports.includes(x)).join(','), 'on demand only: '+un.join(',')]) }
out.sort((a,b)=>b[0]-a[0]); for (const o of out.slice(0,34)) console.log(o.join(' | '))
const nm={}; for (const id of ids) if (id.includes('node_modules')) { const k=id.split('node_modules/').pop().split('/').slice(0,id.includes('/@')?2:1).join('/'); nm[k]=(nm[k]??0)+gzipSync(e.modules[id].code??'').length }
console.log(nm, 'entry gz', gzipSync(e.code,{level:9}).length)
