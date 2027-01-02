// SPDX-License-Identifier: Elastic-2.0
import type { Page, Route } from '@playwright/test'
import { apiOrigin, expect, expectAccessible, expectNoSidewaysScroll, signIn, test } from './fixtures.ts'

const zoneOf = (page: Page) => page.getByRole('combobox', { name: 'Time zone' })

/** The list fades out. Opened again before its end, reka-ui leaves it hidden from the roles. */
const listGone = (page: Page) => expect(page.locator('[role=listbox]')).toHaveCount(0)

/** Chooses the only time zone that a search finds. */
async function chooseZone(page: Page, search: string) {
  await zoneOf(page).fill(search)
  await page.getByRole('option').click()
  await listGone(page)
}

/** The time zones that reached the server, in order. */
async function savedZones(page: Page) {
  const calls: { path: string; method: string; body: { time_zone?: string } }[] = await (
    await page.request.get(`${apiOrigin}/__mock/calls`)
  ).json()
  return calls
    .filter((call) => call.path === '/v1/me' && call.method === 'PATCH')
    .map((call) => call.body.time_zone)
}

for (const [locale, groups, zone, title] of [
  ['en-US', ['Day and mail', 'AI'], 'Time zone', 'Settings'],
  ['de-DE', ['Tag und Mail', 'KI'], 'Zeitzone', 'Einstellungen'],
] as const) {
  test(`the tabs keep their address and follow Back, in ${locale}`, async ({ page, context }) => {
    await signIn(context)
    await page.goto(`/${locale}/settings`)
    const tabs = page.getByRole('main').getByRole('navigation').getByRole('link')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    // Without push there is no General tab, and nothing of the account is left here.
    await expect(tabs).toHaveText([...groups])
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('combobox', { name: zone })).toHaveValue('Europe/Berlin')
    await expectAccessible(page)
    await tabs.first().focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/${locale}/settings\\?tab=ai$`))
    await expect(tabs.last()).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
    await page.goto(`/${locale}/settings?tab=ai#time-zone`)
    await page.reload()
    await expect(page.getByRole('combobox', { name: zone })).toBeVisible()
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
  })
}

test('a time zone and the read mark save at once and outlive a reload', async ({ page, context }) => {
  await signIn(context)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/en-US/settings?tab=mail')
  await chooseZone(page, 'New York')
  await expect(page.getByText('The time zone is saved.')).toBeVisible()
  const read = page.getByRole('switch', { name: 'Mark mail as read on Done' })
  await expect(read).toBeChecked()
  await read.click()
  await expect(read).not.toBeChecked()
  await page.reload()
  await expect(zoneOf(page)).toHaveValue('America/New York')
  await expect(read).not.toBeChecked()
  await expectNoSidewaysScroll(page)
})

for (const [locale, name, none] of [
  ['en-US', 'Time zone', 'No time zone found.'],
  ['de-DE', 'Zeitzone', 'Keine Zeitzone gefunden.'],
] as const) {
  test(`the search finds a city and saves only a choice, in ${locale}`, async ({ page, context }) => {
    await signIn(context)
    await page.goto(`/${locale}/settings?tab=mail`)
    const zone = page.getByRole('combobox', { name })
    await expect(zone).toHaveAccessibleDescription(/\.$/)
    await zone.focus()
    await page.keyboard.type('Nowhere')
    await expect(page.getByText(none).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(zone).toHaveValue('Europe/Berlin')
    await listGone(page)
    await page.keyboard.type('tokyo')
    await expect(page.getByRole('option')).toHaveText(['Asia/Tokyo'])
    await expectAccessible(page)
    expect(await savedZones(page)).toEqual([])
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(zone).toHaveValue('Asia/Tokyo')
    await expect.poll(() => savedZones(page)).toEqual(['Asia/Tokyo'])
    await page.reload()
    await expect(zone).toHaveValue('Asia/Tokyo')
  })
}

async function openTimeZoneTabs(page: Page) {
  const context = page.context()
  await signIn(context)
  const other = await context.newPage()
  await page.goto('/en-US/settings?tab=mail')
  await expect(zoneOf(page)).toBeVisible()
  await other.goto('/en-US/settings?tab=mail')
  // Takes a zone whose name and label are the same.
  async function changeElsewhere(value: string) {
    const saved = other.waitForResponse(
      (response) => response.url().endsWith('/v1/me') && response.request().method() === 'PATCH',
    )
    await chooseZone(other, value)
    expect((await saved).ok()).toBe(true)
    const refreshed = page.waitForResponse(
      (response) => response.url().endsWith('/v1/me') && response.request().method() === 'GET',
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect((await (await refreshed).json()).time_zone).toBe(value)
  }
  return { zone: zoneOf(page), changeElsewhere }
}

test('fast selections save in order and the newest stays through a refresh', async ({ page }) => {
  const { zone, changeElsewhere } = await openTimeZoneTabs(page)
  const held = Promise.withResolvers<undefined>()
  let open = 0
  let most = 0
  await page.route('**/v1/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue()
    most = Math.max(most, ++open)
    await held.promise
    const response = await route.fetch()
    open--
    await route.fulfill({ response })
  })
  await chooseZone(page, 'Tokyo')
  await chooseZone(page, 'Europe/London')
  await chooseZone(page, 'New York')
  await changeElsewhere('Europe/Paris')
  await expect(zone).toHaveValue('America/New York')
  held.resolve(undefined)
  await expect(page.getByText('The time zone is saved.')).toBeVisible()
  await expect(zone).toHaveValue('America/New York')
  // The middle selection was replaced before its turn came.
  expect(await savedZones(page)).toEqual(['Europe/Paris', 'Asia/Tokyo', 'America/New_York'])
  expect(most).toBe(1)
})

test('a late answer of a refresh does not replace a saved time zone', async ({ page }) => {
  await signIn(page.context())
  await page.goto('/en-US/settings?tab=mail')
  await expect(zoneOf(page)).toHaveValue('Europe/Berlin')
  const late = Promise.withResolvers<Route>()
  await page.route('**/v1/me', (route) => late.resolve(route), { times: 1 })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const read = await late.promise
  const stale = await read.fetch()
  await chooseZone(page, 'Tokyo')
  await expect(page.getByText('The time zone is saved.')).toBeVisible()
  const answered = page.waitForResponse((r) => r.url().endsWith('/v1/me') && r.request().method() === 'GET')
  await read.fulfill({ response: stale })
  await answered
  await expect(zoneOf(page)).toHaveValue('Asia/Tokyo')
})

test('a saved time zone follows a change in another tab', async ({ page }) => {
  const { zone, changeElsewhere } = await openTimeZoneTabs(page)
  await changeElsewhere('Europe/Paris')
  await expect(zone).toHaveValue('Europe/Paris')
})

test.describe('a refused save', () => {
  test.use({ allowStatuses: [401, 503] })
  test('keeps the selection and saves it on another try', async ({ page }) => {
    const { zone, changeElsewhere } = await openTimeZoneTabs(page)
    await page.route(
      '**/v1/me',
      (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          json: { title: 'unavailable', status: 503, code: 'unavailable' },
        }),
      { times: 1 },
    )
    await chooseZone(page, 'Tokyo')
    const alert = page.getByRole('alert').filter({ hasText: 'The time zone is not saved yet.' })
    await expect(alert).toBeVisible()
    await changeElsewhere('Europe/London')
    await expect(zone).toHaveValue('Asia/Tokyo')
    await expectAccessible(page)
    await alert.getByRole('button', { name: 'Try again' }).click()
    await expect(alert).toBeHidden()
    await expect(page.getByText('The time zone is saved.')).toBeVisible()
    expect(await savedZones(page)).toEqual(['Europe/London', 'Asia/Tokyo'])
  })

  test('shows on the next page when the person has left the settings', async ({ page, context }) => {
    await signIn(context)
    await page.goto('/en-US/settings?tab=mail')
    await expect(zoneOf(page)).toBeVisible()
    const held = Promise.withResolvers<Route>()
    await page.route('**/v1/me', (route) => held.resolve(route), { times: 1 })
    await chooseZone(page, 'Tokyo')
    const save = await held.promise
    expect(save.request().method()).toBe('PATCH')
    await page.getByRole('link', { name: 'Rules' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Rules' })).toBeVisible()
    await save.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      json: { title: 'unavailable', status: 503, code: 'unavailable' },
    })
    await expect(page.getByText('The time zone is not saved yet.')).toBeVisible()
  })
})

for (const [address, target] of [
  ['?tab=data', 'account?panel=export'],
  ['?tab=data&from=mail#export', 'account?from=mail&panel=export'],
  ['#account', 'account'],
  ['?tab=general#appearance', 'account'],
  ['?tab=data#time-zone', 'settings?tab=data#time-zone'],
] as const) {
  test(`the saved address settings${address} leads to ${target}`, async ({ page, context }) => {
    await signIn(context)
    for (const locale of ['en-US', 'de-DE']) {
      await page.goto(`/${locale}/settings${address}`)
      await expect(page).toHaveURL(`/${locale}/${target}`)
      if (target.includes('panel=')) {
        await expect(page.getByRole('dialog').locator('a[download]')).toBeVisible()
        // An open modal panel hides `main` from role queries.
        await expect(
          page
            .getByRole('main', { includeHidden: true })
            .getByRole('heading', { level: 1, includeHidden: true }),
        ).toBeVisible()
      } else {
        await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      }
    }
  })
}
