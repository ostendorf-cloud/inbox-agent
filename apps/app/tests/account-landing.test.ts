// SPDX-License-Identifier: Elastic-2.0

import { expect, test, vi } from 'vitest'
import { accountLanding, keepReturnLocale, returnLocale, returnPath } from '../app/utils/session-guard'

for (const name of ['return', 'verify', 'delete']) {
  test('only the two public spellings of ' + name + ' bypass session loading', () => {
    const path = '/account/' + name
    for (const suffix of ['', '/'])
      expect(accountLanding(path + suffix)).toBe(name === 'return' ? 'provider' : 'mail')
    for (const other of [
      path + '//',
      path + '/more',
      path + 'x',
      '/en-US' + path,
      '/account//' + name,
      '/settings',
    ])
      expect(accountLanding(other)).toBeNull()
  })
}

test('return locale must still be supported and destinations stay local', () => {
  const values = new Map()
  vi.stubGlobal('sessionStorage', { getItem: values.get.bind(values), setItem: values.set.bind(values) })
  try {
    keepReturnLocale('de-DE')
    expect(returnLocale(['en-US', 'de-DE'])).toBe('de-DE')
    expect(returnLocale(['en-US'])).toBeUndefined()
    expect(returnPath('/en-US/rules', 'de-DE')).toBe('/de-DE/rules')
    expect(returnPath('//example.org', 'de-DE')).toBe('/de-DE')
  } finally {
    vi.unstubAllGlobals()
  }
})
