// The daily job that deletes accounts nobody uses (iteration 138; POPIA s14: keep personal
// information no longer than needed). The owner has not chosen the period yet: while
// UNUSED_ACCOUNT_MONTHS (shared/legal.mjs) is null it deletes nobody, and only notes from when an
// account with no recorded sign-in counts. Who is never deleted: `deleteUnusedUsers` in
// scripts/lib/db.mjs. Called by the `accounts-daily` schedule through POST /api/cron/accounts,
// half an hour after the backup, so the day's backup still holds what it deletes.
import { UNUSED_ACCOUNT_MONTHS } from '../shared/legal.mjs'
import { logger } from '../shared/logger.mjs'

/**
 * @param {{ getDb: () => Promise<Pick<import('../scripts/lib/db.mjs').Db, 'deleteUnusedUsers'>>, months?: number | null,
 *   log?: import('../shared/logger.mjs').LogFn }} opts
 */
export async function runUnusedAccounts({ getDb, months = UNUSED_ACCOUNT_MONTHS, log = logger }) {
  const { deleted, ...counts } = await (await getDb()).deleteUnusedUsers({ months })
  for (const userId of deleted) log('info', 'account_deleted', { userId, reason: 'unused' })
  log('info', 'unused_accounts_checked', { months, deleted: deleted.length, ...counts })
}
