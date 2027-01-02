// The strict type-check ratchet (tsconfig.strict.json, ENTERPRISE_PROGRESS.md Phase 1): files in
// it are checked with strict + noImplicitAny by `npm run typecheck`. This test keeps the list
// honest: every entry exists, none may be removed, and no strict file escapes with explicit any.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
// tsconfig allows comments; strip them before parsing.
const config = JSON.parse(readFileSync(join(ROOT, 'tsconfig.strict.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''))

/** The files an include entry names (a path, or a directory glob such as shared/ratings/*.mjs). */
const expand = (entry) => {
  if (!entry.includes('*')) return [entry]
  const dir = dirname(entry)
  return readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.mjs')).map((f) => `${dir}/${f}`)
}
const files = config.include.flatMap(expand)

// The floor: the prediction, odds, EV and money core made strict in iteration 3. Add, never remove.
const FLOOR = [
  'shared/money.mjs', 'shared/odds.mjs', 'shared/odds-format.mjs', 'shared/acca-math.mjs', 'shared/dates.mjs', 'shared/sources.mjs',
  'shared/logger.mjs', 'shared/models/dc-file.mjs', 'shared/models/evalue.mjs', 'shared/models/implied-goals.mjs',
  'shared/models/margin.mjs', 'shared/models/score-matrix.mjs', 'shared/ratings/elo.mjs', 'shared/ratings/glicko2.mjs',
  'shared/ratings/index.mjs', 'shared/ratings/pi.mjs', 'scripts/lib/feed-validation.mjs', 'scripts/lib/step-log.mjs',
  'server/idempotency.mjs', 'shared/value.mjs', 'server/bot-guard.mjs', 'server/client-errors.mjs', 'shared/self-exclusion.mjs',
  'shared/identity.mjs', 'shared/models/fduk-names.mjs', 'shared/metrics.mjs', 'shared/calibration.mjs',
  'shared/forecasts.mjs', 'shared/aggregate.mjs', 'shared/legPack.mjs', 'shared/predictions.mjs',
  'shared/coverage.mjs', 'shared/accumulators.mjs', 'shared/slip.mjs', 'shared/slip-fields.mjs', 'src/components/YourBets.jsx', 'shared/selections.mjs', 'shared/wilson.mjs', 'shared/calls.mjs', 'shared/compare.mjs',
  'shared/mixed.mjs', 'scripts/demo.mjs', 'scripts/lib/demo-data.mjs',
  'server/problem.mjs', 'server/security-headers.mjs', 'server/mfa.mjs', 'server/rate-store.mjs',
  'server/slo.mjs', 'server/metrics.mjs', 'server/conversations.mjs', 'server/calls.mjs', 'scripts/lib/account-calls.mjs',
  'scripts/lib/store.mjs', 'scripts/lib/db.mjs', 'server/auth.mjs',
  'server/accumulators.mjs', 'server/admin.mjs', 'server/slip-tools.mjs',
  'scripts/lib/openrouter.mjs', 'scripts/lib/stats.mjs', 'server/assistant.mjs',
  'server/config.mjs', 'server/backup.mjs', 'scripts/redis-dump.mjs', 'scripts/lib/breaks.mjs',
  'scripts/lib/http.mjs', 'scripts/lib/exclusions.mjs', 'scripts/lib/service-worker.mjs', 'scripts/lib/service-worker-plugin.mjs', 'src/lib/install.js', 'src/components/InstallApp.jsx', 'scripts/lib/track-record.mjs',
  'scripts/lib/odds-api.mjs', 'scripts/lib/match-stats.mjs', 'scripts/lib/openligadb.mjs',
  'scripts/lib/backtest.mjs', 'scripts/lib/models/dixon-coles.mjs', 'scripts/lib/models/dc-walkforward.mjs',
  'scripts/lib/models/dc-dynamic.mjs', 'scripts/lib/models/football-model.mjs', 'scripts/lib/models/model-monitor.mjs',
  'scripts/lib/providers.mjs', 'scripts/lib/statarea-results.mjs', 'scripts/lib/soccervital-results.mjs',
  'scripts/lib/results.mjs', 'scripts/lib/settlement.mjs', 'scripts/lib/acca-ai.mjs',
  'scripts/lib/slate.mjs', 'scripts/settle.mjs', 'scripts/fetch-predictions.mjs',
  'server/refresh.mjs', 'server/cron.mjs', 'server/push.mjs', 'server/push-notices.mjs', 'server/unused-accounts.mjs', 'server/auto-update.mjs', 'server/app.mjs', 'server/build.mjs',
  'scripts/lib/bettingexpert-tips.mjs',
  // iterations 31 and 32: the frontend helpers and the React hooks
  'src/lib/accaLegs.js', 'src/lib/accumulators.js', 'src/lib/admin.js', 'src/lib/analytics.js',
  'src/lib/api.js', 'src/lib/assistant.js', 'src/lib/assistantStatus.js', 'src/lib/assistantFocus.js', 'src/lib/auth.js', 'src/lib/clientErrors.js',
  'src/lib/catalog.js', 'src/lib/providers.js', 'src/lib/conversations.js', 'src/lib/csv.js', 'src/lib/calendar.js', 'src/lib/format.js', 'src/lib/http.js',
  'src/lib/lazyPage.js', 'src/lib/legsShown.js', 'src/lib/matches.js', 'src/lib/ticketText.js',
  'src/hooks/useAppData.js', 'src/hooks/useAssistant.js', 'src/hooks/useAuth.js',
  'src/hooks/useAutoRefresh.js', 'src/hooks/useFocusAfter.js', 'src/hooks/useFocusAnswer.js', 'src/hooks/useFocusTrap.js', 'src/hooks/usePaletteShortcut.js',
  'src/hooks/useRouter.js', 'src/hooks/useSlateToday.js', 'src/hooks/useSlip.js', 'src/lib/backup.js', 'src/lib/browserStore.js', 'src/hooks/useFollowed.js', 'src/components/follow.jsx', 'src/components/following.jsx', 'src/lib/lazyPart.jsx', 'src/hooks/useNotices.js', 'src/hooks/usePushSync.js', 'src/lib/push.js', 'src/components/PushSwitch.jsx', 'src/components/Notices.jsx', 'src/components/SyncList.jsx', 'src/components/NoticeSwitch.jsx', 'src/hooks/useOddsFormat.js', 'src/hooks/useTheme.js', 'src/hooks/useLessData.js', 'src/hooks/useMixed.js', 'src/components/PostedRecord.jsx', 'scripts/lib/posted-record.mjs',
  'src/hooks/useTrackedBets.js',
  // The shared components (iteration 37).
  'src/components/AgeGate.jsx',
  'src/components/CommandPalette.jsx', 'src/components/CompareAccumulators.jsx',
  'src/components/ErrorBoundary.jsx', 'src/components/MatchDetails.jsx', 'src/components/MatchStats.jsx', 'src/components/TipSeen.jsx', 'src/components/MissingSlate.jsx',
  'src/components/NumbersLink.jsx', 'src/components/ProviderStatus.jsx', 'src/components/HoldScreen.jsx', 'src/components/SelfExclusion.jsx', 'src/components/SettledBanner.jsx',
  'src/components/StaleSlateNotice.jsx', 'src/components/SyncNotice.jsx', 'src/components/TicketsPosted.jsx',
  'src/components/rg.jsx', 'src/components/scores.jsx', 'src/components/ui.jsx', 'src/components/value.jsx',
  // The match list (iteration 38).
  'src/components/MatchRow.jsx', 'src/components/filters.jsx', 'src/components/DaySwitch.jsx', 'src/components/AppLink.jsx', 'src/components/YourCall.jsx', 'src/components/PasteBet.jsx', 'shared/paste-bet.mjs', 'src/hooks/useCalls.js', 'src/pages/Calls.jsx', 'src/components/predictions.jsx',
  // The account and assistant components (iteration 39).
  'src/components/AccountDialogs.jsx', 'src/components/AccountMenu.jsx', 'src/components/AssistantPanel.jsx',
  'src/components/ConversationHistory.jsx',
  // Charts, the Backtest panel and the dashboard panels (iteration 40).
  'src/components/backtest.jsx', 'src/components/AccuracyBars.jsx', 'src/components/charts.jsx', 'src/components/dashboard.jsx',
  // The smaller pages (iteration 41).
  'src/pages/Analytics.jsx', 'src/pages/Health.jsx', 'src/pages/Insights.jsx', 'src/pages/Overview.jsx',
  'src/pages/Predictions.jsx', 'src/pages/Results.jsx', 'src/pages/Sources.jsx', 'src/pages/Sports.jsx',
  // The Accumulators page (iteration 42).
  'src/pages/Accumulators.jsx',
  // The Bet tracker page (iteration 43).
  'src/pages/Tracker.jsx',
  // The Accumulator builder page (iteration 44).
  'src/pages/Builder.jsx',
  // The Admin page, the Responsible gambling page, the App shell and the entry file: all of src/
  // (iteration 45).
  'src/pages/Admin.jsx', 'src/pages/HowWeGrade.jsx', 'src/pages/Numbers.jsx', 'src/components/SpendLimit.jsx', 'src/components/ShareTicket.jsx', 'src/components/CalendarButton.jsx', 'src/components/MatchCombos.jsx', 'server/share.mjs', 'src/hooks/useSpendLimit.js', 'src/pages/Legal.jsx', 'src/pages/SourceRecord.jsx', 'src/pages/ResponsibleGambling.jsx', 'src/App.jsx', 'src/main.jsx',
  // The server entry points and the slate repack script, already strict-clean (iteration 45).
  'server/index.mjs', 'server/vercel.mjs', 'api/index.mjs', 'scripts/repack-slates.mjs',
  // The football-data.co.uk loader and the history, backtest and model scripts (iteration 46).
  'scripts/lib/data/football-data-uk.mjs', 'scripts/load-history.mjs', 'scripts/backtest.mjs',
  'scripts/model-names.mjs', 'scripts/model-fit.mjs',
  // Every other command-line script (iteration 47): all of scripts/ is strict.
  'scripts/rebuild-accas.mjs', 'scripts/check-budgets.mjs', 'scripts/check-third-party.mjs', 'scripts/ci/check-review.mjs', 'scripts/ci/check-skills.mjs', 'scripts/unsettle.mjs', 'scripts/with-refresh-lock.mjs', 'scripts/lib/route-preload.mjs',
  'scripts/rollback-drill.mjs', 'scripts/loop-ship.mjs', 'scripts/create-admin.mjs', 'scripts/loop-branch.mjs',
  'scripts/migrate.mjs', 'scripts/backup-fetch.mjs', 'scripts/drop-static-data.mjs',
]

describe('tsconfig.strict.json', () => {
  it('is strict and extends the base config', () => {
    expect(config.extends).toBe('./tsconfig.json')
    expect(config.compilerOptions).toMatchObject({ strict: true, noImplicitAny: true })
  })

  it('keeps every file of the floor and names only files that exist', () => {
    expect(files).toEqual(expect.arrayContaining(FLOOR))
    for (const f of files) expect(existsSync(join(ROOT, f)), f).toBe(true)
  })

  it('covers every module in shared/ (all of it is strict since iteration 14)', () => {
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.mjs') ? [`${dir}/${e.name}`] : []))
    expect(files).toEqual(expect.arrayContaining(walk('shared')))
  })

  it('covers every component in src/components/ (all of it is strict since iteration 40)', () => {
    const components = readdirSync(join(ROOT, 'src/components')).filter((f) => f.endsWith('.jsx')).map((f) => `src/components/${f}`)
    expect(components.length).toBeGreaterThan(0)
    expect(files).toEqual(expect.arrayContaining(components))
  })

  it('covers every file in src/ (all of it is strict since iteration 45)', () => {
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(js|jsx|mjs)$/.test(e.name) ? [`${dir}/${e.name}`] : []))
    const src = walk('src')
    expect(src.length).toBeGreaterThan(0)
    expect(files).toEqual(expect.arrayContaining(src))
  })

  it('covers every module in server/, scripts/ and api/ (all of it is strict since iteration 47)', () => {
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.mjs') ? [`${dir}/${e.name}`] : []))
    const all = ['server', 'scripts', 'api'].flatMap(walk)
    expect(all.length).toBeGreaterThan(0)
    expect(files).toEqual(expect.arrayContaining(all))
  })

  it('covers every config file at the root (iteration 55)', () => {
    const configs = readdirSync(ROOT).filter((f) => /\.config\.(js|mjs)$/.test(f))
    expect(configs).toEqual(expect.arrayContaining(['vite.config.js', 'eslint.config.js', 'playwright.config.mjs']))
    expect(files).toEqual(expect.arrayContaining(configs))
  })

  it('has no explicit any in a strict file', () => {
    for (const f of files) {
      // Quoted text is left out: a label such as 'Settled (any)' is not a type.
      const src = readFileSync(join(ROOT, f), 'utf8').replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
      expect(src, f).not.toMatch(/\{\s*any\s*\}|[<(,|]\s*any\s*[>),|]|\bas any\b|:\s*any\s*[[\],;}>)|=]|\bany(?:\[\]|=)/)
    }
  })

  it('reads stored slates as the slate model, not as untyped JSON (iteration 49)', () => {
    const src = readFileSync(join(ROOT, 'scripts/lib/store.mjs'), 'utf8')
    expect(src).toMatch(/@returns \{Promise<import\('\.\/slate\.mjs'\)\.SlSlate \| null>\}\s*\*\/\s*async function readSlate/)
  })

  it('is run by npm run typecheck', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    expect(pkg.scripts.typecheck).toContain('tsc -p tsconfig.strict.json')
  })
})

describe('tsconfig.json (the base check)', () => {
  const base = JSON.parse(readFileSync(join(ROOT, 'tsconfig.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''))

  it('checks the JSX pages and components (iteration 33)', () => {
    expect(base.include).toContain('src/**/*.jsx')
    expect(base.compilerOptions.jsx).toBe('react-jsx')
  })
})

// Iterations 56-59: the tests are type-checked too (loose base settings). Every test file is
// checked; the exclusion list that let files in one at a time is gone and must stay gone.
describe('tsconfig.tests.json (the test check)', () => {
  const tests = JSON.parse(readFileSync(join(ROOT, 'tsconfig.tests.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''))

  it('extends the base config and covers the unit and e2e tests', () => {
    expect(tests.extends).toBe('./tsconfig.json')
    expect(tests.compilerOptions).toBeUndefined()
    expect(tests.include).toEqual(expect.arrayContaining(['tests/**/*.mjs', 'tests/**/*.jsx', 'e2e/**/*.mjs']))
  })

  it('excludes no test file', () => {
    expect(tests.exclude).toBeUndefined()
  })

  it('is run by npm run typecheck', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    expect(pkg.scripts.typecheck).toContain('tsc -p tsconfig.tests.json')
  })

  // Iteration 61: no test casts to any. Bad input on purpose says so with @ts-expect-error, and
  // deliberately partial data goes through partial() (tests/fixtures.mjs).
  it('has no explicit any in a test file', () => {
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(mjs|jsx|js)$/.test(e.name) ? [`${dir}/${e.name}`] : []))
    const all = ['tests', 'e2e'].flatMap(walk).filter((f) => f !== 'tests/scripts/strict-types.test.mjs') // this file names the pattern
    expect(all.length).toBeGreaterThan(200)
    for (const f of all) {
      const src = readFileSync(join(ROOT, f), 'utf8').replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
      expect(src, f).not.toMatch(/\{\s*any\s*\}|[<(,|]\s*any\s*[>),|]|\bas any\b|:\s*any\s*[[\],;}>)|=]|\bany(?:\[\]|=)/)
    }
  })
})
