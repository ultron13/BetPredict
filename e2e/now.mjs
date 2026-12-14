// The run's one "now" (see e2e/test.mjs): playwright.config.mjs sets E2E_NOW before the server
// and the workers start, so they all inherit the same instant.
export const E2E_NOW = new Date(process.env.E2E_NOW || Date.now())
