// Second sign-in factor (B-31-b-1): time-based one-time codes (TOTP, RFC 6238: SHA-1, 6 digits,
// 30 s) from the `otpauth` library, and single-use recovery codes. The shared secret is stored
// encrypted with AES-256-GCM under MFA_KEY, so a copy of the database (or a backup) does not
// carry usable secrets; recovery codes are stored as SHA-256 hashes only.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import * as OTPAuth from 'otpauth'

export const ISSUER = 'BetPredict'
const PERIOD = 30
const totp = (/** @type {string} */ secret, label = '') => new OTPAuth.TOTP({ issuer: ISSUER, label, algorithm: 'SHA1', digits: 6, period: PERIOD, secret: OTPAuth.Secret.fromBase32(secret) })

/**
 * A new random secret (160 bits, base32) and the otpauth:// URI an authenticator app reads.
 * @param {string} label
 */
export function newSecret(label) {
  const secret = new OTPAuth.Secret({ size: 20 }).base32
  return { secret, uri: totp(secret, label).toString() }
}

/**
 * Checks a 6-digit code against `secret`, allowing one step of clock drift either side. A code
 * from a step at or before `lastStep` (already used) is refused, so a code works once.
 * @param {string} secret
 * @param {unknown} code
 * @param {{ now?: number, lastStep?: number }} [opts]
 * @returns {{ ok: true, step: number } | { ok: false, reason: string }}
 */
export function checkCode(secret, code, { now = Date.now(), lastStep = -1 } = {}) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return { ok: false, reason: 'malformed' }
  const delta = totp(secret).validate({ token: code, timestamp: now, window: 1 })
  if (delta === null) return { ok: false, reason: 'wrong' }
  const step = Math.floor(now / 1000 / PERIOD) + delta
  if (step <= lastStep) return { ok: false, reason: 'replayed' }
  return { ok: true, step }
}

/**
 * AES-256-GCM: "v1.<iv>.<tag>.<ciphertext>", base64url parts.
 * @param {string} secret
 * @param {import('node:crypto').CipherKey} key 32 bytes
 */
export function encryptSecret(secret, key) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(secret, 'utf8'), c.final()])
  return ['v1', iv, c.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.')
}
/**
 * @param {unknown} blob a value from encryptSecret
 * @param {import('node:crypto').CipherKey} key
 */
export function decryptSecret(blob, key) {
  const [v, iv, tag, data] = String(blob).split('.')
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('mfa: unreadable secret')
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')
}

// Recovery codes: 10 characters from an alphabet without 0/1/o/l, shown as "xxxxx-xxxxx".
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
export const RECOVERY_CODES = 8
export function newRecoveryCodes(n = RECOVERY_CODES) {
  return Array.from({ length: n }, () => {
    const s = [...randomBytes(10)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    return `${s.slice(0, 5)}-${s.slice(5)}`
  })
}
/** Typed loosely (case, spaces, dashes): hashed in one canonical form. */
export const hashRecoveryCode = (/** @type {unknown} */ code) => createHash('sha256').update(String(code).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex')
export const looksLikeRecoveryCode = (/** @type {unknown} */ code) => typeof code === 'string' && String(code).toLowerCase().replace(/[^a-z0-9]/g, '').length === 10
