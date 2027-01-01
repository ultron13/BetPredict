// The facts and the gaps behind the privacy, terms, cookies and PAIA manual pages (iterations 134, 137;
// GO_LIVE_COMPLIANCE, "Can be built in code now" 1 to 3). The pages (src/pages/Legal.jsx) are
// drafts: only administrators see them until `LEGAL_PUBLISHED` (shared/pages.mjs) is true.
//
// What the code stores is stated here once; tests/scripts/legal.test.mjs fails when a browser key,
// a cookie or a kind of stored record appears that is not listed. What only the owner or their
// lawyer can say is in DETAILS, empty until they give it: never fill one in by guessing.

/** The date of the current text, shown on every page. Change it with the text. */
export const LEGAL_UPDATED = '2026-12-27'

/**
 * After how many whole months (12 or more) an account nobody uses is deleted; null until the owner
 * chooses. The daily job (server/unused-accounts.mjs) and the pages both read it, so the pages
 * cannot promise a period the job does not keep. Setting it starts the deleting.
 */
export const UNUSED_ACCOUNT_MONTHS = /** @type {number | null} */ (null)
/** That period in words, after "You delete your account; ". @param {number | null} months */
export const unusedAccountsText = (months) => (months === null ? null
  : `or nobody has used it for ${months} months. Accounts of administrators, accounts on a break and accounts we have blocked stay`)

/**
 * What the owner and their lawyer must supply. `value` null shows a marked gap on the page and
 * keeps the pages from being published.
 * @typedef {{ ask: string, who: 'owner' | 'lawyer', value: string | null }} Detail
 * @typedef {'operator' | 'address' | 'email' | 'officer' | 'countries' | 'logRetention' | 'unusedAccounts' | 'aiTerms'
 *   | 'phone' | 'postal' | 'guideLanguages' | 'ownRecords' | 'basis' | 'transfer' | 'liability' | 'law' | 'otherLaws' | 'approval'} DetailId
 */
/** @type {Record<DetailId, Detail>} */
export const DETAILS = {
  operator: { who: 'owner', ask: 'the registered name of the person or company that runs BetPredict', value: null },
  address: { who: 'owner', ask: 'its physical address', value: null },
  email: { who: 'owner', ask: 'an email address for questions and privacy requests', value: null },
  officer: { who: 'owner', ask: 'the information officer registered with the Information Regulator, and any deputy', value: null },
  countries: { who: 'owner', ask: 'the countries BetPredict is offered in', value: null },
  logRetention: { who: 'owner', ask: 'how long server logs are kept', value: null },
  unusedAccounts: { who: 'owner', ask: 'when an account nobody uses is deleted', value: unusedAccountsText(UNUSED_ACCOUNT_MONTHS) },
  aiTerms: { who: 'owner', ask: 'what OpenRouter and the companies behind its models may keep or reuse', value: null },
  phone: { who: 'owner', ask: 'a phone number for requests for records', value: null },
  postal: { who: 'owner', ask: 'its postal address', value: null },
  guideLanguages: { who: 'owner', ask: 'the two official languages in which you keep a paper copy of the Regulator\'s guide', value: null },
  ownRecords: { who: 'owner', ask: 'the records the business itself keeps, such as registration, accounts, tax, contracts and staff', value: null },
  basis: { who: 'lawyer', ask: 'the legal ground for each use of personal information', value: null },
  transfer: { who: 'lawyer', ask: 'the legal ground for keeping information in the United States and France', value: null },
  liability: { who: 'lawyer', ask: 'the limits of our responsibility to you, as the law allows', value: null },
  law: { who: 'lawyer', ask: 'which country\'s law applies and where disputes are settled', value: null },
  otherLaws: { who: 'lawyer', ask: 'the records we must make available under other laws, and which laws', value: null },
  approval: { who: 'lawyer', ask: 'the lawyer who approved these pages, and the date', value: null },
}

/** The details still missing. @param {Record<string, Detail>} [details] */
export const missingDetails = (details = DETAILS) => Object.entries(details).filter(([, d]) => !d.value?.trim()).map(([id, d]) => ({ id, ...d }))

/**
 * Everything the site keeps in a visitor's browser. `name` ends in `*` where the account's id, or the site's version, follows.
 * @type {Array<{ name: string, kind: 'cookie' | 'storage', when: string, why: string, until: string }>}
 */
export const BROWSER_ITEMS = [
  { name: 'bp_session', kind: 'cookie', when: 'You sign in', why: 'Keeps you signed in', until: '30 days, or when you sign out' },
  { name: 'bp_break', kind: 'cookie', when: 'You start a break from BetPredict', why: 'Keeps your break in force in this browser, also when you are signed out', until: 'The break ends, at most a year' },
  { name: 'bp.age18', kind: 'storage', when: 'You confirm you are 18 or older', why: 'Remembers that, and when, so we do not ask on every visit', until: 'You clear it' },
  { name: 'betpredict.theme', kind: 'storage', when: 'You choose a theme', why: 'Remembers the light or dark theme', until: 'You clear it' },
  { name: 'betpredict.data', kind: 'storage', when: 'You choose how much data to use', why: 'Remembers your choice', until: 'You clear it' },
  { name: 'betpredict.odds', kind: 'storage', when: 'You choose an odds format', why: 'Remembers your choice', until: 'You clear it' },
  { name: 'betpredict.teams', kind: 'storage', when: 'You follow a team or a competition', why: 'Remembers the teams and competitions you follow. They stay in this browser, unless you ask for notices about them on this device when the site is closed', until: 'You clear it' },
  { name: 'betpredict.calls', kind: 'storage', when: 'You give your own chances for a match', why: 'Keeps the calls you make while signed out, and how they turned out. They are sent to us only if you move them to your account', until: 'You delete or move them, or clear it' },
  { name: 'betpredict.notices', kind: 'storage', when: 'You turn a notice on or off', why: 'Remembers which notices you asked for, which you have seen, and which account gets them on this device', until: 'You clear it' },
  { name: 'betpredict.limit', kind: 'storage', when: 'You set a monthly limit in the bet tracker while signed out', why: 'Remembers your limit and when you last looked at it', until: 'You remove the limit, or clear it' },
  { name: 'betpredict.break', kind: 'storage', when: 'You start a break from BetPredict', why: 'Keeps your break in force when there is no connection', until: 'Your next visit after the break ends' },
  { name: 'bp-matches', kind: 'storage', when: 'You open the site', why: 'Holds the last matches you loaded, to show without a connection', until: 'You start a break, or clear it' },
  { name: 'bp-files-*', kind: 'storage', when: 'You open the site', why: 'Holds the site\'s own files, so it opens without a connection', until: 'The site is updated, or you clear it' },
  { name: 'betpredict.slip.v1', kind: 'storage', when: 'You open the site', why: 'Holds the accumulator you are building', until: 'You clear it' },
  { name: 'betpredict.saved.v1', kind: 'storage', when: 'You open the site', why: 'Holds the accumulators you save while signed out', until: 'You clear it' },
  { name: 'betpredict.away', kind: 'storage', when: 'You save an accumulator while your account cannot be reached', why: 'Lets us offer it to your account afterwards', until: 'You answer that offer, or clear it' },
  { name: 'betpredict.seen.v1', kind: 'storage', when: 'One of your bets is settled', why: 'Avoids showing the same result notice twice', until: 'You clear it' },
  { name: 'betpredict.conversation.*', kind: 'storage', when: 'You use the assistant while signed in', why: 'Reopens your conversation after a reload', until: 'You start a new conversation or clear it' },
  { name: 'betpredict.imported.*', kind: 'storage', when: 'You answer the offer to copy this browser\'s accumulators to your account', why: 'Avoids asking again', until: 'You clear it' },
]

/**
 * What the server keeps about a person. `keys` are the key families in docs/DATABASE.md's registry.
 * @type {Array<{ what: string, why: string, until: string, detail?: DetailId, keys: string[] }>}
 */
export const SERVER_RECORDS = [
  { what: 'Your account: email address, a scrambled (hashed) form of your password that we cannot read, when it was created, last changed and last signed in to, which versions of the terms you accepted and when, the monthly limit you set for yourself if you do, and your two-step sign-in key if you turn that on', why: 'To let you sign in, keep others out, know what you agreed to and find accounts nobody uses', until: 'You delete your account', detail: 'unusedAccounts', keys: ['user:', 'user:email:', 'users:index', 'users:lastused', 'mfa:used:'] },
  { what: 'Your sign-ins: when each one began and when it ends', why: 'To keep you signed in, and to sign you out everywhere when your password changes', until: '30 days, or when you sign out', keys: ['session:'] },
  { what: 'Accumulators you save while signed in: selections, stakes, cash-outs and the changes you made', why: 'To show your bets, their results and your profit or loss', until: 'You delete them or your account', keys: ['acca:'] },
  { what: 'Your own calls while signed in: the match, the chances you gave it and when, and how it ended. The newest 500', why: 'To show how close they were, on any device', until: 'You delete them or your account', keys: ['calls:'] },
  { what: 'Your conversations with the assistant while signed in, up to the last 100 messages of each', why: 'To let you open them again', until: 'You delete them or your account', keys: ['conv:'] },
  { what: 'If you ask for notices on a device when the site is closed: the address your browser gives us to reach it, which notices you want, the teams and competitions you follow if they are about those, the device\'s time zone, and which notices were sent or you closed', why: 'To send the notices you asked for, and each only once', until: 'You turn them off, your sign-in on that device ends or you delete your account. The marks of what was sent: two days', keys: ['push:device:', 'push:index', 'push:sent:'] },
  { what: 'A break you take: when it started and when it ends. If you delete your account or change its email address during it, a one-way code made from the address you left', why: 'To keep your break in force, and to stop a new account with that address from ending it', until: 'The break ends', keys: ['exclusion:email:'] },
  { what: 'Counters of recent requests and wrong sign-in codes, by internet (IP) address or account', why: 'To stop password guessing and overload', until: 'At most an hour', keys: ['rl:'] },
  { what: 'The answer to a request that saves something, under a one-way code', why: 'So that a repeated click does not save it twice', until: '24 hours', keys: ['idem:'] },
  { what: 'What an administrator changed on an account, by account number', why: 'To be able to check administrators', until: 'The newest 1,000 changes are kept', keys: ['admin_audit:'] },
  { what: 'Server logs: the page or address asked for, the account number if you are signed in, your IP address when a sign-in fails, and error reports from your browser', why: 'To find faults and attacks', until: '', detail: 'logRetention', keys: [] },
  { what: 'Daily backups of everything above except the logs', why: 'To recover from a failure', until: 'About 30 days. What you delete stays in older backups until they are replaced', keys: [] },
]

/** Key families of the registry that hold nothing about a visitor. */
export const NOT_PERSONAL_KEYS = ['posted:log', 'posted:index', 'posted:file:', 'push:keys', 'schema:version', 'settings', 'job:', 'jobs:index', 'jobs:failures', 'jobs:lastok:', 'usage:tools:calls', 'usage:tools:errors', 'cache:', 'slate:', 'slate:index', 'slate:rev', 'summary:', 'archive:ledger:', 'archive:ledger:dates', 'lock:']

/** Companies that receive personal information in running BetPredict. */
export const RECIPIENTS = [
  { who: 'Vercel', what: 'Runs the website, so every request and the server logs pass through it. Also holds the backups', where: 'United States; backups in France' },
  { who: 'Redis', what: 'Runs the database: everything kept on the server except logs and backups', where: 'United States' },
  { who: 'The company behind your browser or phone, such as Google, Apple, Mozilla or Microsoft', what: 'Only if you ask for notices on a device when the site is closed: it delivers them. They are encrypted, so it cannot read them, but it knows that BetPredict sent one and when', where: 'United States or elsewhere' },
  { who: 'OpenRouter, and the company behind the AI model it uses', what: 'Only when you use the assistant: your question, the conversation so far, the accumulator you are building and any saved ones you ask about. Not your email address or account number, unless you type them', where: 'United States or elsewhere' },
]
