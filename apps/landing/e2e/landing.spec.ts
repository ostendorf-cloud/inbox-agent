// SPDX-License-Identifier: Elastic-2.0

import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'
import { developerSetup } from '../../app/scripts/i18n-check-lib'
import { expectHeader, hydrated } from './header'

// Every test fails on a console error, a page error or a request to another origin.
const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const problems: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text())
    })
    page.on('pageerror', (error) => problems.push(error.message))
    page.on('request', (request) => {
      const url = new URL(request.url())
      // The server without app and legal addresses is the same build on another port of this machine.
      const own = [
        new URL(baseURL!).origin,
        `http://127.0.0.1:${process.env.E2E_LANDING_BARE_PORT}`,
        `http://127.0.0.1:${process.env.E2E_LANDING_NO_COPIES_PORT}`,
      ]
      if (url.protocol !== 'data:' && !own.includes(url.origin)) {
        problems.push(`request to another origin: ${url.href}`)
      }
    })
    await use(page)
    expect(problems).toEqual([])
  },
})

async function expectAccessible(page: Page) {
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveClass(mode === 'dark' ? /dark/ : /^((?!dark).)*$/)
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(result.violations, `axe findings in ${mode} mode`).toEqual([])
  }
}

const pages = [
  { locale: 'en-US', heading: 'Your inbox, one page per day' },
  { locale: 'de-DE', heading: 'Dein Posteingang, eine Seite pro Tag' },
]

// Read the HTML as served, before the language chooser redirects or Vue hydrates.
base.describe('prerendered copy', () => {
  base.use({ javaScriptEnabled: false })
  for (const path of [
    '/',
    '/imprint',
    '/privacy',
    ...pages.flatMap(({ locale }) => [`/${locale}`, `/${locale}/privacy`, `/${locale}/imprint`]),
  ]) {
    base(path, async ({ page }) => {
      await page.goto(path)
      expect(await page.locator('body').innerText()).not.toMatch(developerSetup)
      if (path === '/imprint' || path === '/privacy') return
      await expect(page).toHaveTitle(/Inbox Agent/)
      if (path === '/') return
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', 'Inbox Agent')
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Inbox Agent/)
      await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', /Inbox Agent/)
      if (path.endsWith('/privacy')) await expect(page.locator('#scope')).toContainText('Inbox Agent')
      if (path.endsWith('/imprint') || path.endsWith('/privacy')) return
      const data = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText())
      expect(data['@graph']).toMatchObject([{ name: 'Inbox Agent' }, { name: 'Inbox Agent' }])
    })
  }
})

for (const { locale, heading } of pages) {
  test.describe(locale, () => {
    for (const width of [360, 1440]) {
      for (const app of [true, false]) {
        test(`header at ${width}px ${app ? 'with' : 'without'} the app`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 })
          const server = app ? '' : `http://127.0.0.1:${process.env.E2E_LANDING_BARE_PORT}`
          await page.goto(`${server}/${locale}`)
          await expectHeader(page, locale, app)
          await page
            .getByRole('banner')
            .getByRole('button', { name: /Color mode|Farbmodus/ })
            .click()
          await page.getByRole('menuitemradio', { name: /Dark|Dunkel/ }).click()
          await expect(page.locator('html')).toHaveClass(/dark/)
        })
      }
    }

    test('has one heading, the sections and no finding of axe', async ({ page }) => {
      await page.goto(`/${locale}`)
      await expect(page.locator('html')).toHaveAttribute('lang', locale)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(4)
      await expect(page.getByRole('heading', { level: 3 })).toHaveCount(9)
      await expectAccessible(page)
    })

    test('tells a remembered folder from a rule that acts and from service sorting', async ({ page }) => {
      await page.goto(`/${locale}`)
      const en = locale === 'en-US'
      const finish = page.getByRole('listitem').filter({
        has: page.getByRole('heading', { name: en ? 'Finish a mail' : 'Mail erledigen' }),
      })
      for (const text of en
        ? [
            'A remembered folder appears under Rules.',
            'moves future mail there without a click',
            'Service sorting is a separate choice.',
          ]
        : [
            'Gemerkte Ordner stehen unter „Regeln“.',
            'die künftige Mail ohne Klick dorthin verschiebt',
            'Die Sortierung nach Diensten schaltest du getrennt davon ein.',
          ]) {
        await expect(finish).toContainText(text)
      }
    })

    test('has the head that search engines read', async ({ page }) => {
      await page.goto(`/${locale}`)
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `https://inbox-agent.de/${locale}/`,
      )
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        'content',
        `https://inbox-agent.de/og-${locale}.png`,
      )
    })

    test('shows the screenshot of its language and color mode', async ({ page }) => {
      await page.goto(`/${locale}`)
      for (const mode of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: mode })
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
          'content',
          mode === 'dark' ? '#a8b6fb' : '#444cb2',
        )
        const shot = page.locator(`img[src$="day-${locale}-${mode}.png"]`)
        await shot.scrollIntoViewIfNeeded()
        await expect(shot).toBeVisible()
        await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1920)
      }
    })

    for (const repository of ['https://git.example.com/inbox-agent', '']) {
      test(`copies the Helm command on a phone ${repository ? 'with' : 'without'} a repository`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 360, height: 800 })
        await page.goto(`/${locale}${repository ? '' : '?noRepository'}`)
        await expect(page.getByRole('banner').getByRole('link', { name: /GitHub/ })).toHaveCount(
          repository ? 1 : 0,
        )
        const command =
          'helm install inbox-agent oci://ghcr.io/ostendorf-cloud/charts/inbox-agent \\\n  --namespace inbox-agent --values values.yaml'
        await expect(page.locator('pre code')).toHaveJSProperty('textContent', command)
        await expect(page.getByText(/Kubernetes/)).toContainText('values.yaml')
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
        await page.getByRole('button', { name: /Helm/ }).click()
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(command)
        const prefix = locale === 'de-DE' ? '/de-DE' : ''
        const guide = `https://docs.example.com${prefix}/getting-started/run-inbox-agent`
        await expect(page.locator(`a[href="${guide}"]`)).toHaveCount(2)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
        if (repository) await expectAccessible(page)
      })
    }
  })
}

test('takes its links from the settings', async ({ page }) => {
  await page.goto('/de-DE')
  const footer = page.getByRole('contentinfo')
  await expect(footer.getByRole('link', { name: 'App öffnen' })).toHaveAttribute(
    'href',
    'https://app.example.com',
  )
  await expect(footer.getByRole('link', { name: 'Impressum' })).not.toHaveAttribute('target')
  await expect(footer.getByRole('link', { name: /Impressum/ })).toHaveAttribute(
    'href',
    'https://example.com/imprint',
  )
  await expect(footer.getByRole('link', { name: /Datenschutz/ })).toHaveAttribute(
    'href',
    'https://example.com/privacy',
  )
  await expect(page.getByRole('link', { name: 'Dokumentation lesen' }).first()).toHaveAttribute(
    'href',
    'https://docs.example.com/de-DE/getting-started/run-inbox-agent',
  )
  await expect(page.getByRole('banner').getByRole('link', { name: 'Quellcode auf GitHub' })).toHaveAttribute(
    'href',
    'https://git.example.com/inbox-agent',
  )
})

test('switches the language and keeps the choice at the root address', async ({ page }) => {
  await page.goto('/en-US')
  await page.getByRole('button', { name: 'Language: English' }).click()
  await page.getByRole('menuitemradio', { name: 'Deutsch' }).click()
  await expect(page).toHaveURL(/\/de-DE\/?$/)
  expect(await page.evaluate(() => localStorage.getItem('ui-locale'))).toBe('de-DE')
  expect(await page.context().cookies()).toEqual([])
  await page.goto('/')
  await expect(page).toHaveURL(/\/de-DE\/?$/)
})

test('shows no app and no legal link without the addresses, and no error', async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.E2E_LANDING_BARE_PORT}/de-DE`)
  const footer = page.getByRole('contentinfo')
  await expect(footer.getByRole('navigation').first().getByRole('link')).toHaveText([
    'Dokumentation',
    'GitHub',
    'Lizenz',
  ])
  await hydrated(page)
})

test('the keyboard choice overrides the system for the browser and the day image', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/en-US')
  const menu = page.getByRole('button', { name: /Color mode/ })
  await menu.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(menu).toHaveCSS('outline-style', 'solid')
  await menu.press('Enter')
  await page.getByRole('menuitemradio', { name: 'Dark' }).press('Enter')
  const color = page.locator('meta[name="theme-color"]')
  await expect(color).toHaveAttribute('content', '#a8b6fb')
  await page.reload()
  await expect(color).toHaveAttribute('content', '#a8b6fb')
  await expect(page.locator('img[src$="day-en-US-dark.png"]')).toBeVisible()
})

for (const locale of ['en-US', 'de-DE']) {
  for (const links of ['both', 'one', 'none']) {
    test(`@footer ${locale} legal links (${links})`, async ({ page }) => {
      const { origin, checkFooter } = footerFixture(page, locale, links)
      await page.setViewportSize({ width: locale === 'de-DE' ? 360 : 1440, height: 900 })
      await page.goto(`${origin}/${locale}`)
      await expect(page.getByRole('contentinfo')).toContainText('Inbox Agent')
      await checkFooter()
    })

    base(`@footer missing page in ${locale} legal links (${links})`, async ({ page }) => {
      const { german, origin, checkFooter } = footerFixture(page, locale, links)
      const response = await page.goto(`${origin}/${locale}/missing`)
      expect(response?.status()).toBe(404)
      await expect(page.locator('main h1')).toHaveText(
        german ? 'Diese Seite gibt es nicht' : 'This page does not exist',
      )
      await checkFooter()
    })
  }
}

function footerFixture(page: Page, locale: string, links: string) {
  const german = locale === 'de-DE'
  const release = page.getByRole('link', {
    name: german ? 'Versionshinweise für Inbox Agent v1.2.3' : 'Release notes for Inbox Agent v1.2.3',
  })
  const local = page.getByText(german ? 'Lokaler Build' : 'Local build', { exact: true })
  const checkFooter = async () => {
    await expect(page.locator('a[href="https://example.com/imprint"]')).toHaveCount(links === 'none' ? 0 : 1)
    await expect(page.locator('a[href="https://example.com/privacy"]')).toHaveCount(links === 'both' ? 1 : 0)
    if (process.env.E2E_RELEASE) {
      await expect(release).toHaveAttribute(
        'href',
        'https://github.com/ostendorf-cloud/inbox-agent/releases/tag/v1.2.3',
      )
      await expect(release.getByText('v1.2.3', { exact: true })).toBeVisible()
      await release.focus()
      await expect(release).toBeFocused()
    } else {
      await expect(local.and(page.locator('[aria-hidden=true]'))).toBeVisible()
      await expect(page.locator('a[href*="/releases/tag/"]')).toHaveCount(0)
    }
  }
  const port =
    links === 'both'
      ? process.env.E2E_LANDING_PORT
      : links === 'one'
        ? process.env.E2E_LANDING_NO_COPIES_PORT
        : process.env.E2E_LANDING_BARE_PORT
  const origin = `http://127.0.0.1:${port}`

  return { german, origin, checkFooter }
}
