// SPDX-License-Identifier: Elastic-2.0

import { createApiClient } from '@inbox-agent/api-client'
import type { AccountConfig } from '#ui/accounts'
import { localeKey, storeLocale } from '#ui/locale'

// Until version 0.5 a cookie held the language. The choice moves to the storage that every app with
// the shared UI library uses.
function takeOverLocale() {
  const old = /(?:^|; )inbox-agent_locale=([\w-]+)/.exec(document.cookie)?.[1]
  if (!old) return
  try {
    if (!localStorage.getItem(localeKey)) storeLocale(old)
  } catch {
    // The browser blocks the storage. Its language decides.
  }
  document.cookie = 'inbox-agent_locale=; Max-Age=0; Path=/'
}

// Loads /config.json before the app starts and builds the API client from it.
export default defineNuxtPlugin({
  name: 'inbox-agent-settings',
  async setup(nuxtApp) {
    takeOverLocale()
    let settings: RuntimeSettings
    try {
      settings = await loadSettings(fetch, useRuntimeConfig().app.baseURL)
    } catch (error) {
      throw createError({
        fatal: true,
        statusCode: 500,
        statusMessage: 'settings',
        message: error instanceof Error ? error.message : String(error),
      })
    }
    // A session that ended while the app was open leads to the sign-in page. The first question for
    // the session is answered by the route middleware.
    const onUnauthenticated = () => {
      void nuxtApp.runWithContext(() => {
        const session = useSessionStore()
        if (!session.me) return
        void session.expire()
        const locale = nuxtApp.$i18n.locale.value
        const target = guardTarget(useRouter().currentRoute.value.path, locale, false)
        if (target) void navigateTo(target)
      })
    }
    const secure = location.protocol === 'https:' ? '__Host-' : ''
    const csrfCookie = `${secure}inbox_agent_csrf`
    const accounts: AccountConfig = {
      mount: '/auth',
      csrfCookie,
      providerReturnPath,
      // The API gives a new account the language of its first sign-in. The page that the provider
      // leads back to has no language in its address, so this tab keeps it.
      fetch: (request) => {
        const locale = nuxtApp.$i18n.locale.value
        request.headers.set('Accept-Language', locale)
        if (request.url.endsWith('/oidc/start')) keepReturnLocale(locale)
        return fetch(request)
      },
    }
    return { provide: { settings, accounts, api: createApiClient({ onUnauthenticated, csrfCookie }) } }
  },
})
