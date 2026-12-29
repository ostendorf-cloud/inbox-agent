// SPDX-License-Identifier: Elastic-2.0

import { preferredLocale } from '#ui/locale'

// Without a session every page goes to the sign-in page of the active locale. When the API cannot
// be reached, a retry view replaces the page.
export default defineNuxtRouteMiddleware(async (to) => {
  const nuxtApp = useNuxtApp()
  // The settings failed to load. The error page of the app is already showing.
  if (!nuxtApp.$api) return
  const locales = nuxtApp.$i18n.locales.value.map((item) => item.code)
  if (to.path === '/') {
    const locale = preferredLocale(locales, 'en-US')
    return navigateTo({ path: `/${locale}`, query: to.query, hash: to.hash }, { replace: true })
  }
  if (['/account/delete', '/account/verify'].includes(to.path)) {
    await nuxtApp.$i18n.setLocale(preferredLocale(locales, 'en-US'))
    return
  }
  if (to.path === providerReturnPath) {
    // This page has no language in its path.
    await nuxtApp.$i18n.setLocale(returnLocale(locales) ?? preferredLocale(locales, 'en-US'))
    return
  }
  const session = useSessionStore()
  let signedIn: boolean
  try {
    signedIn = (await session.load()) !== null
  } catch {
    throw createError({ fatal: true, statusCode: 503, statusMessage: 'unreachable' })
  }
  const locale = locales.find((code) => to.path.split('/')[1] === code) ?? 'en-US'
  const target = guardTarget(to.path, locale, signedIn, to.query.return_to)
  if (target) return navigateTo(target)
})
