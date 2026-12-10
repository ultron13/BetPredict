// Vercel Function entry: every /api/* request (vercel.json rewrites) goes to the Express app.
// See server/vercel.mjs. The container route is server/index.mjs.
import { createHandler } from '../server/vercel.mjs'

export default createHandler()
