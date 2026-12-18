// Fields this app adds to Express requests, for the type check (`npm run typecheck`).
// `id` is the correlation id set by the first middleware in server/app.mjs (X-Request-Id);
// `user` is the signed-in account set by server/auth.mjs (null when signed out), and
// `sessionToken` that session's cookie value.
export {}

declare global {
  namespace Express { interface Request { id?: string; user?: AppUser | null; sessionToken?: string | null } }
  /** A stored account as server/auth.mjs attaches it (`DbUser` in scripts/lib/db.mjs, `user:<id>`). */
  type AppUser = import('../scripts/lib/db.mjs').DbUser
}
