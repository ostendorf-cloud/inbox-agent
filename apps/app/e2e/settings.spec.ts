// SPDX-License-Identifier: Elastic-2.0
import type { Page } from '@playwright/test'
import { expect, signIn, test } from './fixtures.ts'

test('settings preserve a draft and follow a card link across reloads', async ({ page, context }) => {
  await signIn(context)
  await page.goto('/en-US/settings')
  const tabs = page.getByRole('navigation', { name: 'Settings groups' }).getByRole('link')
  await expect(tabs).toHaveText(['General', 'Day and mail', 'AI', 'Data'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(tabs.first()).toHaveAttribute('aria-current', 'page')
  await tabs.first().focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const zone = page.getByRole('combobox', { name: 'Time zone' })
  await zone.selectOption('America/New_York')
  await tabs.last().click()
  await expect(tabs.last()).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect(zone).toHaveValue('America/New_York')
  await page.goto('/en-US/settings?tab=ai#time-zone')
  await page.reload()
  await expect(zone).toBeVisible()
  await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page')
})

async function openTimeZoneTabs(page: Page) {
  const context = page.context()
  await signIn(context)
  const other = await context.newPage()
  const zone = page.getByRole('combobox', { name: 'Time zone' })
  await page.goto('/en-US/settings?tab=mail')
  await expect(zone).toBeVisible()
  await other.goto('/en-US/settings?tab=mail')
  async function changeElsewhere(value: string) {
    await other.getByRole('combobox', { name: 'Time zone' }).selectOption(value)
    const saved = other.waitForResponse(
      (response) => response.url().endsWith('/v1/me') && response.request().method() === 'PATCH',
    )
    await other.getByRole('button', { name: 'Save time zone' }).click()
    expect((await saved).ok()).toBe(true)
    const refreshed = page.waitForResponse(
      (response) => response.url().endsWith('/v1/me') && response.request().method() === 'GET',
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect((await (await refreshed).json()).time_zone).toBe(value)
  }
  return { zone, changeElsewhere }
}

test('a selection made during a time zone save survives the response and refresh', async ({ page }) => {
  const { zone, changeElsewhere } = await openTimeZoneTabs(page)
  await expect(zone).toHaveValue('Europe/Berlin')
  await zone.selectOption('Asia/Tokyo')
  await page.route('**/v1/me', async (route) => {
    if (route.request().method() === 'PATCH') await zone.selectOption('Europe/Berlin')
    await route.continue()
  })
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/v1/me') && response.request().method() === 'PATCH',
  )
  await page.getByRole('button', { name: 'Save time zone' }).click()
  expect((await (await saved).json()).time_zone).toBe('Asia/Tokyo')
  await expect(page.getByText('The time zone is saved.')).toBeVisible()
  await expect(zone).toHaveValue('Europe/Berlin')
  await changeElsewhere('Europe/London')
  await expect(zone).toHaveValue('Europe/Berlin')
})

test('focus updates a saved time zone and keeps a local draft', async ({ page }) => {
  const { zone, changeElsewhere } = await openTimeZoneTabs(page)
  await changeElsewhere('America/New_York')
  await expect(zone).toHaveValue('America/New_York')
  await zone.selectOption('Asia/Tokyo')
  await changeElsewhere('Europe/London')
  await expect(zone).toHaveValue('Asia/Tokyo')
  await page.getByRole('button', { name: 'Save time zone' }).click()
  await expect(page.getByText('The time zone is saved.')).toBeVisible()
  await changeElsewhere('Europe/Berlin')
  await expect(zone).toHaveValue('Europe/Berlin')
})
