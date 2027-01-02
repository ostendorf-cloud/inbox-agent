// SPDX-License-Identifier: Elastic-2.0

import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'
import { expectHeader, hydrated } from './header'
import { browserStorage, privacySections } from '../app/legal/text'

// The server of this suite has an invented operator and model provider, every privacy switch is on,
// and the database copies are kept for 31 days. Every test fails on a console error or a warning, and a violation of the
// Content-Security-Policy is one.
const test = base.extend({
  page: async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
    })
    page.on('pageerror', (error) => problems.push(error.message))
    await use(page)
    expect(problems).toEqual([])
  },
})

const locales = ['en-US', 'de-DE'] as const
const providerSentence = {
  'en-US': 'Shared model provider: Example Model Provider.',
  'de-DE': 'Anbieter des gemeinsamen Modells: Example Model Provider.',
}
const titles = {
  'en-US': { imprint: 'Imprint', privacy: 'Privacy policy' },
  'de-DE': { imprint: 'Impressum', privacy: 'Datenschutzerklärung' },
}
const blocks = {
  'en-US': ['Hosting on a rented server', 'Delivery through Cloudflare', 'Server log files'],
  'de-DE': ['Hosting auf einem gemieteten Server', 'Auslieferung über Cloudflare', 'Server-Log-Dateien'],
}
const contract = {
  'en-US': 'A data processing agreement is in place with Cloudflare.',
  'de-DE': 'Mit Cloudflare besteht ein Vertrag über Auftragsverarbeitung.',
}
const disputes = { 'en-US': 'dispute resolution proceedings', 'de-DE': 'Streitbeilegungsverfahren' }
const copies = { 'en-US': 'up to 31 days', 'de-DE': 'bis zu 31 Tage' }
const mail = { 'en-US': 'mail server that we operate', 'de-DE': 'Mailserver verarbeitet' }
/** The address of a page. The file server adds a slash to the address of a folder. */
const address = (locale: string, path: string) => new RegExp(`/${locale}${path}/?$`)

async function expectAccessible(page: Page) {
  for (const scheme of ['light', 'dark'] as const) {
    // Each theme loads the page anew: a switch on a loaded page is measured in the middle of the
    // transition of its colors.
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.reload()
    await hydrated(page)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.map((v) => `${scheme} ${v.id}: ${v.help}`)).toEqual([])
  }
}

for (const locale of locales) {
  for (const name of ['imprint', 'privacy'] as const) {
    test(`the ${name} page names the operator in ${locale}`, async ({ page }) => {
      await page.goto(`/${locale}/${name}`)
      await hydrated(page)
      await expectHeader(page, locale)
      const main = page.getByRole('main')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles[locale][name])
      await expect(main.getByText('Example Operator').first()).toBeVisible()
      await expect(main.getByRole('link', { name: 'legal@example.com' }).first()).toBeVisible()
      if (name === 'imprint') await expect(main).toContainText(disputes[locale])
      expect(await page.content()).not.toContain('__ss_')
      await expectAccessible(page)
    })

    test(`the ${name} page fits a phone in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(`/${locale}/${name}`)
      await hydrated(page)
      await expectHeader(page, locale)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    })
  }

  test(`the privacy page has every own section and the shared blocks in ${locale}`, async ({ page }) => {
    await page.goto(`/${locale}/privacy`)
    await hydrated(page)
    for (const heading of blocks[locale]) {
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    }
    await expect(page.getByText(mail[locale])).toBeVisible()
    for (const section of privacySections[locale]) {
      const element = page.locator(`section#${section.id}`)
      await expect(element.getByRole('heading', { level: 2 })).toHaveText(section.title)
      await expect(element.locator('p:not([data-model-provider])')).toHaveText(
        section.paragraphs.map((text) => text.replaceAll('{product}', 'Inbox Agent')),
      )
    }
    await expect(page.locator('section#model')).toContainText(
      locale === 'de-DE' ? 'nach Ihrem eigenen Vertrag' : 'under your own contract',
    )
    const provider = page.locator('section#model [data-model-provider]')
    await expect(provider).toContainText(providerSentence[locale])
    for (const paragraph of browserStorage[locale]) {
      await expect(page.locator('section#local-storage')).toContainText(
        paragraph.replaceAll('{product}', 'Inbox Agent'),
      )
    }
  })
}

for (const locale of locales) {
  test(`the privacy page names the contract with Cloudflare only when the setting is on in ${locale}`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/privacy/`)
    await hydrated(page)
    await expect(page.locator('section#cloudflare')).toContainText(contract[locale])

    const server = `http://127.0.0.1:${process.env.E2E_LANDING_BARE_PORT}`
    const response = await page.goto(`${server}/${locale}/privacy/`)
    expect(response!.ok()).toBe(true)
    expect(await response!.text()).not.toContain(contract[locale])
    await hydrated(page)
    await expect(page.locator('section#cloudflare')).toHaveCount(0)
    await expect(page.getByRole('main')).not.toContainText(contract[locale])
  })

  test(`the privacy page names the database copies once in ${locale}`, async ({ page }) => {
    await page.goto(`/${locale}/privacy`)
    await hydrated(page)
    const section = page.locator('section#copies-at-hetzner')
    await expect(section).toHaveCount(1)
    await expect(section.locator('p')).toHaveCount(3)
    await expect(section).toContainText(copies[locale])
  })

  test(`the privacy page names no copies without a number of days in ${locale}`, async ({ page }) => {
    const server = `http://127.0.0.1:${process.env.E2E_LANDING_NO_COPIES_PORT}`
    const response = await page.goto(`${server}/${locale}/privacy/`)
    expect(await response!.text()).not.toContain('copies-at-hetzner')
    await hydrated(page)
    await expect(page.getByRole('main').getByText('Example Operator').first()).toBeVisible()
    await expect(page.locator('#copies-at-hetzner')).toHaveCount(0)
  })
}

test('a visit stores no language, and a choice is kept without a cookie', async ({ page, context }) => {
  await page.goto('/en-US/privacy/')
  await hydrated(page)
  expect(await context.cookies()).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('ui-locale'))).toBeNull()

  await page.getByRole('button', { name: 'Language: English' }).click()
  await page.getByRole('menuitemradio', { name: 'Deutsch' }).click()
  await page.waitForURL(address('de-DE', '/privacy'))
  expect(await page.evaluate(() => localStorage.getItem('ui-locale'))).toBe('de-DE')
  expect(await context.cookies()).toEqual([])

  for (const path of ['/', '/imprint/', '/privacy/']) {
    await page.goto(path)
    await page.waitForURL(address('de-DE', path.replace(/\/$/, '')))
  }
})

for (const [language, target] of [
  ['de-DE', 'de-DE'],
  ['fr-FR', 'en-US'],
] as const) {
  test.describe(`a browser in ${language}`, () => {
    test.use({ locale: language })

    test(`gets ${target} without a choice`, async ({ page }) => {
      for (const path of ['/imprint/', '/privacy/']) {
        await page.goto(path)
        await page.waitForURL(address(target, path.replace(/\/$/, '')))
      }
    })
  })
}

for (const variant of ['LOCALIZED', 'LEGACY', 'NO_COUNTRY', 'NO_PROVIDER', 'NO_OPERATOR']) {
  const port =
    variant === 'LOCALIZED' ? process.env.E2E_LANDING_PORT : process.env[`E2E_LANDING_${variant}_PORT`]
  const server = `http://127.0.0.1:${port}`

  async function checkProvider(page: Page, locale: (typeof locales)[number]) {
    const provider = page.locator('#model [data-model-provider]')
    expect(await page.content()).not.toContain('__ss_')
    if (variant === 'NO_PROVIDER' || variant === 'NO_OPERATOR') {
      await expect(provider).toHaveCount(0)
      await expect(page.getByRole('main')).not.toContainText('Example Model Provider')
      return
    }
    await expect(provider).toHaveCount(1)
    const german = locale === 'de-DE'
    const country = german && variant === 'LOCALIZED' ? 'Deutschland oder Finnland' : 'Germany or Finland'
    const labels = variant === 'NO_COUNTRY' ? [] : [`${german ? 'Land' : 'Country'}: ${country}.`]
    await expect(provider).toHaveText([providerSentence[locale], ...labels].join(' '))
    await expect(provider.locator('span')).toHaveText(labels)
  }

  for (const locale of locales) {
    test(`provider ${variant} in ${locale} before and after hydration`, async ({ browser, page }) => {
      const url = `${server}/${locale}/privacy/`
      const initial = await browser.newPage({ javaScriptEnabled: false })
      try {
        const response = await initial.goto(url)
        expect(response?.ok()).toBe(true)
        expect(await response!.text()).not.toContain('__ss_')
        await checkProvider(initial, locale)
      } finally {
        await initial.close()
      }
      await page.goto(url)
      await hydrated(page)
      await checkProvider(page, locale)
      const target = locale === 'en-US' ? 'de-DE' : 'en-US'
      await page
        .getByRole('banner')
        .getByRole('button', { name: /^(Language|Sprache)/ })
        .press('Enter')
      await page
        .getByRole('menuitemradio', { name: target === 'de-DE' ? 'Deutsch' : 'English' })
        .press('Enter')
      await page.waitForURL(address(target, '/privacy'))
      await checkProvider(page, target)
      if (variant === 'LOCALIZED' || variant === 'LEGACY') {
        for (const width of [360, 1280]) {
          await page.setViewportSize({ width, height: 800 })
          for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
            await expect(page.locator('[data-model-provider]')).toBeVisible()
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
          }
        }
      }
    })
  }
}
