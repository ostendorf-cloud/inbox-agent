// SPDX-License-Identifier: Elastic-2.0

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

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
        notes[0]![0].includes(prefix ? 'Versionshinweise für Inbox-Agent' : 'Release notes for Inbox-Agent'),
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

// Serve the generated files under a base path. Like static-server, remove marked
// anchors for missing settings and replace the same placeholders in Nuxt's config.
const browser = await chromium.launch()
try {
  for (const prefix of ['', 'de-DE/']) {
    for (const route of pages) {
      for (const keys of [['imprint', 'privacy'], ['imprint'], ['privacy'], []]) {
        const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'reduce' })
        const errors: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        page.on('console', (message) => {
          if (/hydration/i.test(message.text())) errors.push(message.text())
        })
        await page.route('**/*', async (request) => {
          const url = new URL(request.request().url())
          if (url.origin !== 'https://docs.test' || !url.pathname.startsWith('/__ss_base__/'))
            return request.abort()
          const file = url.pathname.slice('/__ss_base__/'.length)
          if (!request.request().isNavigationRequest()) {
            return request.fulfill({ path: `${root}/${file}` })
          }
          let body = await readFile(`${root}/${prefix}${route}/index.html`, 'utf8')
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
        await page.goto(`https://docs.test/__ss_base__/${prefix}${route}`)
        await page.waitForFunction('window.useNuxtApp?.().isHydrating === false')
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
