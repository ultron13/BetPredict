// "Download my data" (iteration 121; POPIA s23, GDPR Art. 15 and 20): one JSON document with
// everything stored about an account, except its secrets. A new kind of per-user record in
// scripts/lib/db.mjs belongs here too, as it does in deleteUser.
import { AUDIT_KEEP } from '../scripts/lib/db.mjs'

/** @typedef {import('../scripts/lib/db.mjs').Db} Db */
/** @typedef {import('../scripts/lib/db.mjs').DbUser} DbUser */
/** @typedef {{ id: string, at: string, by: string, action: string, target: string | null, before: unknown, after: unknown }} AdminAction */

/** What the document leaves out, said in the document itself. */
export const LEFT_OUT = [
  'Your password hash, two-step sign-in key and recovery codes, which are secrets. We cannot read your password.',
  'The addresses and keys that let us send notices to your devices, which are secrets.',
  'Short-lived security records, such as sign-in attempt counters, which expire on their own.',
  'Server logs and daily backups, which are replaced over time.',
  'What this browser keeps by itself, such as your theme and an unsaved accumulator.',
]

/** @param {Record<string, unknown>} record its owner is the account the document is about */
const own = ({ ownerId: _owner, ver: _ver, ...rest }) => rest

/**
 * The document in pieces. Conversations have no limit on their number, so they are read and
 * sent a few at a time rather than held at once or cut off.
 * @param {Db} db @param {DbUser} user @param {Record<string, unknown> | null} account the account as its owner sees it
 */
export async function accountExport(db, user, account) {
  const [sessions, accumulators, actions, lastUsedAt, devices, calls] = await Promise.all([
    db.listSessions(user.id),
    db.listAccumulators(user.id),
    /** @type {Promise<AdminAction[]>} */ (db.listAdminActions(AUDIT_KEEP)),
    db.lastUsedAt(user.id),
    db.listPushDevices(user.id),
    db.getCalls(user.id),
  ])
  const head = {
    exportedAt: new Date().toISOString(),
    leftOut: LEFT_OUT,
    account: { ...account, updatedAt: user.updatedAt, lastUsedAt, twoStepSince: user.mfa?.enabledAt ?? null, termsAccepted: user.terms ?? [], break: user.excludedUntil ? { setAt: user.excludedAt ?? null, until: user.excludedUntil } : null },
    sessions: sessions.map(({ createdAt, expiresAt }) => ({ createdAt, expiresAt })),
    accumulators: accumulators.map(own),
    calls,
    noticeDevices: devices.map(({ matches, tickets, ticketsSeen, matchesSeen, follow, timeZone, createdAt, updatedAt }) => ({ matches, tickets, ticketsSeen, matchesSeen, follow, timeZone, createdAt, updatedAt })),
    // Who the administrator was is that person's data, unless it was this account.
    adminActions: actions.filter((a) => a.by === user.id || a.target === user.id)
      .map((a) => ({ ...a, by: a.by === user.id ? 'you' : 'an administrator' })),
  }
  return (async function* () {
    yield `${JSON.stringify(head).slice(0, -1)},"conversations":[`
    let first = true
    for await (const c of db.eachConversation(user.id)) {
      yield `${first ? '' : ','}${JSON.stringify(own(c))}`
      first = false
    }
    yield ']}'
  })()
}
