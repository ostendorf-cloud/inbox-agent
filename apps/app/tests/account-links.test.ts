// SPDX-License-Identifier: Elastic-2.0

import { expect, test } from 'vitest'
import { accountPanelOf, movedSettings } from '../app/utils/account-links'

const move = (address: string) => {
  const url = new URL(address, 'https://app.example.com')
  return movedSettings({ path: url.pathname, query: Object.fromEntries(url.searchParams), hash: url.hash })
}

test.each([
  ['/en-US/settings#account', '/en-US/account', {}],
  ['/de-DE/settings/#appearance', '/de-DE/account', {}],
  ['/en-US/settings#export', '/en-US/account', { panel: 'export' }],
  ['/en-US/settings?tab=data', '/en-US/account', { panel: 'export' }],
  ['/en-US/settings?tab=general&from=mail#account', '/en-US/account', { from: 'mail' }],
])('%s leads to the account', (address, path, query) => {
  expect(move(address)).toEqual({ path, query })
})

test.each([
  '/en-US/settings',
  '/en-US/settings?tab=ai',
  '/en-US/settings?tab=data#time-zone',
  '/en-US/settings#model',
  '/en-US/settings#toString',
  '/en-US/rules?tab=data',
  '/en-US/settings/more?tab=data',
  '/settings?tab=data',
])('%s stays', (address) => {
  expect(move(address)).toBeNull()
})

test('a command names the panel that holds it', () => {
  expect(accountPanelOf('confirmTotp')).toBe('second-factor')
  expect(accountPanelOf('deletion')).toBe('delete')
  expect(accountPanelOf('login')).toBeUndefined()
  expect(accountPanelOf(undefined)).toBeUndefined()
})
