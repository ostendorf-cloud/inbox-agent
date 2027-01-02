// SPDX-License-Identifier: Elastic-2.0

import {
  apiOrigin,
  enlargeText,
  expect,
  expectAccessible,
  expectBusy,
  expectLabelsFit,
  expectNoSidewaysScroll,
  hold,
  provider,
  signIn,
  test,
} from './fixtures.ts'

test.describe('signed in', () => {
  test.beforeEach(async ({ context }) => {
    await signIn(context)
  })

  for (const archiveFirst of [true, false]) {
    test(`independent folder edits survive two tabs (archive first: ${archiveFirst})`, async ({
      page,
      context,
    }) => {
      const other = await context.newPage()
      for (const tab of [page, other]) {
        await tab.goto('/en-US/mailboxes')
        await tab.getByRole('button', { name: 'Choose folders Private' }).click()
        await expect(tab.getByRole('combobox', { name: 'Archive folder' })).toHaveValue('Archive')
      }
      await page.getByRole('combobox', { name: 'Archive folder' }).selectOption('')
      await other.getByRole('checkbox', { name: archiveFirst ? 'Travel' : 'Invoices' }).click()
      const proposals = archiveFirst ? ['Invoices', 'Travel'] : []
      for (const tab of archiveFirst ? [page, other] : [other, page]) {
        const patch = tab.waitForRequest(
          (request) => request.method() === 'PATCH' && request.url().includes('/v1/mailboxes/'),
        )
        await tab.getByRole('button', { name: 'Save folders' }).click()
        await expect(tab.getByRole('dialog')).toBeHidden()
        expect
          .soft((await patch).postDataJSON())
          .toEqual(tab === page ? { archive_folder: '' } : { proposal_folders: proposals })
      }
      await page.reload()
      await page.getByRole('button', { name: 'Choose folders Private' }).click()
      await expect(page.getByRole('combobox', { name: 'Archive folder' })).toHaveValue('')
      await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(proposals.length)
      if (archiveFirst) {
        const invoices = page.getByRole('checkbox', { name: 'Invoices' })
        await invoices.click()
        await invoices.click()
        const writes: string[] = []
        page.on('request', (request) => {
          if (request.method() === 'PATCH') writes.push(request.url())
        })
        await page.getByRole('button', { name: 'Save folders' }).click()
        await expect(page.getByRole('dialog')).toBeHidden()
        expect(writes).toEqual([])
      }
    })
  }

  test('long mailbox names fit the phone and its dialogs', async ({ page, request }) => {
    const name = 'W'.repeat(100)
    await request.post(`${apiOrigin}/__mock/empty`)
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/en-US/mailboxes?connect=1')
    const connect = page.getByRole('dialog')
    await connect.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await connect.getByRole('textbox', { name: 'IMAP server' }).fill('imap.example.com')
    await connect.getByRole('combobox', { name: 'Encryption' }).selectOption('starttls')
    await connect.getByRole('textbox', { name: 'User name' }).fill('alex')
    await connect.getByLabel('Password', { exact: true }).fill('secret')
    await expectAccessible(page)
    await connect.getByRole('button', { name: 'Connect mailbox' }).click()
    await expect(connect).toHaveCount(0)
    await expect(page.getByRole('heading', { name })).toBeVisible()
    for (const action of ['Choose folders', 'Replies', 'Change password', 'Remove mailbox']) {
      const button = page.getByRole('button', { name: action + ' ' + name })
      await button.focus()
      await page.keyboard.press('Enter')
      const dialog = page.getByRole(action === 'Remove mailbox' ? 'alertdialog' : 'dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText(name)
      expect.soft(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), action).toBe(0)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
    await expectNoSidewaysScroll(page)
  })

  test('an empty start leads to connecting a mailbox', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/empty`)
    await page.goto('/en-US')
    await expect(page.getByText('No mailbox connected yet')).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('main').getByRole('link', { name: 'Connect mailbox' }).click()
    const dialog = page.getByRole('dialog', { name: 'Connect a mailbox' })
    await dialog.getByRole('button', { name: 'Connect mailbox' }).click()
    await expect(dialog.getByText('Fill in this field.')).toHaveCount(4)
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Work')
    await dialog.getByRole('textbox', { name: 'IMAP server' }).fill('imap.example.com')
    await dialog.getByRole('combobox', { name: 'Encryption' }).selectOption('starttls')
    await dialog.getByRole('textbox', { name: 'User name' }).fill('alex')
    await dialog.getByLabel('Password', { exact: true }).fill('secret')
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Connect mailbox' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Work' })).toBeVisible()
    await expect(page.getByRole('main')).toContainText('imap.example.com:143')
  })

  test.describe('refused', () => {
    test.use({ allowStatuses: [401, 422] })

    test('a refused sign-in keeps the input', async ({ page }) => {
      await page.goto('/en-US/mailboxes?connect=1')
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Work')
      await dialog.getByRole('textbox', { name: 'IMAP server' }).fill('imap.example.com')
      await dialog.getByRole('textbox', { name: 'User name' }).fill('alex')
      await dialog.getByLabel('Password', { exact: true }).fill('wrong')
      const connect = dialog.getByRole('button', { name: 'Connect mailbox' })
      await connect.press('Enter')
      await expect(dialog.getByRole('alert')).toContainText('The mail server refused the sign-in.')
      await expect(dialog.getByRole('textbox', { name: 'IMAP server' })).toHaveValue('imap.example.com')
      await expect(connect).toBeFocused()
    })
  })

  test('folders, password, sync and removal of a mailbox', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/sign-in-failed`)
    await page.goto('/en-US/mailboxes')
    await expect(page.getByRole('main')).toContainText('Sign-in failed')
    await expectAccessible(page)
    await page.getByRole('button', { name: 'Change password Private' }).click()
    await page.getByRole('dialog').getByLabel('New password').fill('new')
    await page.getByRole('dialog').getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByRole('main')).toContainText('Connected')

    await page.getByRole('button', { name: 'Choose folders Private' }).click()
    const folders = page.getByRole('dialog', { name: 'Folders of Private' })
    await folders.getByRole('checkbox', { name: 'Travel' }).click()
    await folders.getByRole('combobox', { name: 'Archive folder' }).selectOption('')
    await expectAccessible(page)
    await folders.getByRole('button', { name: 'Save folders' }).click()
    await expect(page.getByRole('main')).toContainText('Invoices, Travel')

    await page.getByRole('button', { name: 'Sync now Private' }).click()
    await expect(page.getByText('Looking for new mail in Private.')).toBeVisible()
    await page.getByRole('button', { name: 'Remove mailbox Private' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove mailbox' }).click()
    await expect(page.getByText('No mailbox connected yet')).toBeVisible()
  })

  for (const connected of [true, false]) {
    test(`leaving the connect dialog leads to its button (mailbox: ${connected})`, async ({
      page,
      request,
    }) => {
      if (!connected) await request.post(`${apiOrigin}/__mock/empty`)
      await page.goto('/en-US/mailboxes?connect=1')
      const connect = page.getByRole('main').getByRole('button', { name: 'Connect mailbox' })
      const dialog = page.getByRole('dialog', { name: 'Connect a mailbox' })
      await expect(dialog).toBeVisible()
      await expect(page.getByText(connected ? 'mail.example.com' : 'No mailbox connected yet')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(page).toHaveURL('/en-US/mailboxes')
      await expect(connect).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(connect).toBeFocused()
      if (!connected) return
      await page.keyboard.press('Tab')
      await expect(page.getByRole('button', { name: 'Sync now Private' })).toBeFocused()
    })
  }

  test('leaving the connect dialog before the mailboxes are read leads to the title', async ({ page }) => {
    const list = await hold(page, 'GET', '**/v1/mailboxes')
    await page.goto('/en-US/mailboxes?connect=1')
    const dialog = page.getByRole('dialog', { name: 'Connect a mailbox' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    const title = page.getByRole('heading', { level: 1, name: 'Mailboxes' })
    await expect(title).toBeFocused()
    list.release()
    await expect(page.getByRole('heading', { level: 2, name: 'Private' })).toBeVisible()
    await expect(title).toBeFocused()
  })

  for (const late of [true, false]) {
    test(`the first mailbox hands the focus to the new connect button (late list: ${late})`, async ({
      page,
      request,
    }) => {
      await request.post(`${apiOrigin}/__mock/empty`)
      await page.goto('/en-US/mailboxes')
      const connect = page.getByRole('main').getByRole('button', { name: 'Connect mailbox' })
      await connect.press('Enter')
      const dialog = page.getByRole('dialog', { name: 'Connect a mailbox' })
      await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Work')
      await dialog.getByRole('textbox', { name: 'IMAP server' }).fill('imap.example.com')
      await dialog.getByRole('textbox', { name: 'User name' }).fill('alex')
      await dialog.getByLabel('Password', { exact: true }).fill('secret')
      const creation = await hold(page, 'POST', '**/v1/mailboxes')
      const list = await hold(page, 'GET', '**/v1/mailboxes')
      if (!late) list.release()
      const submit = dialog.getByRole('button', { name: 'Connect mailbox' })
      await submit.press('Enter')
      await expectBusy(page, submit, creation)
      creation.release()
      await expect(dialog).toHaveCount(0)
      if (late) {
        await expect(page.getByText('No mailbox connected yet')).toBeVisible()
        await expect(connect).toBeFocused()
        list.release()
      }
      await expect(page.getByRole('heading', { level: 2, name: 'Work' })).toBeVisible()
      await expect(connect).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(page.getByRole('button', { name: 'Sync now Work' })).toBeFocused()
      expect(creation.count()).toBe(1)
    })
  }

  for (const last of [true, false]) {
    for (const late of [true, false]) {
      test(`a removed mailbox hands the focus to the connect button (last: ${last}, late list: ${late})`, async ({
        page,
        request,
      }) => {
        if (!last) await request.post(`${apiOrigin}/__mock/second-mailbox`)
        // The button of the page is out of view while the card is used.
        await page.setViewportSize({ width: 1280, height: 300 })
        await page.goto('/en-US/mailboxes')
        const remove = page.getByRole('button', { name: 'Remove mailbox Private' })
        await remove.press('Enter')
        const dialog = page.getByRole('alertdialog')
        const removal = await hold(page, 'DELETE', '**/v1/mailboxes/*')
        const list = await hold(page, 'GET', '**/v1/mailboxes')
        if (!late) {
          list.release()
          removal.release()
        }
        const confirm = dialog.getByRole('button', { name: 'Remove mailbox' })
        await confirm.press('Enter')
        // The button still takes a key while the dialog fades out.
        await page.keyboard.press('Enter')
        if (late) {
          await expect(dialog).toHaveCount(0)
          await expectBusy(page, remove, removal)
          await expect(dialog).toHaveCount(0)
          removal.release()
          await expect(remove).toHaveAttribute('aria-disabled', 'false')
          await expect(remove).toBeFocused()
          list.release()
        }
        await expect(remove).toHaveCount(0)
        await expect(dialog).toHaveCount(0)
        const connect = page.getByRole('main').getByRole('button', { name: 'Connect mailbox' })
        await expect(connect).toBeFocused()
        await expect(connect).toBeInViewport()
        expect(removal.count()).toBe(1)
        if (last) return expect(page.getByText('No mailbox connected yet')).toBeVisible()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('button', { name: 'Sync now Work' })).toBeFocused()
      })
    }
  }

  test('a late list leaves the focus where the person went', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/second-mailbox`)
    await page.goto('/en-US/mailboxes')
    await page.getByRole('button', { name: 'Remove mailbox Private' }).press('Enter')
    const dialog = page.getByRole('alertdialog')
    const list = await hold(page, 'GET', '**/v1/mailboxes')
    await dialog.getByRole('button', { name: 'Remove mailbox' }).press('Enter')
    await expect.poll(list.count).toBeGreaterThan(0)
    await expect(dialog).toHaveCount(0)
    await page.keyboard.press('Tab')
    const sync = page.getByRole('button', { name: 'Sync now Work' })
    await expect(sync).toBeFocused()
    list.release()
    await expect(page.getByRole('heading', { level: 2, name: 'Private' })).toHaveCount(0)
    await expect(sync).toBeFocused()
  })

  test.describe('a failed removal', () => {
    test.use({ allowStatuses: [401, 500] })

    test('keeps the focus at its button', async ({ page }) => {
      await page.goto('/en-US/mailboxes')
      await page.route('**/v1/mailboxes/*', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          json: { title: 'Internal error', status: 500, code: 'internal' },
        }),
      )
      const remove = page.getByRole('button', { name: 'Remove mailbox Private' })
      await remove.press('Enter')
      const dialog = page.getByRole('alertdialog')
      await dialog.getByRole('button', { name: 'Remove mailbox' }).press('Enter')
      await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
      await expect(dialog).toHaveCount(0)
      await expect(remove).toBeFocused()
      await expect(remove).toHaveAttribute('aria-disabled', 'false')
    })
  })

  test('looking for mail keeps the focus and asks once', async ({ page }) => {
    await page.goto('/en-US/mailboxes')
    const sync = page.getByRole('button', { name: 'Sync now Private' })
    const held = await hold(page, 'POST', '**/v1/mailboxes/*/sync')
    await sync.press('Enter')
    await expectBusy(page, sync, held)
    held.release()
    await expect(page.getByText('Looking for new mail in Private.')).toBeVisible()
    await expect(sync).toBeFocused()
  })

  for (const locale of ['en-US', 'de-DE']) {
    test(`the mailboxes fit a phone and large text in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(`/${locale}/mailboxes`)
      await expect(page.getByRole('heading', { level: 2, name: 'Private' })).toBeVisible()
      await enlargeText(page)
      await expectNoSidewaysScroll(page)
      const buttons = page.getByRole('main').getByRole('button')
      await expectLabelsFit(buttons)
      await expectAccessible(page)
    })
  }

  test('the account page changes the language and keeps it', async ({ page, request }) => {
    await page.goto('/en-US/account')
    await expect(page.getByRole('main')).toContainText('alex@example.com')
    await expectAccessible(page)
    await page.getByRole('main').getByTitle('Language', { exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Deutsch' }).click()
    await expect(page).toHaveURL(/\/de-DE\/account$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dein Konto')
    await expect
      .poll(async () =>
        (await (await request.get(`${apiOrigin}/__mock/calls`)).json()).map((c: { body: unknown }) => c.body),
      )
      .toEqual([{ locale: 'de-DE' }])
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dein Konto')
  })
})

for (const locale of ['en-US', 'de-DE']) {
  for (const links of ['both', 'one', 'none']) {
    test(`@footer ${locale} legal links (${links})`, async ({ page, context }) => {
      await provider(context)
      const german = locale === 'de-DE'
      const release = page.getByRole('link', {
        name: german ? 'Versionshinweise für Inbox Agent v1.2.3' : 'Release notes for Inbox Agent v1.2.3',
      })
      const local = page.getByText(german ? 'Lokaler Build' : 'Local build', { exact: true })
      const checkFooter = async () => {
        await expect(page.locator('a[href="https://example.com/imprint"]')).toHaveCount(
          links === 'none' ? 0 : 1,
        )
        await expect(page.locator('a[href="https://example.com/privacy"]')).toHaveCount(
          links === 'both' ? 1 : 0,
        )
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
      await page.route('**/config.json', (route) =>
        route.fulfill({
          json: {
            imprint_url: links === 'none' ? null : 'https://example.com/imprint',
            privacy_url: links === 'both' ? 'https://example.com/privacy' : null,
          },
        }),
      )
      await page.goto(`/${locale}`)
      await expect(page).toHaveURL(/sign-in$/)
      await checkFooter()
      await page
        .getByRole('button', { name: german ? 'Anmelden mit Example ID' : 'Sign in with Example ID' })
        .click()
      await expect(page).toHaveURL(/days\//)
      await checkFooter()
    })
  }
}

for (const [locale, t] of [
  ['en-US', { account: /^Your account/, settings: /^Settings/, out: 'Sign out' }],
  ['de-DE', { account: /^Dein Konto/, settings: /^Einstellungen/, out: 'Abmelden' }],
] as const) {
  test(`the menu leads to the account, the settings and the exit, in ${locale}`, async ({
    page,
    context,
  }) => {
    await signIn(context)
    await page.goto(`/${locale}`)
    const trigger = page.getByRole('button', { name: 'Alex Example' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem')).toHaveText([t.account, t.settings, t.out])
    await page.getByRole('menuitem', { name: t.account }).press('Enter')
    await expect(page).toHaveURL(`/${locale}/account`)
    await trigger.click()
    await page.getByRole('menuitem', { name: t.settings }).click()
    await expect(page).toHaveURL(`/${locale}/settings`)
  })
}

test('the account page keeps the color mode', async ({ page, context }) => {
  await signIn(context)
  await page.goto('/en-US/account')
  await page.getByRole('main').getByRole('button', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('main').getByRole('button', { name: 'Dark' })).toHaveAttribute(
    'data-state',
    'on',
  )
})

test('the sign-in logo loads in both color modes', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.goto('/en-US/sign-in')
    const image = page.getByRole('button', { name: 'Sign in with Example ID' }).locator('img:visible')
    await expect(image).toBeVisible()
    await expect
      .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
  }
})

test('mobile navigation closes the sidebar and focuses the new heading', async ({ page, context }) => {
  await signIn(context)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/en-US')
  await page.getByRole('button', { name: 'Toggle the sidebar' }).first().press('Enter')
  const sidebar = page.getByRole('dialog', { name: 'Sidebar' })
  await sidebar.getByRole('link', { name: 'Clean up' }).press('Enter')
  await expect(page).toHaveURL('/en-US/cleanup')
  await expect(sidebar).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Clean up', exact: true })).toBeFocused()
})

test('the phone menu opens the account and closes the sidebar', async ({ page, context }) => {
  await signIn(context)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/en-US/rules')
  await page.getByRole('button', { name: 'Toggle the sidebar' }).first().click()
  const sidebar = page.getByRole('dialog', { name: 'Sidebar' })
  await sidebar.getByRole('button', { name: 'Alex Example' }).click()
  await page.getByRole('menuitem', { name: /^Your account/ }).click()
  await expect(page).toHaveURL('/en-US/account')
  await expect(sidebar).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
  await expectNoSidewaysScroll(page)
})

for (const locale of ['en-US', 'de-DE']) {
  test('two links for account deletion in ' + locale, async ({ page, context, request, allowStatuses }) => {
    allowStatuses.push(400) // Preview of the withdrawn link.
    const de = locale === 'de-DE'
    await page.setViewportSize({ width: de ? 360 : 1280, height: 840 })
    await provider(context)
    await signIn(context)
    await request.post(apiOrigin + '/__mock/smtp')
    await page.goto('/' + locale + '/account?panel=delete')
    const remove = de ? 'Konto löschen' : 'Delete account'
    const panel = page.getByRole('dialog', { name: remove })
    await panel
      .getByRole('button', { name: de ? 'Link zur Bestätigung senden' : 'Send verification link' })
      .click()
    await expect(panel.getByRole('button', { name: remove })).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    await page.goto((de ? '/account/verify/#' : '/account/verify#') + 'v'.repeat(43))
    await expect(page).toHaveURL(/\/account\/verify\/?$/)
    await page.getByRole('button', { name: /Verify email address|E-Mail-Adresse bestätigen/ }).click()
    await expect(page.getByRole('status').filter({ hasText: /still active|weiterhin aktiv/ })).toBeVisible()
    await page.getByRole('link', { name: /Zurück zu deinem Konto|Back to your account/ }).click()
    await expect(page).toHaveURL(/\/account$/)
    await page.goto('/' + locale + '/account')
    await page.getByRole('main').getByRole('button', { name: remove }).click()
    await panel.getByRole('button', { name: remove }).click()
    const dialog = page.getByRole('dialog').last()
    await expect(dialog.locator('a[download]')).toBeVisible()
    const send = dialog.getByRole('button', { name: /Send link|Link senden/ })
    await dialog.getByRole('button', { name: 'Example ID' }).click()
    await expect(page).toHaveURL(/\/account\/return$/)
    await send.click()
    const withdraw = page.getByRole('button', { name: /Withdraw request|Anfrage zurückziehen/ })
    // The page of the provider holds nothing of the account, so the request shows in its panel.
    await expect(page).toHaveURL('/' + locale + '/account?panel=delete')
    await expect(withdraw).toBeVisible()
    await expectAccessible(page)
    await withdraw.click()
    await expect(panel.getByRole('button', { name: remove })).toBeVisible()
    const url = (de ? '/account/delete/#' : '/account/delete#') + 'd'.repeat(43)
    await page.goto(url)
    await expect(page.getByText(/no longer works|nicht mehr/)).toBeVisible()
    await request.post(apiOrigin + '/__mock/accounts', { data: { pending: true } })
    // The address differs only in its fragment, so the link opens like in a new tab.
    await page.goto('about:blank')
    await page.goto(url)
    await expect(page).toHaveURL(/\/account\/delete\/?$/)
    await expect(page.getByText('alex@example.com')).toBeVisible()
    await expectNoSidewaysScroll(page)
    await page.getByRole('button', { name: /Delete account for good|Konto endgültig löschen/ }).click()
    await expect(page.getByText(/account is locked|Konto ist gesperrt/)).toBeVisible()
  })
}

test('verification can retry after a temporary outage', async ({ page, request, allowStatuses }) => {
  await request.post(apiOrigin + '/__mock/accounts', { data: { verification: true } })
  allowStatuses.push(503)
  await page.route('**/email-confirmations/confirm', (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  await page.goto('/account/verify#' + 'v'.repeat(43))
  await page.getByRole('button', { name: 'Verify email address' }).click()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('status').filter({ hasText: /still active/ })).toBeVisible()
})
