// Complete values for the app's React contexts, for tests that render a component inside one.
// Each test overrides only what it is about; the rest matches the context's own default.

/**
 * @param {Partial<import('../../src/components/predictions.jsx').SlateCtx>} [over]
 * @returns {import('../../src/components/predictions.jsx').SlateCtx}
 */
export const slateCtx = (over = {}) => ({
  sources: {}, trackRecord: {}, trackRecordByMarket: {}, dependence: null, consensusModel: null, generatedAt: null, slateDate: null, ...over,
})

/**
 * A state for AuthContext. Tests give the status and user the component reads, and any account
 * call (signIn, signOut, ...) that the test exercises; the others are absent.
 * @param {{ status: string, user?: unknown, available?: boolean } & Record<string, unknown>} over
 * @returns {import('../../src/hooks/useAuth.js').AuthState}
 */
export const authState = (over) => /** @type {import('../../src/hooks/useAuth.js').AuthState} */ (/** @type {unknown} */ ({ available: true, user: null, ...over }))
