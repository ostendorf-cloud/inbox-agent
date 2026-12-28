// SPDX-License-Identifier: Elastic-2.0

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect, type Page } from '@playwright/test'

const release = Boolean(process.env.E2E_RELEASE)
const root = release ? '.tmp/footer/.output/public' : '.output/public'
const pages = ['getting-started/run-inbox-agent']
if (release) pages.push('footer')

for (const prefix of ['', 'de-DE/']) {
  for (const page of pages) {
    const path = `${root}/${prefix}${page}/index.html`
    const html = await readFile(path, 'utf8')
    const footers = html.match(/<footer\b[^>]*>.*?<\/footer>/gs) ?? []
    assert.equal(footers.length, 1, path)
    const footer = footers[0]!
    assert.match(footer, /duxt<\/span>.*?v\d+\.\d+\.\d+/s)
    assert.ok(footer.includes(`href="/__ss_base__/${prefix.replace('/', '')}"`))
    const links = [...footer.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>.*?<\/a>/gs)]
    const notes = links.filter(([, href]) => href?.includes('/releases/tag/'))
    if (release) {
      assert.equal(notes.length, 1)
      assert.equal(notes[0]![1], 'https://github.com/ostendorf-cloud/inbox-agent/releases/tag/v1.2.3')
      assert.match(notes[0]![0], />v1\.2\.3<\/span>/)
      assert.ok(
        notes[0]![0].includes(prefix ? 'Versionshinweise für Inbox Agent' : 'Release notes for Inbox Agent'),
      )
    } else {
      assert.equal(notes.length, 0)
      const local = prefix ? 'Lokaler Build' : 'Local build'
      assert.equal(footer.split(`aria-hidden="true">${local}</span>`).length, 2)
      assert.ok(links.every(([anchor]) => !anchor.includes(local)))
    }
    for (const key of ['imprint', 'privacy']) {
      const url = `https://__ss_${key}_url__.invalid`
      const legal = links.filter(([, href]) => href === url)
      assert.equal(legal.length, 1)
      assert.ok(legal[0]![0].includes(`data-ss-any="${url}"`))
    }
  }
}

const base = '/__ss_base__/'
const origin = 'https://docs.test'
const start = 'getting-started/run-inbox-agent'
const helm = 'getting-started/install-with-helm'

async function checkNavigation(prefixed: boolean) {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  await serve(page, [])
  const suffix = prefixed ? '?source=test#example' : ''
  await page.goto(origin + base + (prefixed ? 'en-US/' : '') + start + suffix)
  await expect(page).toHaveURL(origin + base + start + suffix)
  await hydrated(page)
  const loads: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(request.url())
  })

  async function checkPage(german: boolean, onHelm = false) {
    const prefix = base + (german ? 'de-DE/' : '')
    const title = german ? 'Inbox Agent starten' : 'Run Inbox Agent'
    const install = german ? 'Inbox Agent mit Helm installieren' : 'Install Inbox Agent with Helm'
    const section = german ? 'Erste Schritte' : 'Getting started'
    await expect(page).toHaveURL(origin + prefix + (onHelm ? helm : start) + suffix)
    for (const locale of ['en-US', 'de-DE']) {
      const alternate = page.locator(`head link[hreflang="${locale}"]`)
      const path = base + (locale === 'de-DE' ? 'de-DE/' : '') + (onHelm ? helm : start)
      await expect(alternate).toHaveAttribute('href', 'https://__ss_origin__.invalid' + path)
    }
    const sidebar = page.locator('[data-duxt-sidebar]')
    const breadcrumb = page.locator('[data-slot=breadcrumb]')
    await expect(sidebar.getByText(section, { exact: true })).toBeVisible()
    // Duxt omits the section crumb when it leads to the current page.
    if (onHelm) await expect(breadcrumb.getByText(section, { exact: true })).toBeVisible()
    for (const region of [sidebar, breadcrumb]) {
      await expect(region.getByText(onHelm ? install : title, { exact: true })).toBeVisible()
    }
    const navigation = page.getByRole('navigation', { name: german ? 'Seitennavigation' : 'Page navigation' })
    const link = navigation.getByRole('link', { name: onHelm ? title : install })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', prefix + (onHelm ? start : helm))
    return link
  }

  async function switchTo(german: boolean, onHelm = false) {
    await page.getByRole('button', { name: german ? 'Change language' : 'Sprache wechseln' }).click()
    await page.getByRole('menuitem', { name: german ? 'Deutsch' : 'English' }).click()
    const link = await checkPage(german, onHelm)
    assert.deepEqual(loads, [])
    return link
  }

  await checkPage(false)
  await switchTo(true)
  if (prefixed) {
    await page.evaluate(`window.useNuxtApp().$router.push('/en-US/${start}${suffix}')`)
    await checkPage(false)
    assert.deepEqual(loads, [])
  } else {
    const next = await switchTo(false)
    await next.click()
    await checkPage(false, true)
    await switchTo(true, true)
  }
  await page.close()
}

// Serve the generated files under a base path. Like static-server, remove marked
// anchors for missing settings and replace the same placeholders in Nuxt's config.
async function serve(page: Page, keys: string[]) {
  await page.route('**/*', async (request) => {
    const url = new URL(request.request().url())
    if (url.origin !== origin || !url.pathname.startsWith(base)) return request.abort()
    const file = url.pathname.slice(base.length)
    if (!request.request().isNavigationRequest()) {
      return request.fulfill({ path: `${root}/${file}` })
    }
    let body = await readFile(`${root}/${file.replace(/\/$/, '')}/index.html`, 'utf8')
    for (const key of ['imprint', 'privacy']) {
      const placeholder = `https://__ss_${key}_url__.invalid`
      if (!keys.includes(key)) {
        body = body.replace(/<a\b[^>]*>.*?<\/a>/gs, (link) =>
          link.includes(`data-ss-any="${placeholder}"`) ? '' : link,
        )
      }
      body = body.replaceAll(placeholder, keys.includes(key) ? `https://example.org/${key}` : '')
    }
    return request.fulfill({ contentType: 'text/html', body })
  })
}

function hydrated(page: Page) {
  return page.waitForFunction('window.useNuxtApp?.().isHydrating === false')
}

const browser = await chromium.launch()
try {
  if (!release) {
    await checkNavigation(false)
    await checkNavigation(true)
    for (const entry of ['en-US', 'en-US/']) {
      const page = await browser.newPage()
      await serve(page, [])
      await page.goto(origin + base + entry)
      await expect(page).toHaveURL(origin + base + start)
      await page.close()
    }
  }
  for (const prefix of ['', 'de-DE/']) {
    for (const route of pages) {
      for (const keys of [['imprint', 'privacy'], ['imprint'], ['privacy'], []]) {
        const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'reduce' })
        const errors: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        page.on('console', (message) => {
          if (/hydration/i.test(message.text())) errors.push(message.text())
        })
        await serve(page, keys)
        await page.goto(origin + base + prefix + route)
        await hydrated(page)
        const footer = page.locator('footer')
        const version = release ? 'v1.2.3' : prefix ? 'Lokaler Build' : 'Local build'
        await expect(
          footer
            .locator('[aria-hidden=true]')
            .and(footer.getByText(version, { exact: true }))
            .filter({ visible: true }),
        ).toHaveCount(1)
        for (const key of ['imprint', 'privacy']) {
          await expect(footer.locator(`a[href="https://example.org/${key}"]`)).toHaveCount(
            keys.includes(key) ? 1 : 0,
          )
        }
        await expect(footer.locator('a')).toHaveCount(2 + keys.length + Number(release))
        if (!prefix && keys.length === 2 && route === pages[0]) {
          assert.match(
            await page.locator('body').evaluate((body) => getComputedStyle(body).fontFamily),
            /^-apple-system/,
          )
          await page.getByRole('button', { name: 'Switch to dark theme' }).click()
          await page.waitForFunction(() => localStorage.getItem('nuxt-color-mode') === 'dark')
          await page.reload()
          await expect(page.locator('html')).toHaveClass(/\bdark\b/)
        }
        assert.deepEqual(errors, [])
        await page.close()
      }
    }
  }
} finally {
  await browser.close()
}
