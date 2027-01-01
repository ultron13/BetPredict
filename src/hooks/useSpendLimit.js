// The reader's own monthly limit (shared/spend-limit.mjs): in their account when signed in, else in
// this browser. The two are never mixed: a shared computer must not show one person's to another.
import { useAuth } from './useAuth.js'
import { setSpendLimit } from '../lib/auth.js'
import { browserStore } from '../lib/browserStore.js'
import { makeLimit, readLimit } from '../../shared/spend-limit.mjs'

/** @typedef {import('../../shared/spend-limit.mjs').SpendLimit} SpendLimit */
export const LIMIT_KEY = 'betpredict.limit'

const store = browserStore(LIMIT_KEY, (raw) => readLimit(JSON.parse(raw ?? 'null')), /** @type {SpendLimit | null} */ (null), JSON.stringify)

export function useSpendLimit() {
  const auth = useAuth()
  const local = store.use()
  const user = auth?.user
  /** @param {{ amount: number, currency: string } | { remove: true } | { reviewed: true }} change */
  const save = async (change) => {
    if (user) return auth.setUser(await setSpendLimit(change))
    if ('amount' in change) store.set(makeLimit(change.amount, change.currency))
    else store.set('remove' in change || !local ? null : { ...local, reviewedAt: new Date().toISOString() })
  }
  // Until the account is known, neither: this browser's limit may not be this person's.
  return { ready: !auth || (auth.status !== 'loading' && !auth.unreachable), signedIn: Boolean(user), limit: user ? readLimit(user.spendLimit) : local, save }
}
