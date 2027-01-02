// SPDX-License-Identifier: Elastic-2.0

import type { APIRequestContext, Page } from '@playwright/test'
import { htmlSubject, htmlSummary, longList, shortList, summaryNotFailed, today } from './data.ts'
import {
  apiOrigin,
  enlargeText,
  expect,
  expectAccessible,
  expectBusy,
  expectNoSidewaysScroll,
  hold,
  signIn,
  test,
} from './fixtures.ts'

test.beforeEach(async ({ context }) => {
  await signIn(context)
})

async function calls(request: APIRequestContext) {
  const response = await request.get(`${apiOrigin}/__mock/calls`)
  return (await response.json()) as {
    path: string
    body: { ids?: string[]; message_ids?: string[]; done?: unknown }
  }[]
}

const group = (page: Page, name: string | RegExp) => page.getByRole('region', { name })

// The button that opens a list, not the one that archives it. No pattern is built from a list name:
// CodeQL reads it as a host whose dots match any character.
const listButton = (within: ReturnType<typeof group>, list: string) =>
  within.locator('button[aria-expanded]').filter({ hasText: list })

test('the start opens today with the groups in their order', async ({ page }) => {
  await page.goto('/en-US')
  await expect(page).toHaveURL(new RegExp(`/en-US/days/${today()}$`))
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    /^Needs you\s*2$/,
    /^Good to know\s*4$/,
    /^Newsletters and advertising\s*130$/,
    /^Automatic messages\s*234$/,
    /^Not summarized\s*1$/,
  ])
  await expect(page.getByText('Summaries come from a model and can be wrong.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Day before' })).toBeVisible()
  await expect(
    page.getByRole('contentinfo').or(page.getByRole('navigation', { name: 'Legal' })),
  ).toBeVisible()
  const unread = page
    .locator('li')
    .filter({ has: page.getByText('Unread', { exact: true }) })
    .last()
  await expect(unread.getByRole('heading', { level: 3 })).toHaveCSS('font-weight', '600')
  await expect(unread.getByText('Unread', { exact: true })).toBeVisible()
  const info = group(page, /^Good to know/)
  await expect(info).toContainText('This mail server cannot move mail.')
  await expect(info).toContainText('(done)')
  await expect(info).toContainText('(no longer applies)')
  await expect(info).toContainText('(confirmed, not done yet)')
  await expectAccessible(page)
})

test('the browser follows system changes and the saved color mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/en-US/account')
  const color = page.locator('meta[name="theme-color"]')
  await expect(color).toHaveAttribute('content', '#a8b6fb')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(color).toHaveAttribute('content', '#444cb2')
  const dark = page.getByRole('main').getByRole('button', { name: 'Dark' })
  await dark.click()
  await expect(color).toHaveAttribute('content', '#a8b6fb')
  await page.reload()
  await expect(dark).toHaveAttribute('data-state', 'on')
  await expect(color).toHaveAttribute('content', '#a8b6fb')
})

test('HTML in a subject and in a summary appears as text, and addresses are no links', async ({ page }) => {
  await page.goto('/en-US')
  const needsYou = group(page, /^Needs you/)
  await expect(needsYou.getByRole('link', { name: htmlSubject })).toBeVisible()
  // The model never proposes anything for this group, and it offers no "Confirm all" for a rule.
  await expect(needsYou.getByRole('button', { name: /^Confirm all/ })).toHaveCount(0)
  await expect(needsYou.getByText(htmlSummary)).toBeVisible()
  await expect(needsYou.locator('img, b')).toHaveCount(0)
  await expect(needsYou.locator('a[href*="evil"], a[href^="mailto:"]')).toHaveCount(0)

  await needsYou.getByRole('link', { name: htmlSubject }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(htmlSubject)
  await page.getByRole('button', { name: 'Show mail' }).click()
  await expect(page.getByRole('main')).toContainText('<script>alert(1)</script>')
  await expect(page.getByRole('main').locator('a[href*="evil"]')).toHaveCount(0)
  await expect(page.getByText('The mail is longer.')).toBeVisible()
  await expectAccessible(page)
})

test('a proposal is confirmed and another one dismissed', async ({ page, request }) => {
  await page.goto('/en-US')
  await page.getByRole('button', { name: 'Confirm the proposal for Invoice 42' }).click()
  const needsYou = group(page, /^Needs you/)
  await expect(needsYou).toContainText('Move to Invoices (confirmed, not done yet)')
  await page.getByRole('button', { name: `Dismiss the proposal for ${htmlSubject}` }).click()
  await expect(needsYou).toContainText('Archive (dismissed)')
  expect((await calls(request)).map((call) => call.path)).toEqual([
    '/v1/actions/confirm',
    '/v1/actions/dismiss',
  ])
})

test('confirming a group walks every page and sends batches of 100', async ({ page, request }) => {
  await page.goto('/en-US')
  const news = group(page, /^Newsletters/)
  await expect(news.getByRole('listitem')).toHaveCount(50)
  await news.getByRole('button', { name: 'Load more' }).click()
  await expect(news.getByRole('listitem')).toHaveCount(100)

  await news.getByRole('button', { name: 'Confirm all' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Confirm 130 proposals?' })
  await expect(dialog).toContainText('65 messages move to the archive folder.')
  await expect(dialog).toContainText('65 messages are marked as read in your mailbox.')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Confirm proposals' }).click()
  await expect(page.getByText('130 actions confirmed.')).toBeVisible()
  const sent = await calls(request)
  expect(sent.map((call) => call.body.ids?.length)).toEqual([100, 30])
})

test('a mailing list is collapsed, loads on request and is archived as a whole', async ({
  page,
  request,
}) => {
  const asked: string[] = []
  page.on('request', (sent) => asked.push(sent.url()))
  await page.goto('/en-US')
  const automatic = group(page, /^Automatic messages/)
  await expect(automatic.getByText('Backup finished')).toBeVisible()
  const list = listButton(automatic, longList)
  await expect(list).toContainText('230 messages, 230 unread')
  await expect(list).toHaveAttribute('aria-expanded', 'false')
  expect(asked.filter((url) => url.includes('list_id'))).toEqual([])

  await list.click()
  await expect(automatic.getByRole('link', { name: 'Run 1 failed' })).toBeVisible()
  await expect(automatic.getByRole('list', { name: longList }).getByRole('listitem')).toHaveCount(50)
  await expect(page).toHaveURL((url) => url.searchParams.get('list') === longList)
  await page.reload()
  await expect(automatic.getByRole('list', { name: longList })).toBeVisible()

  await automatic.getByRole('button', { name: `Archive all ${longList}` }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Archive 230 messages?' })
  await expect(dialog).toContainText('230 messages move to the archive folder.')
  await dialog.getByRole('button', { name: 'Archive messages' }).click()
  await expect(page.getByText('230 actions confirmed.')).toBeVisible()

  await automatic.getByRole('button', { name: `Mark all as read ${shortList}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Mark as read' }).click()
  await expect(page.getByText('3 actions confirmed.')).toBeVisible()
  const sent = await calls(request)
  expect(sent.map((call) => call.body.message_ids?.length)).toEqual([100, 100, 30, 3])
})

test('a new message arrives through the event stream', async ({ page, request }) => {
  await page.goto('/en-US')
  await expect(group(page, /^Needs you/).getByRole('listitem')).toHaveCount(2)
  await request.post(`${apiOrigin}/__mock/arrive`)
  await expect(page.getByRole('link', { name: 'Just arrived' })).toBeVisible()
})

test.describe('a mail that is gone', () => {
  test.use({ allowStatuses: [401, 409] })

  test('the message page offers own actions, and a gone mail is explained', async ({ page, request }) => {
    await page.goto('/en-US')
    await page.getByRole('link', { name: 'Invoice 42' }).click()
    await page.getByRole('combobox', { name: 'Folder' }).selectOption('Travel')
    await expectAccessible(page)
    await page.getByRole('button', { name: 'Move message' }).click()
    await expect(page.getByRole('main')).toContainText('Move to Travel (confirmed, not done yet)')
    expect((await calls(request))[0]!.body).toEqual({ kind: 'move', target_folder: 'Travel' })
    await page.getByRole('link', { name: 'Back to the day' }).click()

    await page.getByRole('link', { name: 'Your parcel arrived' }).click()
    await page.getByRole('button', { name: 'Show mail' }).click()
    await expect(page.getByRole('alert')).toContainText('This mail is no longer in the inbox.')
  })
})

test('without moving, a message can only be marked as read', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/no-move`)
  await page.goto('/en-US')
  await page.getByRole('link', { name: 'Invoice 42' }).click()
  await expect(page.getByRole('button', { name: 'Mark as read' })).toBeVisible()
  await expect(page.getByText('This mail server cannot move mail')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Archive message' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Move message' })).toHaveCount(0)
})

test('a day without mail says so and links back to the next one', async ({ page }) => {
  await page.goto('/en-US/days/2020-03-01')
  await expect(page.getByText('No mail on this day')).toBeVisible()
  await page.getByRole('link', { name: 'Day after' }).click()
  await expect(page).toHaveURL(/\/days\/2020-03-02$/)
})

test.describe('failures', () => {
  test.use({ allowStatuses: [401, 500] })

  test('a page that does not load keeps the messages and can be asked again', async ({ page }) => {
    await page.goto('/en-US')
    const news = group(page, /^Newsletters/)
    await expect(news.getByRole('listitem')).toHaveCount(50)
    await page.route(`${apiOrigin}/v1/messages?*`, (route) =>
      route.fulfill({
        status: 500,
        headers: {
          'Access-Control-Allow-Origin': process.env.E2E_APP_ORIGIN!,
          'Access-Control-Allow-Credentials': 'true',
        },
        json: { title: 'Failed', status: 500, code: 'internal' },
      }),
    )
    await news.getByRole('button', { name: 'Load more' }).click()
    await expect(news.getByRole('alert')).toContainText('The API reports an error.')
    await expect(news.getByRole('listitem')).toHaveCount(50)
    await page.unroute(`${apiOrigin}/v1/messages?*`)
    await news.getByRole('button', { name: 'Load more' }).click()
    await expect(news.getByRole('listitem')).toHaveCount(100)
    await expect(news.getByRole('alert')).toHaveCount(0)
  })

  test('a day that does not load offers a retry', async ({ page }) => {
    await page.route(`${apiOrigin}/v1/days/*`, (route) =>
      route.fulfill({
        status: 500,
        headers: {
          'Access-Control-Allow-Origin': process.env.E2E_APP_ORIGIN!,
          'Access-Control-Allow-Credentials': 'true',
        },
        json: { title: 'Failed', status: 500, code: 'internal' },
      }),
    )
    await page.goto('/en-US')
    await expect(page.getByRole('alert')).toContainText('The API reports an error.')
    await page.unroute(`${apiOrigin}/v1/days/*`)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
  })
})

test.describe('at 360 px, in German and English', () => {
  test.use({ viewport: { width: 360, height: 740 } })

  for (const [locale, needsYou, mailboxes, zone, consent] of [
    ['de-DE', /^Braucht dich/, 'Postfächer', 'Zeitzone', 'KI in Nutzung'],
    ['en-US', /^Needs you/, 'Mailboxes', 'Time zone', 'AI in use'],
  ] as const) {
    test(`the day, a message, the mailboxes and the settings fit in ${locale}`, async ({ page }) => {
      test.slow(true, 'Each of the four pages runs axe in both light and dark mode.')
      await page.goto(`/${locale}`)
      await expect(group(page, needsYou)).toBeVisible()
      await listButton(group(page, /^(Automatische Nachrichten|Automatic messages)/), longList).click()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await page.getByRole('link', { name: 'Invoice 42' }).click()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice 42')
      await expect(page.getByRole('combobox')).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await page.goto(`/${locale}/mailboxes`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(mailboxes)
      await expect(page.getByRole('heading', { level: 2, name: 'Private' })).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      for (const tab of ['mail', 'ai']) {
        await page.goto(`/${locale}/settings?tab=${tab}`)
        await expect(
          page.getByRole('main').getByRole(tab === 'ai' ? 'switch' : 'combobox', {
            name: tab === 'ai' ? consent : zone,
          }),
        ).toBeVisible()
        await expectNoSidewaysScroll(page)
        await expectAccessible(page)
      }
    })
  }
})

for (const [locale, label, pending] of [
  ['en-US', 'Try summarizing again', 'The summary is not ready yet.'],
  ['de-DE', 'Erneut zusammenfassen', 'Die Zusammenfassung ist noch nicht fertig.'],
] as const) {
  test(`retry a summary in ${locale}`, async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto(`/${locale}/days/${today()}`)
    await page.getByRole('link', { name: 'Hard to read' }).click()
    const retry = page.getByRole('button', { name: label })
    await expect(retry).toBeVisible()
    await expectNoSidewaysScroll(page)
    await expectAccessible(page)
    const release = Promise.withResolvers<undefined>()
    await page.route('**/retry-summary', async (route) => {
      await release.promise
      await route.continue()
    })
    const refreshing = Promise.withResolvers<undefined>()
    const refreshed = Promise.withResolvers<undefined>()
    await page.route('**/v1/messages/*', async (route) => {
      refreshing.resolve(undefined)
      await refreshed.promise
      await route.continue()
    })
    await retry.press('Enter')
    await expect(retry).toBeDisabled()
    release.resolve(undefined)
    await refreshing.promise
    await expect(retry).toBeDisabled()
    await retry.press('Enter')
    refreshed.resolve(undefined)
    await expect(page.getByText(pending)).toBeVisible()
    await expect(retry).toHaveCount(0)
    expect((await calls(request)).filter((call) => call.path.endsWith('/retry-summary'))).toHaveLength(1)
    await request.post(`${apiOrigin}/__mock/summary-failed`)
    await retry.click()
    await expect(page.getByText(pending)).toBeVisible()
    await request.post(`${apiOrigin}/__mock/summary-ready`)
    await expect(page.getByText('Confirm your workshop seat.')).toBeVisible()
    await expect(retry).toHaveCount(0)
    await page.goBack()
    await expect(page.getByText('Confirm your workshop seat.')).toBeVisible()
  })
}

test('a failed summary without a model has no retry button', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/no-model`)
  await page.goto('/en-US')
  await page.getByRole('link', { name: 'Hard to read' }).click()
  await expect(page.getByText('The model could not summarize this message.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try summarizing again' })).toHaveCount(0)
})

test.describe('a refused summary request', () => {
  test.use({ allowStatuses: [401, 409] })

  test('shows the reason and releases the button', async ({ page }) => {
    await page.goto('/de-DE')
    await page.getByRole('link', { name: 'Hard to read' }).click()
    await page.route('**/retry-summary', (route) =>
      route.fulfill({
        status: 409,
        headers: {
          'Access-Control-Allow-Origin': process.env.E2E_APP_ORIGIN!,
          'Access-Control-Allow-Credentials': 'true',
        },
        contentType: 'application/problem+json',
        json: summaryNotFailed,
      }),
    )
    const button = page.getByRole('button', { name: 'Erneut zusammenfassen' })
    await button.click()
    await expect(
      page.getByText('Du kannst die Zusammenfassung nur erneut anfordern, wenn sie fehlgeschlagen ist.'),
    ).toBeVisible()
    await expect(button).toBeEnabled()
  })
})

test('Done uses the focused row and Undo survives a reload', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await page.goto('/en-US')
  const invoice = page.getByRole('link', { name: 'Invoice 42' })
  await expect(page.getByText(/No reply detected/)).toBeVisible()
  await invoice.press('d')
  await expect(invoice).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Undo for Invoice 42' }).click()
  await expect(invoice).toBeVisible()
  await page.getByRole('checkbox', { name: 'Select Invoice 42' }).click()
  await group(page, /^Needs you/)
    .getByRole('checkbox')
    .last()
    .click()
  await expect(page.getByText('Invoices (1)', { exact: true })).toBeVisible()
  await expect(page.getByText('Archive (1)', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done (2)', exact: true }).click()
  await expect(invoice).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo all', exact: true }).click()
  await expect(invoice).toBeVisible()
})

test('Done keeps a refused message selected and refreshes its destination', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await page.goto('/en-US')
  const invoice = page.getByRole('checkbox', { name: 'Select Invoice 42' })
  await invoice.click()
  await group(page, /^Needs you/)
    .getByRole('checkbox')
    .last()
    .click()
  await request.post(apiOrigin + '/__mock/change-folder')
  await page.getByRole('button', { name: 'Done (2)', exact: true }).click()
  await expect(page.getByText('Travel (1)', { exact: true })).toBeVisible()
  await expect(page.getByText(/Invoice 42 · The destination changed/)).toBeVisible()
  await expect(invoice).toBeChecked()
  await page.getByRole('button', { name: 'Done (1)', exact: true }).click()
  await expect(invoice).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Done', exact: true })).toBeVisible()
})

test('Done in German on a phone and the read setting', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/de-DE/settings?tab=mail')
  const toggle = page.getByRole('switch', { name: 'Beim Erledigen als gelesen markieren' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.reload()
  await expect(toggle).not.toBeChecked()
  await page.goto('/de-DE')
  const invoice = page.getByRole('link', { name: 'Invoice 42' })
  await invoice.click()
  await expect(page.getByRole('button', { name: 'Erledigt, nach Invoices' })).toBeVisible()
  await page.goto('/de-DE')
  await invoice.evaluate((el) => {
    for (const [type, x, y] of [
      ['touchstart', 10, 10],
      ['touchend', 150, 15],
    ] as const) {
      const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y })
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: [touch], changedTouches: [touch] }))
    }
  })
  await expect(invoice).toHaveCount(0)
})

async function selectCollapsedList(page: Page, request: APIRequestContext) {
  await request.post(apiOrigin + '/__mock/done')
  await page.goto('/en-US')
  const automatic = group(page, /^Automatic messages/)
  const list = automatic
    .getByRole('listitem')
    .filter({ has: page.locator('button[aria-expanded]').filter({ hasText: longList }) })
  await list.getByRole('button', { name: 'Select all for Done' }).click()
  await expect(page.getByText('Archive (230)', { exact: true })).toBeVisible()
}

test('Done drops missing and filed messages and keeps unreachable ones', async ({ page, request }) => {
  await selectCollapsedList(page, request)
  await page.route('**/v1/actions', (route) => {
    const ids: string[] = route.request().postDataJSON().message_ids
    return route.fulfill({
      json: {
        items: ids.map((id, index) => ({
          id,
          result: ['not_found', 'not_open'][index] ?? 'mailbox_unavailable',
        })),
      },
    })
  })
  await page.getByRole('button', { name: 'Done (230)', exact: true }).click()
  await expect(page.getByText('Archive (224)', { exact: true })).toBeVisible()
  await expect(page.getByText('3 messages no longer exist.')).toBeVisible()
  await expect(page.getByText('3 messages have left the inbox.')).toBeVisible()
  await expect(page.getByText(/The mailbox is not reachable/)).toContainText('224 messages')
})

test('Done retries a collapsed list with one notice across batches', async ({ page, request }) => {
  await selectCollapsedList(page, request)
  await request.post(apiOrigin + '/__mock/change-list-folder')
  const finish = page.getByRole('button', { name: 'Done (230)', exact: true })
  await finish.click()
  await expect(page.getByText('Travel (230)', { exact: true })).toBeVisible()
  const notice = page.getByText(/The destination changed/)
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('230 messages')
  await finish.click()
  await expect(page.getByRole('button', { name: 'Clear selection' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Done', exact: true })).toBeVisible()
})

test('Done counts the whole list and canceling folder creation leaves mail alone', async ({
  page,
  request,
}) => {
  await selectCollapsedList(page, request)
  await page.getByRole('button', { name: 'Clear selection' }).click()
  const invoice = group(page, /^Needs you/)
    .getByRole('listitem')
    .filter({ hasText: 'Invoice 42' })
  await invoice.getByRole('button', { name: 'Choose folder' }).click()
  const dialog = page.getByRole('dialog', { name: 'Mark as done' })
  await expect(dialog).toContainText('Invoice 42 · Jamie')
  await dialog.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder' })
  await expect(dialog.getByLabel('Name of the new folder')).toHaveValue('Jamie')
  await expect(dialog.getByRole('button', { name: 'Mark as done' })).toBeDisabled()
  await dialog.getByRole('group', { name: 'New folder' }).getByRole('button', { name: 'Cancel' }).click()
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Travel')
  // Closing the panel is no decision.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(invoice.getByRole('button', { name: 'Choose folder' })).toBeFocused()
  expect(
    (await calls(request)).filter((c) => c.path.endsWith('/folders') || c.path === '/v1/actions'),
  ).toEqual([])
})

/** Opens the panel to finish a mail of the first group. */
async function pick(page: Page, subject: string) {
  const row = group(page, /^Needs you/)
    .getByRole('listitem')
    .filter({ hasText: subject })
  await row.getByRole('button', { name: 'Choose folder' }).click()
  return { row, dialog: page.getByRole('dialog', { name: 'Mark as done' }) }
}
const sentChoice = async (request: APIRequestContext) =>
  (await calls(request)).filter((c) => c.path === '/v1/actions').at(-1)?.body.done

test('a remembered folder is selected by the next Done, and its link opens the entry', async ({
  page,
  request,
}) => {
  await request.post(apiOrigin + '/__mock/done')
  await page.goto('/en-US')
  const { row, dialog } = await pick(page, 'Invoice 42')
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Travel')
  const remember = dialog.getByRole('switch', { name: 'Remember for jamie@example.com' })
  await expect(remember).not.toBeChecked()
  await expect(dialog.getByRole('radio')).toHaveCount(0)
  await remember.click()
  await expect(dialog.getByRole('radio', { name: /When I click Done/ })).toBeChecked()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(row).toHaveCount(0)
  expect(await sentChoice(request)).toEqual([
    { folder: 'Travel', override: true, remember: true, timing: 'finish' },
  ])

  // New mail of the same sender stays, and Done has the folder already.
  await request.post(apiOrigin + '/__mock/arrive')
  const next = group(page, /^Needs you/)
    .getByRole('listitem')
    .filter({ hasText: 'Just arrived' })
  await expect(next.getByRole('button', { name: 'Done, into Travel' })).toBeVisible()
  await expect(page.getByText('Travel is now remembered for jamie@example.com.')).toBeVisible()
  await page.getByRole('link', { name: 'Show rule' }).click()
  await expect(page).toHaveURL(/\/en-US\/rules\?folder=/)
  const entry = page.getByRole('dialog', { name: 'Change remembered folder' })
  await expect(entry).toContainText('jamie@example.com')
  await page.reload()
  await expect(entry.getByLabel('Folder', { exact: true })).toHaveValue('Travel')
})

test('a choice for one mail leaves what is remembered alone', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await request.post(apiOrigin + '/__mock/legacy')
  await page.goto('/en-US')
  const { row, dialog } = await pick(page, 'Invoice 42')
  await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Travel')
  const remember = dialog.getByRole('switch', { name: /Remember for/ })
  await expect(remember).toBeChecked()
  await remember.click()
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Invoices')
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(row).toHaveCount(0)
  expect(await sentChoice(request)).toEqual([{ folder: 'Invoices', override: true, remember: false }])
  await expect(page.getByRole('link', { name: 'Show rule' })).toHaveCount(0)
  await page.goto('/en-US/rules')
  await expect(page.getByRole('list', { name: 'When you click Done' })).toContainText('To Travel')
})

test('only the explicit choice lets new mail skip the inbox', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await request.post(apiOrigin + '/__mock/legacy')
  await page.goto('/en-US')
  const { row, dialog } = await pick(page, 'Invoice 42')
  await dialog.getByRole('radio', { name: /At once, when a mail arrives/ }).check()
  await expect(dialog).toContainText('skips the inbox')
  await expect(dialog).toContainText('This replaces Travel')
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(row).toHaveCount(0)
  expect(await sentChoice(request)).toMatchObject([{ timing: 'arrival', replaces: expect.any(String) }])
  await expect(page.getByText('New mail from jamie@example.com now goes straight to Travel.')).toBeVisible()

  await request.post(apiOrigin + '/__mock/arrive')
  await expect(page.getByRole('region', { name: 'Done by your rules' })).toContainText('1 mail done')
  const arrived = group(page, /^Needs you/)
    .getByRole('listitem')
    .filter({ hasText: 'Just arrived' })
  await expect(arrived).toContainText('Done by a rule')
  await expect(arrived.getByRole('button', { name: 'Choose folder' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Show rule' }).click()
  await expect(page).toHaveURL(/\/en-US\/rules\?rule=/)
  // The notice stays over the next page.
  await expectAccessible(page)
  await expect(page.getByRole('dialog', { name: 'Change rule' })).toContainText('jamie@example.com')
})

test('the panel names the rule that gives the folder, not the first one that matches', async ({
  page,
  request,
}) => {
  await request.post(apiOrigin + '/__mock/done')
  await request.post(apiOrigin + '/__mock/matching-rules')
  await page.goto('/en-US')
  const { dialog } = await pick(page, 'Invoice 42')
  await dialog.getByRole('switch', { name: /Remember for/ }).click()
  await expect(dialog).toContainText('Another rule also matches this mail. Done selects Invoices until')
  await dialog.getByRole('radio', { name: /At once/ }).check()
  await expect(dialog).not.toContainText('Another rule also matches this mail.')
  await dialog.getByRole('radio', { name: /When I click Done/ }).check()
  await dialog.getByRole('link', { name: 'Show rule' }).click()
  const entry = page.getByRole('dialog', { name: 'Change rule' })
  await expect(entry.getByLabel('Folder', { exact: true })).toHaveValue('Invoices')
})

test('the panel names the rule that decides once the rule for arrival is gone', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await request.post(apiOrigin + '/__mock/held')
  await page.goto('/en-US')
  const { row, dialog } = await pick(page, 'Invoice 42')
  await expect(dialog.getByRole('radio', { name: /At once/ })).toBeChecked()
  await dialog.getByRole('radio', { name: /When I click Done/ }).check()
  await expect(dialog).toContainText('This deletes the rule that moves this mail to Travel')
  await expect(dialog).toContainText('Done selects Invoices until you change that rule.')
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(row).toHaveCount(0)
  await expect(page.getByText('Travel is now remembered for jamie@example.com.')).toBeVisible()
})

test('a refused choice stays in the panel until it is corrected', async ({ page, request }) => {
  await request.post(apiOrigin + '/__mock/done')
  await page.goto('/en-US')
  const { row, dialog } = await pick(page, 'Invoice 42')
  const folder = dialog.getByLabel('Folder', { exact: true })
  await folder.selectOption('Travel')
  await dialog.getByRole('switch', { name: /Remember for/ }).click()
  // Another program renames the folder while the panel is open.
  await request.post(apiOrigin + '/__mock/rename-folder')
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(dialog.getByText('Choose another folder. This destination is unavailable.')).toBeVisible()
  await expect(dialog.getByText('The folder Travel no longer exists')).toBeVisible()
  await expect(dialog.getByRole('switch', { name: /Remember for/ })).toBeChecked()
  await expectAccessible(page)
  await folder.selectOption('Trips')
  await dialog.getByRole('button', { name: 'Mark as done' }).click()
  await expect(row).toHaveCount(0)
})

for (const locale of ['de-DE', 'en-US'] as const) {
  test(`the finish panel fits a phone and large text in ${locale}`, async ({ page, request }) => {
    await request.post(apiOrigin + '/__mock/done')
    await request.post(apiOrigin + `/__mock/example-rules?locale=${locale}`)
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto(`/${locale}`)
    await page
      .getByRole('button', { name: /^(Choose folder|Ordner wählen)$/ })
      .first()
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('switch')).toBeChecked()
    await expect(dialog.getByRole('radio')).toHaveCount(2)
    await expectNoSidewaysScroll(page)
    await expectAccessible(page)
    await enlargeText(page)
    // Only the panel: the day behind it is not part of this view.
    expect(await dialog.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0)
    await dialog.getByRole('radio').last().scrollIntoViewIfNeeded()
    await expect(dialog.getByRole('radio').last()).toBeInViewport()
  })
}

for (const resume of ['tab', 'stream']) {
  test(`a different account replaces the open day on ${resume} resume`, async ({ page, request }) => {
    const connected = page.waitForResponse('**/v1/events')
    await page.goto('/en-US')
    await connected
    await expect(page.getByRole('button', { name: 'Alex Example' })).toBeVisible()
    const previous = page.getByRole('heading', { name: /^Needs you\s*2$/ })
    await expect(previous).toBeVisible()

    await request.post(`${apiOrigin}/__mock/switch-account`)
    if (resume === 'stream') await request.post(`${apiOrigin}/__mock/disconnect`)
    else await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

    await expect(page.getByRole('button', { name: 'Sam Example' })).toBeVisible({ timeout: 15_000 })
    await expect(previous).toHaveCount(0)
  })
}

test('the model link on the day opens the AI tab', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/no-model`)
  await page.goto('/en-US')
  await page.getByRole('link', { name: /Check model availability/ }).click()
  await expect(page).toHaveURL('/en-US/settings?tab=ai')
  await expect(page.getByRole('main').getByRole('switch', { name: 'AI in use' })).toBeVisible()
})

test('long subjects wrap at double text size and detail actions use the wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/en-US')
  await page.getByRole('link', { name: htmlSubject }).waitFor()
  await enlargeText(page)
  await expectNoSidewaysScroll(page)
  await page.getByRole('link', { name: htmlSubject }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(htmlSubject)
  await expect(page.getByRole('combobox')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.evaluate(() => {
    document.documentElement.style.fontSize = ''
  })
  await page.setViewportSize({ width: 2560, height: 1200 })
  const actions = page.getByRole('heading', { name: 'Actions', exact: true })
  await expect(actions).toBeVisible()
  expect((await actions.boundingBox())!.x).toBeGreaterThan(1280)
})

for (const locale of ['en-US', 'de-DE'] as const) {
  const en = locale === 'en-US'

  test(`Undo all counts each reason of a mixed result in ${locale}`, async ({ page, request }) => {
    await request.post(apiOrigin + '/__mock/done')
    const finished = Array.from({ length: 6 }, (_, index) => ({
      id: `01945c6e-7b3a-7c1e-9d2f-00000009000${index}`,
      subject: `Receipt ${index}`,
      folder: 'Archive',
    }))
    await page.route('**/v1/days/*', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), finished } })
    })
    const results = ['undo_requested', 'not_open', 'not_open', 'not_found', 'not_found', 'not_found']
    await page.route('**/v1/actions/undo', (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] }
      return route.fulfill({ json: { items: ids.map((id, index) => ({ id, result: results[index] })) } })
    })
    await page.goto(`/${locale}`)
    await page.getByRole('button', { name: en ? 'Undo all' : 'Alle rückgängig machen' }).click()
    for (const text of en
      ? ['1 mail is being put back.', '2 mails have nothing to undo any more.', '3 messages no longer exist.']
      : [
          '1 Mail wird zurückgelegt.',
          'Bei 2 Mails gibt es nichts mehr rückgängig zu machen.',
          '3 Nachrichten gibt es nicht mehr.',
        ]) {
      await expect(page.getByText(text)).toHaveCount(1)
    }
  })

  test(`the day with Done fits double text size in ${locale}`, async ({ page, request }) => {
    await request.post(apiOrigin + '/__mock/done')
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto(`/${locale}`)
    await page.getByRole('link', { name: 'Invoice 42' }).waitFor()
    await page.getByRole('link', { name: 'Backup finished' }).waitFor()
    await enlargeText(page)
    await expectNoSidewaysScroll(page)
  })
}

test('the finish panel takes the whole width of a phone and its own width above it', async ({
  page,
  request,
}) => {
  await request.post(apiOrigin + '/__mock/done')
  for (const [width, panel] of [
    [640, 640],
    [720, 520],
    [767, 520],
    [768, 520],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/en-US')
    const { dialog } = await pick(page, 'Invoice 42')
    expect((await dialog.boundingBox())!.width).toBeCloseTo(panel, 1)
  }
})

test('moving one mail by hand offers no trash', async ({ page }) => {
  await page.goto('/en-US')
  await page.getByRole('link', { name: 'Invoice 42' }).click()
  const folder = page.getByLabel('Folder', { exact: true })
  await expect(folder.getByRole('option', { name: 'Travel' })).toHaveCount(1)
  await expect(folder.getByRole('option', { name: 'Trash' })).toHaveCount(0)
})

test('leaving the question of a bulk action returns to its button', async ({ page }) => {
  await page.goto('/en-US')
  const all = group(page, /^Newsletters/).getByRole('button', { name: /^Confirm all/ })
  await all.press('Enter')
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(all).toBeFocused()
})

test('a bulk action that could not count its mails returns to its button', async ({
  page,
  allowStatuses,
}) => {
  allowStatuses.push(500)
  await page.goto('/en-US')
  const all = group(page, /^Newsletters/).getByRole('button', { name: /^Confirm all/ })
  await expect(all).toBeVisible()
  await page.route('**/v1/messages?*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      json: { title: 'Internal error', status: 500, code: 'internal' },
    }),
  )
  await all.press('Enter')
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
  await expect(all).toBeFocused()
})

test('the next page of a group keeps the keyboard at its button', async ({ page }) => {
  await page.goto('/en-US')
  const newsletters = group(page, /^Newsletters/)
  const more = newsletters.getByRole('button', { name: /^Load more/ })
  await expect(newsletters.getByRole('heading', { level: 3 })).toHaveCount(50)
  await more.press('Enter')
  await expect(newsletters.getByRole('heading', { level: 3 })).toHaveCount(100)
  await expect(more).toBeFocused()
})

/** A day with mails that are done. An undo first shows as requested, then the mail leaves the list. */
async function finishedDay(page: Page, count: number, after: 'requested' | 'gone') {
  let finished = Array.from({ length: count }, (_, index) => ({
    id: `01945c6e-7b3a-7c1e-9d2f-00000009000${index}`,
    subject: `Receipt ${index}`,
    folder: 'Archive',
    undo_state: undefined as string | undefined,
  }))
  await page.route('**/v1/days/*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), finished } })
  })
  await page.route('**/v1/actions/undo', (route) => {
    const { ids } = route.request().postDataJSON() as { ids: string[] }
    finished =
      after === 'gone'
        ? finished.filter((item) => !ids.includes(item.id))
        : finished.map((item) => (ids.includes(item.id) ? { ...item, undo_state: 'requested' } : item))
    return route.fulfill({ json: { items: ids.map((id) => ({ id, result: 'undo_requested' })) } })
  })
  await page.goto('/en-US')
}

for (const [count, after] of [
  [2, 'requested'],
  [2, 'gone'],
  [1, 'gone'],
] as const) {
  test(`one Undo of ${count} hands the keyboard to the title (${after})`, async ({ page }) => {
    await finishedDay(page, count, after)
    const undo = page.getByRole('button', { name: 'Undo for Receipt 0' })
    await expect(undo).toBeVisible()
    const held = await hold(page, 'POST', '**/v1/actions/undo')
    const day = await hold(page, 'GET', '**/v1/days/*')
    await undo.press('Enter')
    await expectBusy(page, undo, held)
    held.release()
    await expect.poll(day.count).toBeGreaterThan(0)
    await expect(undo).toBeFocused()
    day.release()
    await expect(undo).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Done', exact: true })).toHaveCount(count - 1)
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Day before' })).toBeFocused()
  })
}

test('a late day leaves the focus where the person went', async ({ page }) => {
  await finishedDay(page, 2, 'gone')
  const undo = page.getByRole('button', { name: 'Undo for Receipt 0' })
  await expect(undo).toBeVisible()
  const day = await hold(page, 'GET', '**/v1/days/*')
  await undo.press('Enter')
  await expect.poll(day.count).toBeGreaterThan(0)
  await page.keyboard.press('Tab')
  const next = page.getByRole('button', { name: 'Undo for Receipt 1' })
  await expect(next).toBeFocused()
  day.release()
  await expect(undo).toHaveCount(0)
  await expect(next).toBeFocused()
})

test.describe('an Undo that fails', () => {
  test.use({ allowStatuses: [401, 500] })

  test('keeps the focus at its button', async ({ page }) => {
    await finishedDay(page, 1, 'gone')
    await page.route('**/v1/actions/undo', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/problem+json',
        json: { title: 'Internal error', status: 500, code: 'internal' },
      }),
    )
    const undo = page.getByRole('button', { name: 'Undo for Receipt 0' })
    await undo.press('Enter')
    await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
    await expect(undo).toHaveAttribute('aria-disabled', 'false')
    await expect(undo).toBeFocused()
  })
})
