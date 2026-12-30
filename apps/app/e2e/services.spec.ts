// SPDX-License-Identifier: Elastic-2.0

import { expect, expectAccessible, expectNoSidewaysScroll, signIn, test } from './fixtures.ts'

const internalError = {
  status: 500,
  contentType: 'application/problem+json',
  json: { title: 'Internal error', status: 500, code: 'internal' },
}

for (const locale of ['en-US', 'de-DE']) {
  for (const width of [360, 1280]) {
    test(`service consent and scan in ${locale} at ${width}`, async ({ page, context, allowStatuses }) => {
      const en = locale === 'en-US'
      await page.setViewportSize({ width, height: 900 })
      await signIn(context)
      let name = 'GitHub'
      let state = ''
      let refuse = en && width === 360
      if (refuse) allowStatuses.push(500)
      await page.route('**/v1/mailboxes/*/services/**', async (route) => {
        if (route.request().method() === 'PATCH') {
          if (refuse) {
            refuse = false
            return route.fulfill(internalError)
          }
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
                  moved: 0,
                  can_undo: state === 'stopped',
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
      if (en && width === 360) {
        await expect(page.getByText('The API reports an error. Try again in a moment.')).toBeVisible()
        await expect(main.getByText('Archive/GitHub', { exact: true })).toBeVisible()
        await main.getByRole('article').getByRole('button', { name: 'Save', exact: true }).click()
      }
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

test('a new archive scan asks before replacing an available undo', async ({ page, context }) => {
  await signIn(context)
  await page.route('**/v1/mailboxes', async (route) => {
    const response = await route.fetch()
    const boxes = await response.json()
    boxes.items[0].sort_by_service = true
    await route.fulfill({ response, json: boxes })
  })
  await page.route('**/v1/mailboxes/*/services/preview', (route) =>
    route.fulfill({ json: { supported: true, items: [] } }),
  )
  let scans = 0
  await page.route('**/v1/mailboxes/*/archive-sorts', (route) => {
    if (route.request().method() === 'POST') {
      scans++
      return route.fulfill({ status: 202 })
    }
    return route.fulfill({
      json: scans
        ? [{ id: 'next', state: 'scan', total: 0, moved: 0, skipped: 0, returned: 0, destinations: [] }]
        : [
            {
              id: 'last',
              state: 'done',
              total: 9800,
              moved: 9799,
              can_undo: true,
              skipped: 1,
              returned: 0,
              destinations: [],
            },
          ],
    })
  })

  await page.goto('/en-US/services')
  const scan = page.getByRole('button', { name: 'Scan archive', exact: true })
  const undo = page.getByRole('button', { name: 'Undo moves' })
  await expect(undo).toBeVisible()
  await scan.press('Enter')
  const dialog = page.getByRole('alertdialog', { name: 'Scan the archive again?' })
  await expect(dialog).toContainText('You will lose the option to undo the previous sort.')
  expect(scans).toBe(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(scan).toBeFocused()
  await expect(undo).toBeVisible()
  expect(scans).toBe(0)
  await scan.press('Enter')
  await dialog.getByRole('button', { name: 'Scan archive' }).press('Enter')
  await expect(page.getByText('Scanning the archive.')).toBeVisible()
  await expect(undo).toBeHidden()
  expect(scans).toBe(1)
})

test('a failed service preview retries with the same search', async ({ page, context, allowStatuses }) => {
  await signIn(context)
  allowStatuses.push(500)
  let available = false
  await page.route('**/v1/mailboxes/*/services/preview', (route) => {
    if (!available) {
      return route.fulfill(internalError)
    }
    expect(route.request().postDataJSON().search).toBe('Example Research')
    return route.fulfill({
      json: {
        supported: true,
        items: [
          { id: 'one', settings: { name: 'Example Research', kind: 'service' }, count: 1, senders: [] },
        ],
      },
    })
  })
  await page.goto('/en-US/services#Example%20Research')
  const search = page.getByRole('searchbox', { name: 'Search by service or sender' })
  await expect(search).toHaveValue('Example Research')
  await expect(page.getByRole('alert')).toContainText('The preview could not load.')
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  available = true
  await retry.press('Enter')
  await expect(page.getByRole('heading', { name: 'Example Research' })).toBeVisible()
  await expect(search).toHaveValue('Example Research')
})

for (const source of ['mailboxes', 'archive-sorts'] as const) {
  test(`the Services page retries a failed ${source} request`, async ({ page, context, allowStatuses }) => {
    await signIn(context)
    allowStatuses.push(500)
    let available = false
    const mailboxFailure = source === 'mailboxes'
    await page.route('**/v1/mailboxes', async (route) => {
      if (mailboxFailure && !available) return route.fulfill(internalError)
      const response = await route.fetch()
      const boxes = await response.json()
      boxes.items[0].sort_by_service = mailboxFailure
      await route.fulfill({ response, json: boxes })
    })
    await page.route('**/v1/mailboxes/*/services/preview', (route) =>
      route.fulfill({ json: { supported: true, items: [] } }),
    )
    await page.route('**/v1/mailboxes/*/archive-sorts', (route) => {
      if (mailboxFailure) return route.fulfill({ json: [] })
      if (!available) return route.fulfill(internalError)
      return route.fulfill({
        json: [
          {
            id: 'last',
            state: 'done',
            total: 5,
            moved: 5,
            can_undo: true,
            skipped: 0,
            returned: 0,
            destinations: [],
          },
        ],
      })
    })

    await page.goto('/en-US/services')
    await expect(page.getByRole('alert')).toHaveText(
      mailboxFailure ? 'The mailboxes could not load.' : 'The archive sort status could not load.',
    )
    const scan = page.getByRole('button', { name: 'Scan archive' })
    await expect(scan).toBeHidden()
    if (!mailboxFailure) await expectAccessible(page)
    available = true
    await page.getByRole('button', { name: 'Try again' }).press('Enter')
    if (mailboxFailure) {
      await expect(scan).toBeVisible()
    } else {
      await expect(page.getByRole('button', { name: 'Undo moves' })).toBeVisible()
      await expect(scan).toBeHidden()
    }
    await expect(page.getByRole('alert')).toBeHidden()
  })
}
