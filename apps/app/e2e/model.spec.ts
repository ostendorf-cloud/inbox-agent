// SPDX-License-Identifier: Elastic-2.0

import { apiOrigin, expect, signIn, test } from './fixtures.ts'

for (const [locale, disable, enable, save, probe, success, off] of [
  [
    'en-US',
    'Disable mail processing',
    'Enable mail processing',
    'Save personal model',
    'Test these settings',
    'Test passed.',
    'Mail processing is off.',
  ],
  [
    'de-DE',
    'E-Mail-Verarbeitung ausschalten',
    'E-Mail-Verarbeitung einschalten',
    'Eigenes Modell speichern',
    'Diese Einstellungen testen',
    'Test erfolgreich.',
    'Die E-Mail-Verarbeitung ist aus.',
  ],
] as const) {
  test(`model disclosure and approval in ${locale}`, async ({ page, context }) => {
    await signIn(context)
    await page.goto('/' + locale + '/settings?tab=ai')
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByText(/6000.*5000/)).toBeVisible()
    await click(disable)
    await page.getByRole('button', { name: /gpt-4.1-mini/ }).click()
    const key = page.getByLabel(/API key|API-Schlüssel/)
    await expect(key).toHaveAttribute('type', 'password')
    await key.fill('invented')
    await click(probe)
    await expect(page.getByText(success)).toBeVisible()
    await click(save)
    await expect(page.getByText(off)).toBeVisible()
    await expect(key).toHaveValue('')
    await click(enable)
    await expect(page.getByRole('button', { name: disable })).toBeVisible()
  })
}

test('personal models can be forbidden while the shared allowance is spent', async ({ page, context }) => {
  await signIn(context)
  await page.route(apiOrigin + '/v1/me/model', async (route) => {
    const response = await route.fetch()
    const state = await response.json()
    await route.fulfill({ response, json: { ...state, allowOwn: false, exhausted: true } })
  })
  await page.goto('/en-US/settings?tab=ai')
  await expect(page.getByText('The operator has disabled personal models.')).toBeVisible()
  await expect(page.getByText(/shared allowance is used up/)).toBeVisible()
  await expect(page.getByLabel('API key')).toHaveCount(0)
})

test.describe('model availability', () => {
  test.use({ allowStatuses: [503] })
  test('the AI tab announces loading and lets the person retry', async ({ page, context }) => {
    await signIn(context)
    const path = apiOrigin + '/v1/me/model'
    const { promise, resolve } = Promise.withResolvers<undefined>()
    await page.route(
      path,
      async (route) => {
        await promise
        await route.fulfill({ status: 503 })
      },
      { times: 1 },
    )
    await page.goto('/en-US/settings?tab=ai')
    try {
      await expect(page.getByRole('main').getByRole('status')).toContainText('Loading')
    } finally {
      resolve(undefined)
    }
    await page.getByRole('button', { name: 'Reload model settings' }).click()
    await expect(page.getByRole('combobox', { name: 'Protocol', exact: true })).toBeVisible()
  })
})
