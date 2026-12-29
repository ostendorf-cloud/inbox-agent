// SPDX-License-Identifier: Elastic-2.0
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
