// SPDX-License-Identifier: Elastic-2.0

import { expect, type Locator, type Page } from '@playwright/test'

function position(item: Locator) {
  return item.evaluate((node) => {
    const { top, height, left, right } = node.getBoundingClientRect()
    return { center: top + height / 2, left, right }
  })
}

export async function expectHeader(page: Page, locale: string, app = true) {
  const german = locale === 'de-DE'
  const banner = page.getByRole('banner')
  const home = banner.getByRole('link', { name: /Inbox Agent/ })
  const label = german ? 'Dokumentation' : 'Documentation'
  const docs = banner.getByRole('link', { name: label })
  const language = banner.getByRole('button', { name: german ? 'Sprache: Deutsch' : 'Language: English' })
  const theme = banner.getByRole('button', { name: german ? 'Farbmodus' : 'Color mode' })
  const repository = banner.getByRole('link', { name: /GitHub/ })
  const open = banner.getByRole('link', { name: german ? 'App öffnen' : 'Open the app' })
  await expect(home).toHaveAttribute('href', '/' + locale)
  await expect(home).toHaveText('Inbox Agent')
  expect(await home.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(docs).toHaveAttribute(
    'href',
    german ? 'https://docs.example.com/de-DE' : 'https://docs.example.com',
  )
  await expect(docs.locator('svg')).toBeVisible()
  await expect(docs.getByText(label)).toBeVisible({ visible: page.viewportSize()!.width >= 512 })
  await expect(repository).toHaveAttribute('href', 'https://git.example.com/inbox-agent')
  if (app) await expect(open).toHaveAttribute('href', 'https://app.example.com')
  else await expect(open).toHaveCount(0)

  const controls = app ? [language, theme, repository, open] : [language, theme, repository]
  await home.focus()
  for (const next of [docs, ...controls]) {
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()
  }

  const brand = await position(home)
  const book = await position(docs)
  expect(book.center).toBeCloseTo(brand.center)
  expect(book.left - brand.right).toBeGreaterThan(0)
  expect(book.left - brand.right).toBeLessThanOrEqual(24)

  let previous = await position(language)
  for (const control of controls.slice(1)) {
    const button = await position(control)
    expect(button.left).toBeGreaterThanOrEqual(previous.right)
    expect(button.center).toBeCloseTo(previous.center)
    previous = button
  }
  expect(previous.right).toBeCloseTo(page.viewportSize()!.width - brand.left)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

/** The page has hydrated: the menu of the language opens only then. */
export async function hydrated(page: Page) {
  await expect(async () => {
    await page
      .getByRole('banner')
      .getByRole('button', { name: /^(Language|Sprache)/ })
      .click()
    await expect(page.getByRole('menuitemradio').first()).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
}
