// SPDX-License-Identifier: Elastic-2.0

import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test'

// The API answers on the address of the app.
export const apiOrigin = process.env.E2E_APP_ORIGIN!

export function signIn(context: BrowserContext) {
  return context.addCookies([
    { name: 'mock_session', value: '1', url: apiOrigin, httpOnly: true },
    { name: 'inbox_agent_csrf', value: 'token', url: apiOrigin },
  ])
}

/** Stands in for the page of the provider, which sends the browser back at once. */
export function provider(context: BrowserContext, suffix: '' | '/' = '') {
  return context.route('https://id.example.com/**', (route) =>
    route.fulfill({ status: 303, headers: { Location: `${apiOrigin}/account/return${suffix}` } }),
  )
}

// Every test starts from the same data, and fails on a console error or an error of the page. A
// violation of the Content-Security-Policy is a console error too.
export const test = base.extend<{ allowStatuses: number[] }>({
  // The session call of a person who is not signed in answers 401. That is the normal case.
  allowStatuses: [[401], { option: true }],
  page: async ({ page, request, allowStatuses }, use) => {
    await request.post(`${apiOrigin}/__mock/reset`)
    const problems: string[] = []
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      if (allowStatuses.some((status) => message.text().includes(`status of ${status}`))) return
      problems.push(message.text())
    })
    page.on('pageerror', (error) => problems.push(error.message))
    await use(page)
    expect(problems).toEqual([])
  },
})

export { expect }

/** The view has no finding of axe, in light and in dark. */
export async function expectAccessible(page: Page) {
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveClass(mode === 'dark' ? /dark/ : /^((?!dark).)*$/)
    // A color that is half way through a transition is no color to measure.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(result.violations, `axe findings in ${mode} mode`).toEqual([])
  }
}

/**
 * Doubles the text size. A switch grows over 150 ms while its thumb has the new size at once and sticks
 * out, so a width is only right after the transitions.
 */
export async function enlargeText(page: Page) {
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
}

/** The page does not scroll sideways. */
export async function expectNoSidewaysScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width)
}

/**
 * Counts the requests of one kind and holds back their answers until `release`. Ask for it after the
 * page has read what it needs.
 */
export async function hold(page: Page, method: string, url: string) {
  let count = 0
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback()
    count++
    await gate
    await route.fallback()
  })
  return { release, count: () => count }
}

/** Presses the focused button a second time while its request is under way. */
export async function expectBusy(page: Page, button: Locator, held: { count: () => number }) {
  await expect.poll(held.count).toBe(1)
  await expect(button).toHaveAttribute('aria-disabled', 'true')
  await expect(button).toBeFocused()
  await page.keyboard.press('Enter')
  await button.dispatchEvent('click')
  await expect(button).toBeFocused()
  expect(held.count()).toBe(1)
}

/** Every label lies inside its button, and every button fits the window and a finger. */
export async function expectLabelsFit(buttons: Locator) {
  const faults = await buttons.evaluateAll((all) =>
    all
      .filter((button) => {
        const box = button.getBoundingClientRect()
        const words = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
        while (words.nextNode()) {
          // Text for a screen reader stands in a box of one pixel.
          if (words.currentNode.parentElement!.clientWidth === 1) continue
          const range = document.createRange()
          range.selectNodeContents(words.currentNode)
          for (const line of range.getClientRects()) {
            if (line.left < box.left || line.right > box.right) return true
            if (line.top < box.top || line.bottom > box.bottom) return true
          }
        }
        return box.height < 44 || box.left < 0 || box.right > innerWidth
      })
      .map((button) => button.textContent),
  )
  expect(faults).toEqual([])
}
