// SPDX-License-Identifier: Elastic-2.0

import { fileURLToPath } from 'node:url'
import type { Locator, Page, TestInfo } from '@playwright/test'
import {
  checkAccountPlacement,
  checkLayout,
  checkLayoutCoverage,
} from '@ostendorf-cloud/ui/scripts/layout.mjs'
import { today } from './data.ts'
import { apiOrigin, expect, provider, signIn, test } from './fixtures.ts'

interface Case {
  /** The page file below `app/pages`. */
  file: string
  url: string
  /** The widest frame of the page in pixels. */
  limit: number
  /** A page before the sign-in. */
  open?: true
  /** What the mock API holds besides its usual data. */
  mocks?: string[]
  accounts?: Record<string, unknown>
  /** Steps that bring a visit to the state to measure. */
  arrive?: (page: Page) => Promise<void>
  /** Shows once the data of the page is there. */
  ready: (main: Locator) => Locator
}

const settings = (tab: string, ready: Case['ready']): Case => ({
  file: 'settings.vue',
  url: `/en-US/settings?tab=${tab}`,
  limit: 880,
  mocks: ['push', 'other-browser'],
  ready,
})

// The only list of measured pages. The coverage, the tabs and the measurements all read it.
const cases: Case[] = [
  {
    file: 'days/[date].vue',
    url: `/en-US/days/${today()}`,
    limit: 1280,
    mocks: ['github', 'filed', 'suggest'],
    ready: (main) => main.getByRole('link', { name: 'Invoice 42' }),
  },
  {
    file: 'messages/[id].vue',
    url: '/en-US/messages/',
    limit: 1280,
    arrive: async (page) => {
      await page.goto(`/en-US/days/${today()}`)
      await page.getByRole('link', { name: 'Invoice 42' }).click()
    },
    ready: (main) => main.getByRole('combobox'),
  },
  {
    file: 'mailboxes.vue',
    url: '/en-US/mailboxes',
    limit: 1280,
    mocks: ['two-mailboxes'],
    ready: (main) => main.getByRole('heading', { level: 2, name: 'Private' }),
  },
  {
    file: 'rules.vue',
    url: '/en-US/rules',
    limit: 1280,
    mocks: ['held', 'suggest'],
    ready: (main) => main.getByRole('list', { name: 'At once, when a mail arrives' }),
  },
  {
    file: 'cleanup.vue',
    url: '/en-US/cleanup',
    limit: 1280,
    ready: (main) => main.getByRole('heading', { level: 1, name: 'Clean up' }),
  },
  {
    file: 'services.vue',
    url: '/en-US/services',
    limit: 1280,
    ready: (main) => main.getByRole('heading', { level: 3, name: 'Example Research' }),
  },
  settings('general', (main) => main.getByRole('button', { name: 'Remove Safari, iPhone' })),
  settings('mail', (main) => main.getByRole('combobox', { name: 'Time zone' })),
  settings('ai', (main) => main.getByRole('switch', { name: 'AI in use', checked: true })),
  {
    file: 'account/index.vue',
    url: '/en-US/account',
    limit: 880,
    accounts: { passkeys: true },
    ready: (main) => main.getByRole('button', { name: /^Linked sign-ins Example ID/ }),
  },
  {
    file: 'sign-in.vue',
    url: '/en-US/sign-in',
    limit: 1280,
    open: true,
    accounts: { reset: true, passkeys: true },
    ready: (main) => main.getByRole('button', { name: 'Sign in with Example ID' }),
  },
  {
    file: 'account/return.vue',
    url: '/account/return',
    limit: 1280,
    open: true,
    accounts: { provider: 'refused' },
    // Without a handoff the page leads to the sign-in, so each visit starts one.
    arrive: async (page) => {
      await page.getByRole('button', { name: 'Sign in with Example ID' }).click()
    },
    ready: (main) => main.getByText('the address is not allowed here'),
  },
  {
    file: 'account/verify.vue',
    url: '/account/verify#' + 'v'.repeat(43),
    limit: 1280,
    open: true,
    accounts: { verification: true },
    ready: (main) => main.getByRole('button', { name: 'Verify email address' }),
  },
  {
    file: 'account/delete.vue',
    url: '/account/delete#' + 'd'.repeat(43),
    limit: 1280,
    open: true,
    accounts: { pending: true },
    ready: (main) => main.getByRole('button', { name: 'Delete account for good' }),
  },
]

const pages = fileURLToPath(new URL('../app/pages', import.meta.url))
const exceptions = { 'index.vue': 'It only leads to the day of today, which is measured.' }
const pathOf = (url: string) => new URL(url, apiOrigin).pathname
const coverage = (measured: Case[], reasons: Record<string, string> = exceptions) =>
  checkLayoutCoverage(
    pages,
    measured.map(({ url }) => url),
    { routes: Object.fromEntries(cases.map(({ file, url }) => [file, pathOf(url)])), exceptions: reasons },
  )
const tabsOf = (measured: Case[]) =>
  measured.flatMap(({ url }) => new URL(url, apiOrigin).searchParams.get('tab') ?? [])

test.describe('the inventory of measured pages', () => {
  test('holds every page file', () => {
    expect(() => coverage(cases)).not.toThrow()
  })

  test('refuses a page without a measurement and an exception without a reason', () => {
    for (const { file, url } of cases.filter((entry) => entry.file !== 'settings.vue'))
      expect(() => coverage(cases.filter((entry) => entry.url !== url))).toThrow(file)
    expect(() => coverage(cases, {})).toThrow('index.vue')
    expect(() => coverage(cases, { 'index.vue': ' ' })).toThrow('Missing layout exception reason')
  })

  test('holds every tab of the settings', async ({ page, context, request }) => {
    await signIn(context)
    await request.post(`${apiOrigin}/__mock/push`)
    await page.goto('/en-US/settings')
    const links = page.getByRole('main').getByRole('navigation').getByRole('link')
    await expect(links.first()).toBeVisible()
    const shown = await links.evaluateAll((all) =>
      all.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('tab')),
    )
    // The coverage ignores the query, so a missing tab shows only here.
    expect(tabsOf(cases)).toEqual(shown)
    expect(tabsOf(cases.filter(({ url }) => !url.endsWith('tab=ai')))).not.toEqual(shown)
  })

  test('the start page leads to the measured day', async ({ page, context }) => {
    await signIn(context)
    await page.goto('/en-US')
    await expect(page).toHaveURL(`/en-US/days/${today()}`)
    await expect(page.getByRole('main').getByRole('link', { name: 'Invoice 42' })).toBeVisible()
  })
})

/** The measured state: the page of this case with its data, and its tab. */
async function open(page: Page, entry: Case) {
  await entry.arrive?.(page)
  const expected = new URL(entry.url, apiOrigin)
  await expect(page).toHaveURL((url) => url.pathname.startsWith(expected.pathname))
  const main = page.getByRole('main')
  await expect(entry.ready(main)).toBeVisible()
  const tab = expected.searchParams.get('tab')
  if (tab)
    await expect(main.getByRole('navigation').locator('[aria-current=page]')).toHaveAttribute(
      'href',
      new RegExp(`tab=${tab}$`),
    )
}

/** Visits each page again that has a finding, at its width and in its theme, and keeps a picture. */
async function picture(page: Page, entry: Case, message: string, info: TestInfo) {
  const found = new Set(
    Array.from(message.matchAll(/ (\d+)px (light|dark) /g), ([, width, theme]) => `${width} ${theme}`),
  )
  for (const state of found) {
    const [width, theme] = state.split(' ') as [string, 'light' | 'dark']
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.setViewportSize({ width: Number(width), height: 900 })
    await page.goto(entry.url)
    await open(page, entry)
    await page.screenshot({ path: info.outputPath(`${width}-${theme}.png`), fullPage: true })
  }
}

/**
 * The frames keep their limit and stand in the middle of the space beside the navigation. Each finding
 * starts with its width and theme like those of `checkLayout`, so `picture` finds them.
 */
async function checkFrames(page: Page, entry: Case) {
  const faults: string[] = []
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 })
      const fault = (text: string) => faults.push(`${entry.url} ${width}px ${theme} ${text}`)
      const boxes = await page
        .locator('main [data-layout-frame]:not(main [data-layout-frame] *)')
        .evaluateAll((frames) =>
          frames.map((frame) => {
            const main = frame.closest('main')!
            const css = getComputedStyle(main)
            const area = main.getBoundingClientRect()
            const box = frame.getBoundingClientRect()
            return {
              width: box.width,
              before: box.left - area.left - parseFloat(css.paddingLeft),
              after: area.right - parseFloat(css.paddingRight) - box.right,
            }
          }),
        )
      if (!boxes.length) fault('has no frame')
      for (const box of boxes) {
        if (box.width > entry.limit + 1) fault(`frame ${box.width}px exceeds ${entry.limit}px`)
        if (Math.abs(box.before - box.after) > 1)
          fault(`frame is off the middle: ${box.before}px before, ${box.after}px after`)
      }
    }
  }
  if (faults.length) throw new Error(faults.join('\n'))
}

/** Account controls stand only on Your account. Their place does not depend on the theme. */
async function checkPlacement(page: Page, entry: Case) {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await checkAccountPlacement(page).catch((reason: Error) => {
    throw new Error(`${entry.url} 1280px light ${reason.message}`)
  })
}

test.describe('the layout', () => {
  test.use({ allowStatuses: [401, 403] })
  // Each page loads twice and is measured at eight sizes.
  test.describe.configure({ timeout: 90_000 })
  for (const entry of cases) {
    test(`of ${entry.file} at ${entry.url.split('#')[0]}`, async ({ page, context, request }, info) => {
      if (entry.open) await provider(context)
      else await signIn(context)
      for (const mock of entry.mocks ?? []) await request.post(`${apiOrigin}/__mock/${mock}`)
      if (entry.accounts) await request.post(`${apiOrigin}/__mock/accounts`, { data: entry.accounts })
      try {
        await checkLayout(page, [entry.url], () => open(page, entry))
        await checkFrames(page, entry)
        if (!entry.open) await checkPlacement(page, entry)
      } catch (error) {
        // A picture that fails must not hide the finding.
        await picture(page, entry, String(error), info).catch((reason) => console.warn(reason))
        throw error
      }
    })
  }

  test('of Your account keeps its parts inside their panels', async ({ page, context, request }) => {
    await signIn(context)
    await request.post(`${apiOrigin}/__mock/accounts`, { data: { passkeys: true } })
    await page.goto('/en-US/account')
    // One row per panel. The button of the profile has its own test.
    const triggers = page.getByRole('main').getByRole('listitem').getByRole('button')
    await expect(triggers.first()).toBeVisible()
    const second = page.getByRole('main').getByRole('switch', { name: 'Second factor' })
    await expect(triggers.or(second)).toHaveCount(7)
    for (const trigger of await triggers.or(second).all()) {
      await trigger.click()
      const panel = page.getByRole('dialog')
      await expect(panel).toBeVisible()
      await checkAccountPlacement(page)
      expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
    }
  })
})
