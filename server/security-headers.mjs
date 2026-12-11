// S-12: response headers beyond Helmet's defaults. Permissions-Policy turns off browser
// features BetPredict never uses, so an injected script or an embedded frame can't ask for
// them (OWASP HTTP Headers Cheat Sheet: "disable all the features that your site does not
// need"). vercel.json repeats the same value for the static pages on Vercel;
// tests/server/vercel-config.test.mjs keeps the two equal.
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'

/** Express middleware: sets the Permissions-Policy header on every response. */
export function permissionsPolicy(_req, res, next) {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY)
  next()
}
