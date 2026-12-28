// SPDX-License-Identifier: Elastic-2.0

import { expect, signIn, test } from './fixtures.ts'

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
    await page.goto('/' + locale + '/settings')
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
