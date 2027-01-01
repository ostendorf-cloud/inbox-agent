// SPDX-License-Identifier: Elastic-2.0

import { apiOrigin, expect, expectAccessible, expectNoSidewaysScroll, signIn, test } from './fixtures.ts'

for (const [locale, t] of [
  [
    'en-US',
    {
      consent: 'AI in use',
      enable: 'Enable mail processing',
      more: 'What exactly is sent?',
      connect: 'Connect a personal model',
      save: 'Save personal model',
      probe: 'Test these settings',
      check: 'Test model',
      success: 'Test passed.',
      facts: ['Model', 'Shared', 'Sent to', 'localhost', 'Location', 'Germany'],
    },
  ],
  [
    'de-DE',
    {
      consent: 'KI in Nutzung',
      enable: 'E-Mail-Verarbeitung einschalten',
      more: 'Was genau wird gesendet?',
      connect: 'Eigenes Modell verbinden',
      save: 'Eigenes Modell speichern',
      probe: 'Diese Einstellungen testen',
      check: 'Modell testen',
      success: 'Test erfolgreich.',
      facts: ['Modell', 'Shared', 'Geht an', 'localhost', 'Standort', 'Deutschland'],
    },
  ],
] as const) {
  test(`model disclosure, connection and approval in ${locale}`, async ({ page, context }) => {
    const approvals: string[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/approval')) approvals.push(r.method())
    })
    await signIn(context)
    await page.goto(`/${locale}/settings?tab=ai`)
    const main = page.getByRole('main')
    const consent = main.getByRole('switch', { name: t.consent })
    await expect(consent).toBeChecked()
    // The facts of the shared model stand once, in its tile.
    await expect(main.locator('dl').first().locator('dt, dd')).toHaveText([...t.facts])
    await expect(main.getByText('localhost')).toHaveCount(1)
    await expect(main.getByText(/6000.*5000/)).toBeHidden()
    await main.getByText(t.more).click()
    await expect(main.getByText(/6000.*5000/)).toBeVisible()
    await expectAccessible(page)
    await main.getByRole('button', { name: t.check }).click()
    await expect(main.getByText(t.success)).toBeVisible()

    await consent.click()
    await expect(consent).not.toBeChecked()
    await page.getByRole('button', { name: t.connect }).click()
    const panel = page.getByRole('dialog')
    await panel.getByRole('button', { name: /gpt-4.1-mini/ }).click()
    const key = panel.getByLabel(/API key|API-Schlüssel/)
    await expect(key).toHaveAttribute('type', 'password')
    await key.fill('invented')
    await panel.getByRole('button', { name: t.probe }).click()
    await expect(panel.getByText(t.success)).toBeVisible()
    await expectAccessible(page)
    await panel.getByRole('button', { name: t.save }).click()
    await expect(main.getByText('gpt-4.1-mini')).toBeVisible()
    // Connecting a model never starts the processing.
    await expect(consent).not.toBeChecked()
    expect(approvals).toEqual(['DELETE'])

    await consent.click()
    const question = page.getByRole('dialog')
    await expect(question).toContainText('api.openai.com')
    await expect(question).toContainText(/6000.*5000/)
    expect(approvals).toEqual(['DELETE'])
    await question.getByRole('button', { name: t.enable }).click()
    await expect(consent).toBeChecked()
    expect(approvals).toEqual(['DELETE', 'PUT'])
    await page.reload()
    await expect(consent).toBeChecked()
    await expect(main.getByText('gpt-4.1-mini')).toBeVisible()
    await page.setViewportSize({ width: 360, height: 800 })
    await expectNoSidewaysScroll(page)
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
  await expect(page.getByRole('button', { name: 'Connect a personal model' })).toHaveCount(0)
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
    await expect(page.getByRole('main').getByRole('switch')).toBeChecked()
    await expect(page.getByText('Example Provider').or(page.getByText('localhost'))).toBeVisible()
  })
})
