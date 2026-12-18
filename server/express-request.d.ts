// Fields this app adds to Express requests, for the type check (`npm run typecheck`).
// `id` is the correlation id set by the first middleware in server/app.mjs (X-Request-Id);
// `user` is the signed-in account set by server/auth.mjs (null when signed out).
export {}

declare global {
  namespace Express {
    interface Request {
      id?: string
      user?: AppUser | null
    }
  }

  /** A stored account as server/auth.mjs attaches it (scripts/lib/db.mjs, `user:<id>`). */
  interface AppUser {
    id: string
    email?: string
    role: string
    passwordHash?: string
    disabled?: boolean
    mfa?: unknown
    mfaPending?: unknown
    excludedUntil?: string
    excludedAt?: string
    createdAt?: string
    updatedAt?: string
  }
}
