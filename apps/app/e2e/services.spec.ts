// SPDX-License-Identifier: Elastic-2.0

import type { BrowserContext, Page } from '@playwright/test'
import {
  apiOrigin,
  expect,
  expectAccessible,
  expectBusy,
  expectNoSidewaysScroll,
  hold,
  signIn,
  test,
} from './fixtures.ts'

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

for (const locale of ['en-US', 'de-DE'] as const) {
  const en = locale === 'en-US'
  const words = en
    ? { edit: 'Edit', cancel: 'Cancel', name: 'Service name', save: 'Save', saved: 'Changes saved.' }
    : {
        edit: 'Bearbeiten',
        cancel: 'Abbrechen',
        name: 'Name des Dienstes',
        save: 'Speichern',
        saved: 'Änderungen gespeichert.',
      }
  for (const way of ['mouse', 'keyboard'] as const) {
    test(`an edit of a service is abandoned by ${way} in ${locale}`, async ({ page, context, request }) => {
      await signIn(context)
      await page.goto(`/${locale}/services`)
      const entry = page.getByRole('article').filter({ hasText: 'Example Travel' })
      const edit = entry.getByRole('button', { name: words.edit })
      const name = entry.getByLabel(words.name).first()
      if (way === 'mouse') await edit.click()
      else await edit.press('Enter')
      await expect(name).toBeFocused()
      await name.fill('Something else')
      await entry.getByRole('checkbox').click()
      await entry.getByLabel(words.name).last().fill('Another service')
      if (way === 'mouse') await entry.getByRole('button', { name: words.cancel }).click()
      else await page.keyboard.press('Escape')
      await expect(name).toBeHidden()
      await expect(edit).toBeFocused()

      await edit.press('Enter')
      await expect(name).toHaveValue('Example Travel')
      await expect(entry.getByRole('checkbox')).not.toBeChecked()
      await expect(entry.getByLabel(words.name).last()).toHaveValue('')
      const sent = (await (await request.get(`${apiOrigin}/__mock/calls`)).json()) as { path: string }[]
      expect(sent.filter((call) => !call.path.endsWith('/services/preview'))).toEqual([])
    })
  }

  test(`a refused service edit keeps its input in ${locale}`, async ({ page, context, allowStatuses }) => {
    await signIn(context)
    allowStatuses.push(500)
    let refuse = true
    await page.route('**/v1/mailboxes/*/services/*', (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback()
      return refuse ? route.fulfill(internalError) : route.fulfill({ status: 204 })
    })
    await page.goto(`/${locale}/services`)
    const entry = page.getByRole('article').filter({ hasText: 'example.org' }).first()
    const edit = entry.getByRole('button', { name: words.edit })
    await edit.click()
    const name = entry.getByLabel(words.name).first()
    await name.fill('Renamed')
    await name.press('Enter')
    await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
    await expect(name).toHaveValue('Renamed')
    await expect(name).toBeFocused()
    refuse = false
    await name.press('Enter')
    await expect(page.getByText(words.saved)).toBeVisible()
    await expect(edit).toBeFocused()
  })

  test(`Services labels its search and leads to a mailbox in ${locale}`, async ({
    page,
    context,
    request,
  }) => {
    await signIn(context)
    await page.goto(`/${locale}/services`)
    const label = en ? 'Search by service or sender' : 'Nach Dienst oder Absender suchen'
    await page.getByRole('main').locator('label', { hasText: label }).click()
    await expect(page.getByRole('searchbox', { name: label })).toBeFocused()
    await expectAccessible(page)
    await request.post(`${apiOrigin}/__mock/empty`)
    await page.reload()
    await page
      .getByRole('main')
      .getByRole('link', { name: en ? 'Connect mailbox' : 'Postfach verbinden' })
      .press('Enter')
    await expect(page).toHaveURL(`/${locale}/mailboxes?connect=1`)
    await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toBeFocused()
  })
}

test('a refused regroup keeps its input', async ({ page, context, allowStatuses }) => {
  await signIn(context)
  allowStatuses.push(500)
  let refuse = true
  await page.route('**/v1/mailboxes/*/services/*/regroup', (route) =>
    refuse ? route.fulfill(internalError) : route.fulfill({ status: 204 }),
  )
  await page.goto('/en-US/services')
  const entry = page.getByRole('article').filter({ hasText: 'Example Travel' })
  await entry.getByRole('button', { name: 'Edit' }).click()
  const sender = entry.getByRole('checkbox')
  const name = entry.getByLabel('Service name').last()
  await sender.click()
  await name.fill('Another service')
  await name.press('Enter')
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
  await expect(sender).toBeChecked()
  await expect(name).toHaveValue('Another service')
  await expect(name).toBeFocused()
  refuse = false
  await name.press('Enter')
  await expect(page.getByText('Changes saved.')).toBeVisible()
  await expect(name).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Preview' })).toBeFocused()
})

test('a service that is saved leaves the edit of another one open', async ({ page, context }) => {
  await signIn(context)
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/v1/mailboxes/*/services/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    await held
    return route.fulfill({ status: 204 })
  })
  await page.goto('/en-US/services')
  const entries = page.getByRole('article')
  await entries.first().getByRole('button', { name: 'Edit' }).click()
  await entries.first().getByLabel('Service name').first().press('Enter')
  await entries.last().getByRole('button', { name: 'Edit' }).click()
  const name = entries.last().getByLabel('Service name').first()
  await name.fill('Not saved yet')
  answer()
  await expect(page.getByText('Changes saved.')).toBeVisible()
  await expect(name).toHaveValue('Not saved yet')
  await expect(name).toBeFocused()
})

test('the service preview tells loading from an empty search and keeps its place', async ({
  page,
  context,
}) => {
  await signIn(context)
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/v1/mailboxes/*/services/preview', async (route) => {
    const { search, cursor } = route.request().postDataJSON()
    if (!search && !cursor) await held
    const name = cursor ? 'Second page' : 'First page service'
    return route.fulfill({
      json: {
        supported: true,
        items: search ? [] : [{ id: name, settings: { name, kind: 'service' }, count: 1, senders: [] }],
        ...(search || cursor ? {} : { next_cursor: 'next' }),
      },
    })
  })
  await page.goto('/en-US/services')
  const main = page.getByRole('main')
  const loading = main.getByRole('status').filter({ hasText: 'Loading' })
  await expect(loading).toBeVisible()
  await expect(main.getByText('No matching services.')).toBeHidden()
  answer()
  await expect(loading).toBeHidden()
  await main.getByRole('button', { name: 'Next page' }).press('Enter')
  await expect(main.getByRole('heading', { name: 'Second page' })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Preview' })).toBeFocused()
  await main.getByRole('searchbox').fill('nothing')
  await main.getByRole('searchbox').press('Enter')
  await expect(main.getByText('No matching services.')).toBeVisible()
  await expect(loading).toBeHidden()
})

/** The sorting of the archive, one state after the other. */
async function sorting(page: Page, context: BrowserContext, first?: string) {
  await signIn(context)
  let state = first
  await page.route('**/v1/mailboxes', async (route) => {
    const response = await route.fetch()
    const boxes = await response.json()
    boxes.items[0].sort_by_service = true
    await route.fulfill({ response, json: boxes })
  })
  await page.route('**/v1/mailboxes/*/services/preview', (route) =>
    route.fulfill({ json: { supported: true, items: [] } }),
  )
  await page.route('**/v1/mailboxes/*/archive-sorts**', (route) =>
    route.fulfill({
      json: state
        ? [
            {
              id: 'sort',
              state,
              total: 5,
              moved: 2,
              can_undo: state === 'stopped',
              skipped: 0,
              returned: 0,
              destinations: [{ folder: 'Archive/GitHub', count: 5, create: true }],
            },
          ]
        : [],
    }),
  )
  await page.route('**/v1/mailboxes/*/archive-sorts{,/**}', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const action = route.request().url().split('/').pop()!
    state = { confirm: 'running', stop: 'stopped', undo: 'undone' }[action] ?? 'preview'
    return route.fulfill({ status: 202 })
  })
  await page.goto('/en-US/services')
  const button = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true })
  return {
    title: page.getByRole('heading', { level: 1, name: 'Services' }),
    scan: button('Scan archive'),
    move: button('Move these messages'),
    stop: button('Stop'),
    undo: button('Undo moves'),
  }
}

test('sorting the archive keeps the keyboard in place', async ({ page, context }) => {
  const { title, scan, move, stop, undo } = await sorting(page, context)
  for (const [button, path, next] of [
    [scan, '', move],
    [move, '/*/confirm', stop],
    [stop, '/*/stop', undo],
    [undo, '/*/undo', scan],
  ] as const) {
    await expect(button).toBeVisible()
    const action = await hold(page, 'POST', '**/v1/mailboxes/*/archive-sorts' + path)
    const refresh = await hold(page, 'GET', '**/v1/mailboxes/*/archive-sorts')
    await button.press('Enter')
    await expectBusy(page, button, action)
    action.release()
    // The button stays until the new state is read.
    await expect.poll(refresh.count).toBeGreaterThan(0)
    await expect(button).toBeFocused()
    refresh.release()
    await expect(button).toHaveCount(0)
    await expect(next).toBeVisible()
    await expect(title).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('combobox', { name: 'Mailbox' })).toBeFocused()
  }
})

for (const late of [true, false]) {
  test(`a confirmed new scan hands the keyboard to the title (late state: ${late})`, async ({
    page,
    context,
  }) => {
    const { title, scan, move } = await sorting(page, context, 'stopped')
    await scan.press('Enter')
    const dialog = page.getByRole('alertdialog', { name: 'Scan the archive again?' })
    const action = await hold(page, 'POST', '**/v1/mailboxes/*/archive-sorts')
    const refresh = await hold(page, 'GET', '**/v1/mailboxes/*/archive-sorts')
    if (!late) {
      action.release()
      refresh.release()
    }
    await dialog.getByRole('button', { name: 'Scan archive' }).press('Enter')
    // The button still takes a key while the dialog fades out.
    await page.keyboard.press('Enter')
    if (late) {
      await expect(dialog).toHaveCount(0)
      await expectBusy(page, scan, action)
      await expect(dialog).toHaveCount(0)
      action.release()
      refresh.release()
    }
    await expect(move).toBeVisible()
    await expect(scan).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
    await expect(title).toBeFocused()
    expect(action.count()).toBe(1)
  })
}

test('a late state of the sorting leaves the focus where the person went', async ({ page, context }) => {
  const { scan, move, stop } = await sorting(page, context, 'preview')
  await expect(move).toBeVisible()
  const refresh = await hold(page, 'GET', '**/v1/mailboxes/*/archive-sorts')
  await move.press('Enter')
  await expect.poll(refresh.count).toBeGreaterThan(0)
  await page.keyboard.press('Tab')
  await expect(stop).toBeFocused()
  refresh.release()
  await expect(move).toHaveCount(0)
  await expect(stop).toBeFocused()
  await expect(scan).toHaveCount(0)
})

test('a refused step of the sorting keeps the focus at its button', async ({
  page,
  context,
  allowStatuses,
}) => {
  allowStatuses.push(500)
  const { stop } = await sorting(page, context, 'running')
  await page.route('**/v1/mailboxes/*/archive-sorts/*/stop', (route) => route.fulfill(internalError))
  await stop.press('Enter')
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
  await expect(stop).toHaveAttribute('aria-disabled', 'false')
  await expect(stop).toBeFocused()
})
