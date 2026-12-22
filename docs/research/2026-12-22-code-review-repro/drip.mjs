import http from 'node:http'
import { getHtml } from '../../../scripts/lib/http.mjs'
const srv = http.createServer((req, res) => { res.writeHead(200, {'content-type':'text/html'}); res.write('a'); let n=0; const t=setInterval(()=>{ res.write('b'); if(++n===6){clearInterval(t);res.end()} },500) })
srv.listen(0, async () => {
  const t0 = Date.now()
  try { const s = await getHtml(`http://127.0.0.1:${srv.address().port}/`, { timeoutMs: 300, retries: 0 }); console.log('resolved after', Date.now()-t0, 'ms with timeoutMs 300, len', s.length) } catch(e) { console.log('threw after', Date.now()-t0, e.message) }
  srv.close()
})
