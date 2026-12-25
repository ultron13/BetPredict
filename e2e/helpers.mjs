// Shared steps for the end-to-end specs.
import { LEGAL_PUBLISHED } from '../shared/pages.mjs'
import { expect } from '@playwright/test'

/** Answer the 18+ gate in advance (every spec but the first-visit one). */
export async function adult(page) {
  await page.addInitScript(() => { try { window.localStorage.setItem('bp.age18', new Date().toISOString()) } catch { /* ignore */ } })
}

/** A unique throwaway account for this run. */
export const newAccount = () => ({ email: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@e2e.test`, password: 'e2e-user-password' })

export async function openSignIn(page) {
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  return page.getByRole('dialog', { name: /Sign in|Create an account/ })
}

export async function signIn(page, { email, password }) {
  const dlg = await openSignIn(page)
  await dlg.getByLabel('Email').fill(email)
  await dlg.getByLabel('Password').fill(password)
  await dlg.getByRole('button', { name: 'Sign in', exact: true }).first().click()
  await expect(page.getByRole('button', { name: `Account: ${email}` })).toBeVisible()
}

export async function register(page, { email, password }) {
  const dlg = await openSignIn(page)
  await dlg.getByRole('button', { name: 'Create an account' }).click()
  await dlg.getByLabel('Email').fill(email)
  await dlg.getByLabel('Password').fill(password)
  // There once the legal pages are published (iteration 136).
  if (LEGAL_PUBLISHED) await dlg.getByRole('checkbox', { name: 'I accept the terms of use.' }).check()
  await dlg.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('button', { name: `Account: ${email}` })).toBeVisible()
}

export async function signOut(page, email) {
  await page.getByRole('button', { name: `Account: ${email}` }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible()
}

/** Add a prediction to the slip from the builder's picker. */
export async function pick(page, home, away, market, selection) {
  await page.getByRole('button', { name: new RegExp(`^Add ${home} v ${away}:\\s+${market}\\s+${selection}`) }).click()
}
