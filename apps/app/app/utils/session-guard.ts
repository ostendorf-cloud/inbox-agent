// SPDX-License-Identifier: Elastic-2.0

import { matchesProviderReturnPath } from '#ui/accounts'

export function accountLanding(path: string) {
  if (matchesProviderReturnPath(path, providerReturnPath)) return 'provider'
  if (/^\/account\/(verify|delete)\/?$/.test(path)) return 'mail'
  return null
}

/** The landing page of the provider. It works with and without a session. */
export const providerReturnPath = '/account/return'

/**
 * The page after a sign-in: the one the person wanted, in the language of the sign-in page, or the
 * start. Only a path of this app counts, so a link can not send the person to another site.
 */
export function returnPath(wanted: unknown, locale: string): string {
  const start = `/${locale}`
  if (typeof wanted !== 'string' || !/^\/[a-z]{2}-[A-Z]{2}(\/[a-zA-Z0-9_-]+)*$/.test(wanted)) return start
  const path = start + wanted.slice(6)
  return path === `${start}/sign-in` ? start : path
}

/** Where a navigation goes, for a person with or without a session. Null lets it pass. */
export function guardTarget(
  path: string,
  locale: string,
  signedIn: boolean,
  wanted?: unknown,
): { path: string; query?: { return_to: string } } | null {
  const onSignIn = /^\/[^/]+\/sign-in\/?$/.test(path)
  if (signedIn) return onSignIn ? { path: returnPath(wanted, locale) } : null
  if (onSignIn) return null
  const signIn = `/${locale}/sign-in`
  const target = returnPath(path, locale)
  return target === `/${locale}` ? { path: signIn } : { path: signIn, query: { return_to: target } }
}

const returnLocaleKey = 'inbox-agent:return-locale'

/** Keeps the language of the page that sends the person to the provider, in this tab. */
export function keepReturnLocale(locale: string) {
  try {
    sessionStorage.setItem(returnLocaleKey, locale)
  } catch {
    // The browser blocks the storage. Its language decides.
  }
}

/** The language of the page that sent the person to the provider, when it is one of the app. */
export function returnLocale<Code extends string>(locales: readonly Code[]): Code | undefined {
  try {
    const kept = sessionStorage.getItem(returnLocaleKey)
    return locales.find((code) => code === kept)
  } catch {
    return undefined
  }
}
