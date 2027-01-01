// SPDX-License-Identifier: Elastic-2.0

import { afterEach, expect, test, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { accountLanding, keepReturnLocale, returnLocale, returnPath } from '../app/utils/session-guard'

afterEach(() => vi.unstubAllGlobals())

async function setupGuard() {
  const load = vi.fn().mockRejectedValue(new Error('offline'))
  const setLocale = vi.fn()
  const locales = { value: [{ code: 'en-US' }, { code: 'de-DE' }] }
  vi.stubGlobal('useNuxtApp', () => ({ $api: {}, $i18n: { locales, setLocale } }))
  vi.stubGlobal('useSessionStore', () => ({ load }))
  vi.stubGlobal('navigator', { languages: ['de-DE'] })
  vi.stubGlobal('sessionStorage', { getItem: () => 'en-US' })
  vi.stubGlobal('accountLanding', accountLanding)
  vi.stubGlobal('returnLocale', returnLocale)
  vi.stubGlobal('createError', (error: unknown) => error)
  vi.stubGlobal('defineNuxtRouteMiddleware', (guard: unknown) => guard)
  const { default: guard } = await import('../app/middleware/session.global')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:path(.*)*', component: {} }],
  })
  const visit = async (path: string) => {
    const from = router.currentRoute.value
    await router.push(path)
    return guard(router.currentRoute.value, from)
  }
  return { load, setLocale, visit }
}

const protectedPaths = ['/en-US/settings', '/en-US/account', '/de-DE/account']
for (const name of ['return', 'verify', 'delete']) {
  const path = '/account/' + name
  test.each(['', '/'])('opens ' + path + '%s while the session endpoint is offline', async (suffix) => {
    const { load, setLocale, visit } = await setupGuard()
    await expect(visit(path + suffix)).resolves.toBeUndefined()
    expect(load).not.toHaveBeenCalled()
    expect(setLocale).toHaveBeenCalledExactlyOnceWith(name === 'return' ? 'en-US' : 'de-DE')
  })

  protectedPaths.push(path + '//', path + '/more', path + 'x', '/en-US' + path, '/account//' + name)
}

test.each(protectedPaths)('checks the session for %s', async (other) => {
  const { load, setLocale, visit } = await setupGuard()
  await expect(visit(other)).rejects.toMatchObject({ statusCode: 503 })
  expect(load).toHaveBeenCalledOnce()
  expect(setLocale).not.toHaveBeenCalled()
})

test('return locale must still be supported and destinations stay local', () => {
  const values = new Map()
  vi.stubGlobal('sessionStorage', { getItem: values.get.bind(values), setItem: values.set.bind(values) })
  keepReturnLocale('de-DE')
  expect(returnLocale(['en-US', 'de-DE'])).toBe('de-DE')
  expect(returnLocale(['en-US'])).toBeUndefined()
  expect(returnPath('/en-US/rules', 'de-DE')).toBe('/de-DE/rules')
  expect(returnPath('//example.org', 'de-DE')).toBe('/de-DE')
})
