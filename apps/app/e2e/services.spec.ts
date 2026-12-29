// SPDX-License-Identifier: Elastic-2.0

import { expect, expectAccessible, expectNoSidewaysScroll, signIn, test } from './fixtures.ts'

for (const locale of ['en-US', 'de-DE']) {
  for (const width of [360, 1280]) {
    test(`service consent and scan in ${locale} at ${width}`, async ({ page, context }) => {
      const en = locale === 'en-US'
      await page.setViewportSize({ width, height: 900 })
      await signIn(context)
      let name = 'GitHub'
      let state = ''
      await page.route('**/v1/mailboxes/*/services/**', async (route) => {
        if (route.request().method() === 'PATCH') {
          name = route.request().postDataJSON().name
          return route.fulfill({ status: 204 })
        }
        await route.fulfill({
          json: {
            supported: true,
            items: [
              {
                id: 'one',
                settings: { kind: 'service', name },
                count: 5,
                senders: ['updates@example.org'],
                folder: 'Archive/' + name,
                create: true,
              },
            ],
          },
        })
      })
      await page.route('**/v1/mailboxes/*/archive-sorts**', async (route) => {
        if (route.request().method() === 'POST') {
          const url = route.request().url()
          state = url.endsWith('/confirm')
            ? 'running'
            : url.endsWith('/stop')
              ? 'stopped'
              : url.endsWith('/undo')
                ? 'undone'
                : 'preview'
          return route.fulfill({ status: 202 })
        }
        await route.fulfill({
          json: state
            ? [
                {
                  id: 'scan',
                  state,
                  total: 5,
                  moved: state === 'stopped' ? 1 : 0,
                  skipped: 0,
                  returned: state === 'undone' ? 1 : 0,
                  destinations: [{ folder: 'Archive/' + name, count: 5, create: true }],
                },
              ]
            : [],
        })
      })
      await page.goto('/' + locale + '/services')
      const main = page.getByRole('main')
      await expect(main.getByText('Archive/GitHub', { exact: true })).toBeVisible()
      await main.getByRole('button', { name: en ? 'Edit' : 'Bearbeiten', exact: true }).click()
      await main.getByRole('article').getByRole('textbox').first().fill('Updates')
      await main
        .getByRole('article')
        .getByRole('button', { name: en ? 'Save' : 'Speichern', exact: true })
        .click()
      await expect(main.getByText('Archive/Updates', { exact: true })).toBeVisible()
      await main.getByRole('checkbox').first().click()
      await main.getByRole('button', { name: en ? 'Save' : 'Speichern', exact: true }).click()
      await main.getByRole('button', { name: en ? 'Scan archive' : 'Archiv durchsuchen' }).click()
      const confirm = main.getByRole('button', {
        name: en ? 'Move these messages' : 'Diese Mails verschieben',
      })
      await expect(confirm).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await confirm.click()
      await main.getByRole('button', { name: en ? 'Stop' : 'Stoppen', exact: true }).click()
      await main.getByRole('button', { name: en ? 'Undo moves' : 'Verschieben rückgängig machen' }).click()
      await expect(main.getByText(en ? /Undo finished/ : /Zurückverschieben ist abgeschlossen/)).toBeVisible()
    })
  }
}
