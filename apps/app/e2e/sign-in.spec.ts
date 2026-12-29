// SPDX-License-Identifier: Elastic-2.0

import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import {
  apiOrigin,
  expect,
  expectAccessible,
  expectNoSidewaysScroll,
  provider,
  signIn,
  test,
} from './fixtures.ts'
import { code } from './mock-accounts.ts'

const accounts = (request: APIRequestContext, change: Record<string, unknown>) =>
  request.post(`${apiOrigin}/__mock/accounts`, { data: change })

const words = {
  'en-US': {
    title: 'Sign in',
    via: 'Sign in with Example ID',
    imprint: /Imprint/,
    refused: 'the address is not allowed here',
    failed: 'The provider could not sign you in.',
    stale: 'This request expired.',
    complete: 'Finish sign-in',
    otp: 'Authenticator code',
    retry: 'Try again',
    delete: 'Delete account',
    warning: 'deletes your account, mailbox connections',
    download: 'Download account data',
  },
  'de-DE': {
    title: 'Anmelden',
    via: 'Anmelden mit Example ID',
    imprint: /Impressum/,
    refused: 'die Adresse ist hier nicht erlaubt',
    failed: 'Der Anbieter konnte dich nicht anmelden.',
    stale: 'Die Anfrage ist abgelaufen.',
    complete: 'Anmeldung abschließen',
    otp: 'Code aus der App',
    retry: 'Erneut versuchen',
    delete: 'Konto löschen',
    warning: 'löscht dein Konto, Postfachverbindungen',
    download: 'Kontodaten herunterladen',
  },
} as const

async function viaProvider(page: Page, locale: keyof typeof words) {
  const t = words[locale]
  await page.getByRole('button', { name: t.via }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** The result line of the account view. The page also announces its title. */
const accountStatus = (page: Page) =>
  page.getByRole('region', { name: /^(Account|Konto)$/ }).getByRole('status')

async function enterCode(page: Page, label: string) {
  await page.getByRole('textbox', { name: label }).first().click()
  await page.keyboard.type(code)
}

/** Opens the settings with the shared account view. */
async function settings(page: Page, context: BrowserContext) {
  await signIn(context)
  await page.goto('/en-US/settings')
  await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible()
  return page.getByRole('region', { name: 'Account', exact: true })
}

for (const locale of ['en-US', 'de-DE'] as const) {
  const t = words[locale]

  test(`the provider signs in and leads to the wanted page, in ${locale}`, async ({ page, context }) => {
    let redemptions = 0
    page.on('request', (request) => {
      if (request.url().endsWith('/oidc/results')) redemptions++
    })
    await provider(context, locale === 'de-DE' ? '/' : '')
    await page.goto(`/${locale}/rules`)
    await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in\\?return_to=`))
    await expect(page.getByRole('button', { name: /^(Language|Sprache):/ })).toHaveCount(1)
    await expect(page).toHaveTitle(/Inbox Agent/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title)
    await expect(page.getByRole('link', { name: t.imprint })).toHaveAttribute(
      'href',
      'https://example.com/imprint',
    )
    await expect(page.getByRole('button', { name: t.via })).toBeVisible()
    await expectAccessible(page)
    await viaProvider(page, locale)
    await expect(page).toHaveURL(new RegExp(`/${locale}/rules$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(locale === 'de-DE' ? 'Regeln' : 'Rules')
    expect(context.pages()).toHaveLength(1)
    await page.goto('/account/return/')
    await expect(page).toHaveURL(new RegExp(`/${locale}/days/`))
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(redemptions).toBe(1)
  })

  test(`reset is optional in ${locale}`, async ({ page, request }) => {
    const reset = page.getByRole('button', {
      name: locale === 'de-DE' ? 'Passwort vergessen?' : 'Forgot password?',
    })
    await page.goto('/' + locale + '/sign-in')
    await expect(page.locator('input[type=password]')).toBeVisible()
    await expect(reset).toHaveCount(0)
    await accounts(request, { reset: true })
    await page.reload()
    await expect(reset).toBeVisible()
  })

  test.describe(`refused in ${locale}`, () => {
    test.use({ allowStatuses: [401, 403, 410, 502] })

    for (const [answer, text] of [
      ['refused', t.refused],
      ['failed', t.failed],
    ] as const) {
      test(`the provider ${answer}`, async ({ page, context, request }) => {
        await provider(context)
        await accounts(request, { provider: answer })
        await page.goto(`/${locale}/sign-in`)
        await viaProvider(page, locale)
        await expect(page).toHaveURL(/\/account\/return$/)
        await expect(accountStatus(page)).toContainText(text)
        await expectAccessible(page)
        await page.getByRole('button', { name: t.retry, exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in$`))
      })
    }

    test('an attempt that the server no longer knows', async ({ page, context, request }) => {
      await context.route('https://id.example.com/**', async (route) => {
        await request.post(`${apiOrigin}/__mock/reset`)
        await route.fulfill({ status: 303, headers: { Location: `${apiOrigin}/account/return` } })
      })
      await page.goto(`/${locale}/sign-in`)
      await viaProvider(page, locale)
      await expect(accountStatus(page)).toContainText(t.stale)
    })
  })

  test(`the second factor follows the provider, in ${locale}`, async ({ page, context, request }) => {
    await provider(context)
    await accounts(request, { totp: true })
    await page.goto(`/${locale}/rules`)
    await viaProvider(page, locale)
    await expect(page.getByRole('heading', { name: t.complete })).toBeVisible()
    await expectAccessible(page)
    await enterCode(page, t.otp)
    await page.getByRole('button', { name: t.complete }).click()
    await expect(page).toHaveURL(new RegExp(`/${locale}/rules$`))
  })

  test(`deleting the account asks for a proof, in ${locale}`, async ({ page, context }) => {
    await provider(context)
    await signIn(context)
    await page.goto(`/${locale}/settings`)
    await page.getByRole('button', { name: t.delete }).click()
    const dialog = page.getByRole('dialog', { name: t.delete })
    await expect(dialog).toContainText(t.warning)
    await expect(dialog.getByRole('button', { name: 'Example ID' })).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Example ID' }).click()
    // The browser comes back from the provider, and the deletion waits for one more click.
    await expect(page).toHaveURL(/\/account\/return$/)
    await page.getByRole('dialog', { name: t.delete }).getByRole('button', { name: t.delete }).click()
    await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in`))
    await page.goto(`/${locale}/rules`)
    await expect(page).toHaveURL(/sign-in/)
  })

  test(`the account data downloads as a file, in ${locale}`, async ({ page, context }) => {
    await signIn(context)
    await page.goto(`/${locale}/settings?tab=data`)
    const waiting = page.waitForEvent('download')
    await page.getByRole('link', { name: t.download }).click()
    expect((await waiting).suggestedFilename()).toBe('inbox-agent-account.json')
  })
}

for (const suffix of ['', '/']) {
  test('missing provider handoff at /account/return' + suffix, async ({ page }) => {
    let results = 0
    page.on('request', (request) => {
      if (request.url().endsWith('/oidc/results')) results++
    })
    await page.goto('/account/return' + suffix)
    await expect(page).toHaveURL(/\/en-US\/sign-in$/)
    await expect(page.locator('input[type=password]')).toBeVisible()
    expect(results).toBe(0)
  })
}

test('the language of the old cookie moves to the storage', async ({ page, context }) => {
  await context.addCookies([{ name: 'inbox-agent_locale', value: 'de-DE', url: apiOrigin }])
  await page.goto('/')
  await expect(page).toHaveURL(/\/de-DE\/sign-in$/)
  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain('inbox-agent_locale')
  await page.goto('/')
  await expect(page).toHaveURL(/\/de-DE\/sign-in$/)
})

test('the keyboard reaches the provider', async ({ page, context }) => {
  await provider(context)
  await page.goto('/en-US/sign-in')
  const button = page.getByRole('button', { name: words['en-US'].via })
  await expect(button).toBeEnabled()
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/en-US\/days\//)
})

test('a name and a picture show in the menu and stay removed', async ({ page, context }) => {
  const account = await settings(page, context)
  await expectAccessible(page)
  await account.getByRole('textbox', { name: 'Display name' }).fill('Robin Example')
  await account.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByRole('button', { name: /Open your menu Robin Example/ })).toBeVisible()
  // A picture of 1 by 1 pixel.
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await account
    .locator('input[type=file]')
    .setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await account.getByRole('button', { name: 'Save picture' }).click()
  await expect(account.getByRole('button', { name: 'Remove picture' })).toBeVisible()
  await expect(page.locator('[data-slot=sidebar] img')).toHaveAttribute(
    'src',
    /\/auth\/v1\/accounts\/.*\/pictures\//,
  )
  await account.getByRole('button', { name: 'Remove picture' }).click()
  await expect(page.locator('[data-slot=sidebar] img')).toHaveCount(0)
  await account.getByRole('button', { name: 'Clear name' }).click()
  await expect(page.getByRole('button', { name: /Open your menu alex@example.com/ })).toBeVisible()
})

test('an API key shows once and can be revoked', async ({ page, context }) => {
  const account = await settings(page, context)
  await account.getByRole('button', { name: 'Create API key' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Key name' }).fill('Calendar')
  await dialog.getByRole('textbox', { name: 'Scope: read or write' }).fill('read')
  await dialog.getByRole('button', { name: 'Create API key' }).click()
  await expect(page.getByRole('dialog')).toContainText(`ia_${'k'.repeat(43)}`)
  await expectAccessible(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
  await page.reload()
  await expect(account.getByText(/Calendar · read/)).toBeVisible()
  await expect(page.getByText('kkkk')).toHaveCount(0)
  await account.getByRole('button', { name: /Revoke key/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke key' }).click()
  await expect(account.getByText(/You have none yet/).first()).toBeVisible()
})

test.describe('changes that need a proof', () => {
  test.use({ allowStatuses: [401, 403] })

  test('a first password through the provider, then a sign-in with it', async ({
    page,
    context,
    request,
  }) => {
    await provider(context)
    await accounts(request, { stale: true })
    const account = await settings(page, context)
    await account.getByRole('button', { name: 'Change password' }).click()
    const dialog = page.getByRole('dialog', { name: 'Change password' })
    await dialog.getByRole('textbox', { name: /New password/ }).fill('a long enough passphrase')
    await dialog.getByRole('button', { name: 'Change password' }).click()
    await expect(dialog).toContainText('Verify your identity again.')
    await expect(dialog.getByRole('textbox', { name: /New password/ })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Example ID' }).click()
    await expect(page).toHaveURL(/\/account\/return$/)
    const resumed = page.getByRole('dialog', { name: 'Change password' })
    await resumed.getByRole('textbox', { name: /New password/ }).fill('a long enough passphrase')
    await resumed.getByRole('button', { name: 'Change password' }).click()
    await expect(page).toHaveURL(/\/en-US\/sign-in/)

    const form = page.getByRole('main')
    await form.getByRole('textbox', { name: 'Email' }).fill('alex@example.com')
    await form.getByLabel('Password', { exact: true }).fill('another passphrase')
    await form.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(form).toContainText('That did not match.')
    await form.getByLabel('Password', { exact: true }).fill('a long enough passphrase')
    await form.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(/\/en-US\/(settings|days\/.*)$/)
  })

  test('an authenticator app and its recovery codes', async ({ page, context }) => {
    const account = await settings(page, context)
    await account.getByRole('button', { name: 'Set up authenticator' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Set up authenticator' }).click()
    await expect(page.getByRole('dialog')).toContainText('otpauth://totp/')
    await expectAccessible(page)
    await enterCode(page, 'Authenticator code')
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm authenticator' }).click()
    await expect(page.getByRole('dialog')).toContainText('abcde-23456-789ab-cdef0')
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
    await expect(account).toContainText('Unused recovery codes 10')
  })

  test('a second identity is linked and unlinked', async ({ page, context }) => {
    await provider(context)
    const account = await settings(page, context)
    // Both pages show the new identity. Only the destination may open the unlink dialog.
    const session = Promise.withResolvers<undefined>()
    await page.route(
      '**/v1/me',
      async (route) => {
        await session.promise
        await route.continue()
      },
      { times: 1 },
    )
    const returning = page.waitForRequest('**/v1/me')
    await account.getByRole('button', { name: 'Link provider' }).click()
    await returning
    await expect(page).toHaveURL(/\/account\/return$/)
    await expect(account).toBeHidden()
    session.resolve(undefined)
    await expect(page).toHaveURL(/\/en-US\/settings$/)
    await expect(account.getByText('second@example.com').first()).toBeVisible()
    await account.getByRole('button', { name: /Unlink provider.*second@example.com/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Unlink provider' }).click()
    await expect(account.getByText('second@example.com')).toHaveCount(0)
  })
})

test('a passkey is added and signs in', async ({ page, context, request }) => {
  await accounts(request, { passkeys: true })
  const devtools = await context.newCDPSession(page)
  await devtools.send('WebAuthn.enable')
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  // A passkey belongs to a name, never to an address of numbers.
  const local = apiOrigin.replace('127.0.0.1', 'localhost')
  await context.addCookies([
    { name: 'mock_session', value: '1', url: local },
    { name: 'inbox_agent_csrf', value: 'token', url: local },
  ])
  await page.goto(`${local}/en-US/settings`)
  const account = page.getByRole('region', { name: 'Account', exact: true })
  await account.getByRole('button', { name: 'Add passkey' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add passkey' }).click()
  await expect(account.getByRole('button', { name: /Remove passkey/ })).toBeVisible()
  await page.getByRole('button', { name: /Open your menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/en-US\/sign-in$/)
  await page.getByRole('button', { name: 'Use passkey' }).click()

  await expect(page).toHaveURL(/\/en-US\/days\//)
})

test('sign out ends the session and forgets the data', async ({ page, context }) => {
  await settings(page, context)
  await page.getByRole('button', { name: /Open your menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/en-US\/sign-in$/)
  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain('mock_session')
  await page.goBack()
  await expect(page).toHaveURL(/sign-in/)
})

test('the account view fits a phone', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await settings(page, context)
  await expectNoSidewaysScroll(page)
})

for (const kind of ['oidc', 'unknown']) {
  test('the neutral provider key for ' + kind, async ({ page }) => {
    await page.route('**/auth/v1/sign-in-methods', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      json.providers[0].kind = kind
      await route.fulfill({ response, json })
    })
    await page.goto('/en-US/sign-in')
    await expect(
      page.getByRole('button', { name: words['en-US'].via }).locator('.lucide-key-round'),
    ).toBeVisible()
  })
}

test('returning to settings preserves drafts and one-time keys', async ({ page, context, request }) => {
  await request.post(apiOrigin + '/__mock/smtp')
  const account = await settings(page, context)
  const name = account.getByRole('textbox', { name: 'Display name' })
  const revisit = async () => {
    const read = page.waitForResponse((r) => r.url().endsWith('/accounts/current/deletion'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await read
  }
  await name.fill('Draft')
  await revisit()
  await expect(name).toHaveValue('Draft')
  await page.route('**/accounts/current/deletion', (route) => route.fulfill({ json: {} }), { times: 1 })
  await revisit()
  const error = page.getByText('The request failed', { exact: false })
  await expect(error).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(error).toBeHidden()
  await expect(name).toHaveValue('Draft')
  await account.getByRole('button', { name: 'Create API key' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Key name' }).fill('Calendar')
  await dialog.getByRole('textbox', { name: 'Scope: read or write' }).fill('read')
  const refresh = page.waitForResponse((r) => r.url().endsWith('/accounts/current/deletion'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await dialog.getByRole('button', { name: 'Create API key' }).click()
  const key = 'ia_' + 'k'.repeat(43)
  await expect(dialog).toContainText(key)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(dialog).toContainText(key)
  await dialog.getByRole('button', { name: 'Close' }).last().click()
  await refresh
})

test('cancel and back close deletion without a request', async ({ page, context }) => {
  await signIn(context)
  await page.goto('/en-US/settings?tab=data')
  await page.getByRole('link', { name: 'General', exact: true }).click()
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/deletion')) writes.push(r.method())
  })
  const open = page.getByRole('button', { name: 'Delete account' })
  const dialog = page.getByRole('dialog')
  await open.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await open.click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toBeHidden()
  expect(writes).toEqual([])
})
