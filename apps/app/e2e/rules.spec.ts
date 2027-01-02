// SPDX-License-Identifier: Elastic-2.0

import type { APIRequestContext, Page } from '@playwright/test'
import { ownLists } from './data.ts'
import {
  apiOrigin,
  enlargeText,
  expect,
  expectAccessible,
  expectNoSidewaysScroll,
  signIn,
  test,
} from './fixtures.ts'

test.beforeEach(async ({ context }) => {
  await signIn(context)
})

async function calls(request: APIRequestContext) {
  const response = await request.get(`${apiOrigin}/__mock/calls`)
  return (await response.json()) as { method: string; path: string; body: Record<string, unknown> }[]
}

/** Everything that adds a rule is behind the one button of the page. */
async function add(page: Page, item: string | RegExp) {
  await page.getByRole('button', { name: 'New rule' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const internalError = {
  status: 500,
  contentType: 'application/problem+json',
  json: { title: 'Internal error', status: 500, code: 'internal' },
}
const own = 'Create your own rule'
const arrivals = (page: Page) =>
  page.getByRole('list', { name: 'At once, when a mail arrives' }).getByRole('listitem')
const remembered = (page: Page) =>
  page.getByRole('list', { name: 'When you click Done' }).getByRole('listitem')

test('a rule from a mail shows what it matches and creates a folder', async ({ page, request }) => {
  await page.goto('/en-US')
  await page.getByRole('link', { name: 'Invoice 42' }).click()
  await page.getByRole('button', { name: 'Always do this with mails like this one' }).click()
  const dialog = page.getByRole('dialog', { name: 'New rule' })
  await expect(dialog.getByLabel('Sender')).toHaveValue('jamie@example.com')
  await expect(dialog.getByLabel('Place in the order')).toHaveValue('first')
  await expect(dialog).toContainText('mails of the last 7 days match.')

  await dialog.getByLabel('Then').selectOption('move')
  await dialog.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder' })
  await dialog.getByLabel('Name of the new folder').fill('Bills')
  await dialog.getByLabel('Inside').selectOption('Archive')
  // Nothing is created while typing.
  expect((await calls(request)).filter((call) => call.path.endsWith('/folders'))).toEqual([])
  await dialog.getByRole('button', { name: 'Create folder' }).click()
  await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Archive/Bills')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Save rule' }).click()
  await expect(page.getByText('The rule is saved.')).toBeVisible()

  const sent = (await calls(request)).find((call) => call.path === '/v1/rules')
  expect(sent?.body).toMatchObject({
    sender: 'jamie@example.com',
    action: 'move',
    target_folder: 'Archive/Bills',
    place: 'first',
  })
})

test('rules are added, put in order, changed and deleted', async ({ page }) => {
  await page.goto('/en-US/rules')
  await expect(page.getByText('No rules yet')).toBeVisible()
  await expectAccessible(page)

  for (const subject of ['first', '<img src=x onerror="alert(1)">']) {
    await add(page, own)
    const dialog = page.getByRole('dialog', { name: 'New rule' })
    await dialog.getByRole('button', { name: 'Save rule' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Fill in at least one condition.')
    await dialog.getByLabel('Subject contains').fill(subject)
    await dialog.getByRole('button', { name: 'Save rule' }).click()
    await expect(dialog).toBeHidden()
  }
  const rules = arrivals(page)
  await expect(rules).toHaveCount(2)
  // A condition is text.
  await expect(rules.nth(1)).toContainText('<img src=x onerror="alert(1)">')
  await expect(rules.locator('img')).toHaveCount(0)

  await rules.nth(1).getByRole('button').click()
  const dialog = page.getByRole('dialog', { name: 'Change rule' })
  await expect(dialog).toContainText('Place 2 of 2.')
  await dialog.getByRole('button', { name: 'Up', exact: true }).click()
  await expect(dialog).toContainText('Place 1 of 2.')
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(rules.nth(1)).toContainText('first')
  await rules.nth(1).getByRole('button').click()
  await dialog.getByLabel('Subject contains').fill('second')
  await dialog.getByRole('button', { name: 'Save rule' }).click()
  await expect(rules.nth(1)).toContainText('second')
  await expectAccessible(page)

  await rules.nth(0).getByRole('button').click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(rules).toHaveCount(1)
  await expect(dialog).toBeHidden()
})

test.describe('failures', () => {
  test.use({ allowStatuses: [401, 500] })

  test('suggestions that do not load are an error, not an empty list', async ({ page }) => {
    await page.route(`${apiOrigin}/v1/rule-suggestions`, (route) =>
      route.fulfill({
        status: 500,
        headers: {
          'Access-Control-Allow-Origin': process.env.E2E_APP_ORIGIN!,
          'Access-Control-Allow-Credentials': 'true',
        },
        json: { title: 'Failed', status: 500, code: 'internal' },
      }),
    )
    await page.goto('/en-US/rules')
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(page.getByText('No rules yet')).toBeHidden()
  })
})

test('the trash is no folder for a rule', async ({ page }) => {
  await page.goto('/en-US/rules')
  await add(page, own)
  const dialog = page.getByRole('dialog', { name: 'New rule' })
  await dialog.getByLabel('Sender').fill('jamie@example.com')
  await dialog.getByLabel('Mailbox').selectOption({ index: 1 })
  await dialog.getByLabel('Then').selectOption('move')
  const folder = dialog.getByLabel('Folder', { exact: true })
  await expect(folder.getByRole('option', { name: 'Invoices' })).toBeAttached()
  await expect(folder.getByRole('option', { name: 'Trash' })).toHaveCount(0)
  await dialog.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder' })
  await expect(dialog.getByLabel('Inside').getByRole('option', { name: 'Trash' })).toHaveCount(0)
})

for (const [button, message, left] of [
  ['Add rule', 'The rule is saved.', 1],
  ['Do not suggest again', 'This rule is not suggested again.', 0],
] as const) {
  test(`a suggested rule: ${button}`, async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/suggest`)
    await page.goto('/en-US/rules')
    await add(page, 'Suggested rules (1)')
    await expect(page.getByText('You decided this way 5 times:')).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByText(message)).toBeVisible()
    if (left === 0) await expect(page.getByText('No rules yet')).toBeVisible()
    else await expect(arrivals(page)).toHaveCount(left)
  })
}

test('the GitHub rules are shown before they are added', async ({ page, request }) => {
  await page.goto('/en-US/rules')
  await add(page, 'Rules for GitHub mail')
  const dialog = page.getByRole('dialog', { name: 'Rules for GitHub mail' })
  await dialog.getByLabel('Your own accounts').fill('acme, other')
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Travel')
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Add these rules' }).click()
  await expect(page.getByText('The rules are added.')).toBeVisible()
  const sent = (await calls(request)).filter((call) => call.path === '/v1/rules')
  expect(sent.map((call) => call.body.github_owner ?? call.body.github_kind)).toEqual([
    'acme',
    'other',
    'release',
  ])
})

test('leaving the GitHub rules leads back to the button of the menu', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  const trigger = page.getByRole('button', { name: 'New rule' })
  await trigger.press('Enter')
  const entry = page.getByRole('menuitem', { name: 'Rules for GitHub mail' })
  await page.keyboard.press('ArrowDown')
  await expect(entry).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Rules for GitHub mail' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(arrivals(page).first().getByRole('button')).toBeFocused()
})

test('more accounts than the GitHub rules take are named as the problem', async ({ page }) => {
  await page.goto('/en-US/rules')
  await add(page, 'Rules for GitHub mail')
  const dialog = page.getByRole('dialog', { name: 'Rules for GitHub mail' })
  await dialog.getByLabel('Your own accounts').fill('a b c d e f g h i j k')
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Travel')
  await dialog.getByRole('button', { name: 'Add these rules' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Enter at most 10 account names.')
})

test('without moving, the GitHub rules say why they cannot be used', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/no-move`)
  await page.goto('/en-US/rules')
  await add(page, 'Rules for GitHub mail')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('cannot move mail')
  await expect(dialog.getByRole('button', { name: 'Add these rules' })).toBeDisabled()
})

test('one click confirms a group with several lists', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/github`)
  await page.goto('/en-US')
  const info = page.getByRole('region', { name: /^Good to know/ })
  await expect(info.getByRole('link', { name: 'tofu 1.0 is out' })).toBeVisible()
  await expect(info.getByRole('link', { name: 'Decided by a rule' })).toBeVisible()
  const automatic = page.getByRole('region', { name: /^Automatic messages/ })
  for (const list of ownLists) {
    await expect(automatic.getByRole('button', { name: `Confirm all ${list}` })).toBeVisible()
  }
  await automatic.getByRole('button', { name: 'Confirm all Automatic messages' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Confirm 5 proposals?' })
  await expect(dialog).toContainText('4 messages move to their proposed folders.')
  await dialog.getByRole('button', { name: 'Confirm proposals' }).click()
  await expect(page.getByText('5 actions confirmed.')).toBeVisible()
  expect((await calls(request)).map((call) => call.path)).toEqual(['/v1/actions/confirm'])
})

for (const [locale, title, button, item] of [
  ['de-DE', 'Regeln', 'Neue Regel', 'Eigene Regel anlegen'],
  ['en-US', 'Rules', 'New rule', own],
] as const) {
  test.describe('at 360 px', () => {
    test.use({ viewport: { width: 360, height: 800 } })

    test(`the rules and the dialog fit in ${locale}`, async ({ page, request }) => {
      await request.post(`${apiOrigin}/__mock/suggest`)
      await page.goto(`/${locale}/rules`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await page.getByRole('button', { name: button }).click()
      await expectAccessible(page)
      await page.getByRole('menuitem', { name: item }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
    })
  })
}

test('a rule of another mailbox keeps its folder when it is changed', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/two-mailboxes`)
  await page.goto('/en-US/rules')
  await arrivals(page).nth(0).getByRole('button').click()
  const dialog = page.getByRole('dialog', { name: 'Change rule' })
  await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Travel')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await arrivals(page).nth(1).getByRole('button').click()
  await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Invoices')
})

test('a rule is switched on after its preview, and off without a question', async ({ page, request }) => {
  await page.goto('/en-US/rules')
  await add(page, own)
  const form = page.getByRole('dialog', { name: 'New rule' })
  await form.getByLabel('Sender').fill('jamie@example.com')
  await form.getByLabel('Then').selectOption('archive')
  await form.getByLabel('Also mark the mail as read').check()
  await form.getByRole('button', { name: 'Save rule' }).click()

  const rule = arrivals(page)
  await expect(rule).toContainText('Archive, also mark as read · Proposal only')
  const toggle = page.getByRole('switch', { name: 'Act without a click: jamie@example.com' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  const dialog = page.getByRole('dialog', { name: 'Let this rule act by itself?' })
  await expect(dialog).toContainText('A forged mail can match the rule too.')
  await expect(dialog.getByRole('list', { name: 'Mails of the last 7 days' })).toContainText('Invoice 42')
  await expectAccessible(page)
  // Nothing is switched on before the click.
  expect((await calls(request)).filter((call) => call.path.endsWith('/switch-on'))).toEqual([])
  await dialog.getByRole('button', { name: 'Switch on' }).click()
  await expect(toggle).toBeChecked()
  await expect(rule).not.toContainText('Proposal only')
  await expectAccessible(page)

  await toggle.click()
  await expect(toggle).not.toBeChecked()
  const sent = await calls(request)
  expect(sent.find((call) => call.path === '/v1/rules')?.body).toMatchObject({ also_mark_read: true })
})

for (const [button, switched] of [
  ['Carry out and go on', true],
  ['Switch off', false],
] as const) {
  test(`a held rule: ${button}`, async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/held`)
    await page.goto('/en-US/rules')
    await expect(arrivals(page)).toContainText('Waits for you, 1,200 mails at once')
    await arrivals(page).getByRole('button').click()
    const dialog = page.getByRole('dialog', { name: 'Change rule' })
    await expect(dialog.getByText('1,200 mails matched at once.')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: button }).click()
    await expect(dialog.getByText('matched at once')).toBeHidden()
    await page.keyboard.press('Escape')
    const toggle = page.getByRole('switch', { name: 'Act without a click: jamie@example.com' })
    await expect(toggle).toBeChecked({ checked: switched })
  })
}

test('a rule is applied to the inbox from the count to the undo', async ({ page, request }) => {
  await page.goto('/en-US/rules')
  await add(page, own)
  const form = page.getByRole('dialog', { name: 'New rule' })
  await form.getByLabel('Mailbox').selectOption({ index: 1 })
  await form.getByLabel('Sender').fill('jamie@example.com')
  await form.getByLabel('Then').selectOption('move')
  await form.getByLabel('Folder', { exact: true }).selectOption('Travel')
  await form.getByRole('button', { name: 'Save rule' }).click()

  await arrivals(page).nth(0).getByRole('button').click()
  await page.getByRole('button', { name: 'Apply to the inbox' }).click()
  const dialog = page.getByRole('dialog', { name: 'Apply this rule to the inbox' })
  await dialog.getByRole('button', { name: 'Count mails' }).click()
  await expect(dialog.getByText('Change 3 mails?')).toBeVisible()
  await expect(dialog).toContainText('An old invoice')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Change 3 mails' }).click()

  const run = page.getByRole('region', { name: /^Last run in/ })
  await expect(run).toContainText('3 of 3 mails done')
  await expectAccessible(page)
  await run.getByRole('button', { name: /^Undo the run/ }).click()
  await expect(run).toContainText('Undone: 3 mails are back.')
  // A confirmed run is not stopped when its dialog closes.
  expect((await calls(request)).filter((call) => call.path.endsWith('/stop'))).toEqual([])
})

test('a count that is not confirmed is deleted when the dialog closes', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  await arrivals(page).nth(0).getByRole('button').click()
  await page.getByRole('button', { name: 'Apply to the inbox' }).click()
  const dialog = page.getByRole('dialog', { name: 'Apply this rule to the inbox' })
  await dialog.getByRole('button', { name: 'Count mails' }).click()
  await expect(dialog.getByText('Change 3 mails?')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect
    .poll(async () => (await calls(request)).filter((call) => call.path.endsWith('/stop')).length)
    .toBe(1)
})

// The count signs in to the mail server, so it can take longer than the person waits.
test('a count that answers after its dialog closed is stopped and belongs to no other rule', async ({
  page,
  request,
}) => {
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  await add(page, own)
  const form = page.getByRole('dialog', { name: 'New rule' })
  await form.getByLabel('Mailbox').selectOption({ index: 1 })
  await form.getByLabel('Subject contains').fill('invoice')
  await form.getByLabel('Then').selectOption('archive')
  await form.getByRole('button', { name: 'Save rule' }).click()
  await expect(form).toBeHidden()

  const answer = Promise.withResolvers<undefined>()
  await page.route('**/v1/rules/*/runs', async (route) => {
    const response = await route.fetch()
    await answer.promise
    await route.fulfill({ response })
  })
  const dialog = page.getByRole('dialog', { name: 'Apply this rule to the inbox' })
  await arrivals(page).nth(0).getByRole('button').click()
  await page.getByRole('button', { name: 'Apply to the inbox' }).click()
  await dialog.getByRole('button', { name: 'Count mails' }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.keyboard.press('Escape')
  await arrivals(page).nth(1).getByRole('button').click()
  await page.getByRole('button', { name: 'Apply to the inbox' }).click()
  answer.resolve(undefined)
  await expect
    .poll(async () => (await calls(request)).filter((call) => call.path.endsWith('/stop')).length)
    .toBe(1)
  await expect(dialog.getByRole('button', { name: 'Count mails' })).toBeEnabled()
  await expect(dialog.getByText('Change 3 mails?')).toBeHidden()
})

test('a run that stopped in its first batch can be undone', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/begun`)
  await page.goto('/en-US/rules')
  await arrivals(page).nth(0).getByRole('button').click()
  const run = page.getByRole('region', { name: /^Last run in/ })
  await expect(run).toContainText('0 of 5 mails done')
  await run.getByRole('button', { name: /^Undo the run/ }).click()
  await expect(run).toContainText('Undone: 5 mails are back.')
})

test('what a rule did is undone for one mail and for all', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/filed`)
  await page.goto('/en-US')
  const done = page.getByRole('region', { name: 'Done by your rules' })
  await expect(done).toContainText('2 mails done')
  await done.getByRole('button', { name: 'Show mails Rule 1' }).click()
  await expect(done.getByText('Done by a rule')).toHaveCount(2)
  await expectAccessible(page)

  await done.getByRole('button', { name: 'Undo for Filed mail 1' }).click()
  await expect(page.getByText('1 mail is being put back.')).toBeVisible()
  await expect(done.getByText('Undone', { exact: true })).toHaveCount(1)

  await done.getByRole('button', { name: 'Undo all Rule 1' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Undo 1 action of a rule?' })
  await dialog.getByRole('button', { name: 'Undo all' }).click()
  await expect(done.getByText('Undone', { exact: true })).toHaveCount(2)
  await expect(done.getByRole('button', { name: 'Undo all Rule 1' })).toBeHidden()
})

test.describe('automatic rules at 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 } })

  for (const locale of ['de-DE', 'en-US']) {
    test(`they fit in ${locale}`, async ({ page, request }) => {
      await request.post(`${apiOrigin}/__mock/filed`)
      await page.goto(`/${locale}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page
        .getByRole('button', { name: /Rule 1$|Regel 1$/ })
        .first()
        .click()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await page.goto(`/${locale}/rules`)
      await expect(page.getByRole('switch')).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
      await page.getByRole('switch').click()
      await expect(page.getByRole('switch')).not.toBeChecked()
      await page.getByRole('switch').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoSidewaysScroll(page)
      await expectAccessible(page)
    })
  }
})

test('Done setup saves frequent senders without filing mail', async ({ page, request }) => {
  await page.goto('/en-US/rules')
  await add(page, 'Folders for frequent senders')
  await page.getByRole('button', { name: 'Read inbox' }).press('Enter')
  await expect(page.getByRole('checkbox', { name: /news@shop/ })).toBeVisible()
  // The button changed its place, and the panel keeps the focus.
  await expect
    .poll(() => page.getByRole('dialog').evaluate((panel) => panel.contains(document.activeElement)))
    .toBe(true)
  await page.getByRole('checkbox', { name: /news@shop/ }).click()
  await page.getByLabel('Folder', { exact: true }).selectOption('Invoices')
  await page.getByRole('button', { name: 'Save selected folders (1)' }).click()
  await expect(page.getByRole('dialog').getByText(/news@shop.*Invoices/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(remembered(page)).toContainText('To Invoices')
  expect((await calls(request)).some((c) => c.path === '/v1/actions' || c.path === '/v1/rules')).toBe(false)
})

test('an entry remembered earlier is listed, switched, changed and forgotten', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/legacy`)
  await page.goto('/en-US/rules')
  const row = remembered(page)
  await expect(row).toContainText('jamie@example.com')
  await expect(row).toContainText('To Travel')
  const toggle = row.getByRole('switch', { name: 'Select on Done: jamie@example.com' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect(row).toContainText('To Travel · Off')
  // The switch opened no panel.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toBeChecked()

  // With the keyboard: the panel opens, and the focus comes back to the row.
  await row.getByRole('button').focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Change remembered folder' })
  await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Travel')
  await expect(dialog.getByRole('radio', { name: /When I click Done/ })).toBeChecked()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(row.getByRole('button')).toBeFocused()
  await expect(page).toHaveURL(/\/rules$/)

  await row.getByRole('button').click()
  await dialog.getByLabel('Folder', { exact: true }).selectOption('Invoices')
  await dialog.getByRole('button', { name: 'Save folder' }).click()
  await expect(row).toContainText('To Invoices')
  await row.getByRole('button').click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  const question = page.getByRole('alertdialog', { name: 'Forget the folder for jamie@example.com?' })
  await expectAccessible(page)
  await question.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('No rules yet')).toBeVisible()
})

test('news from the server leaves an open form alone', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/legacy`)
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  await remembered(page).getByRole('button').click()
  const folder = page.getByRole('dialog').getByLabel('Folder', { exact: true })
  await folder.selectOption('Invoices')
  const entryRead = page.waitForResponse('**/v1/done-folders/*')
  await request.post(`${apiOrigin}/__mock/arrive`)
  await entryRead
  await expect(folder).toHaveValue('Invoices')
  await page.keyboard.press('Escape')

  await arrivals(page).getByRole('button').click()
  const sender = page.getByRole('dialog', { name: 'Change rule' }).getByLabel('Sender')
  await sender.fill('sam@example.com')
  const rulesRead = page.waitForResponse('**/v1/rules')
  await request.post(`${apiOrigin}/__mock/arrive`)
  await rulesRead
  await expect(sender).toHaveValue('sam@example.com')
})

test('the time of an entry changes in both directions', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/legacy`)
  await page.goto('/en-US/rules')
  await remembered(page).getByRole('button').click()
  const folder = page.getByRole('dialog', { name: 'Change remembered folder' })
  await folder.getByRole('radio', { name: /At once/ }).check()
  await folder.getByRole('button', { name: 'Save folder' }).click()
  await expect(page.getByText('New mail from jamie@example.com now goes straight to Travel.')).toBeVisible()
  await expect(arrivals(page)).toContainText('To Travel')
  await expect(arrivals(page).getByRole('switch')).toBeChecked()
  await expect(page.getByText('No folder is remembered yet.')).toBeVisible()

  await arrivals(page).getByRole('button').click()
  const rule = page.getByRole('dialog', { name: 'Change rule' })
  await rule.getByRole('radio', { name: /When I click Done/ }).check()
  await expect(rule).toContainText('The rule is deleted.')
  await expect(rule.getByLabel('Sender')).toHaveCount(0)
  await expectAccessible(page)
  await rule.getByRole('button', { name: 'Save rule' }).click()
  await expect(remembered(page)).toContainText('To Travel')
  await expect(page.getByText('No rule acts on new mail yet.')).toBeVisible()
})

test.describe('refused changes', () => {
  test.use({ allowStatuses: [401, 404, 409] })

  test('an entry of the other time is only replaced after a second click', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/legacy`)
    await request.post(`${apiOrigin}/__mock/held`)
    await page.goto('/en-US/rules')
    await remembered(page).getByRole('button').click()
    const dialog = page.getByRole('dialog', { name: 'Change remembered folder' })
    await dialog.getByLabel('Folder', { exact: true }).selectOption('Invoices')
    await dialog.getByRole('radio', { name: /At once/ }).check()
    await dialog.getByRole('button', { name: 'Save folder' }).click()
    await expect(dialog.getByRole('alert')).toContainText('A rule already moves this mail')
    await expect(dialog.getByLabel('Folder', { exact: true })).toHaveValue('Invoices')
    await dialog.getByRole('button', { name: 'Save folder' }).click()
    await expect(dialog).toBeHidden()
    const sent = (await calls(request)).filter((call) => call.path.endsWith('/convert'))
    expect(sent.map((call) => call.body)).toEqual([
      { folder: 'Invoices' },
      { folder: 'Invoices', replaces: '01945c6e-7b3a-7c1e-9d2f-000000070010' },
    ])
    await expect(arrivals(page)).toHaveCount(1)
    await expect(arrivals(page)).toContainText('To Invoices')
  })

  test('a folder that is gone is named and never offered', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/legacy`)
    await request.post(`${apiOrigin}/__mock/rename-folder`)
    await page.goto('/en-US/rules')
    const row = remembered(page)
    await row.getByRole('switch').click()
    await expect(row.getByRole('switch')).not.toBeChecked()
    await row.getByRole('switch').click()
    const dialog = page.getByRole('dialog', { name: 'Change remembered folder' })
    await expect(dialog.getByRole('alert')).toContainText('The folder Travel no longer exists')
    const folder = dialog.getByLabel('Folder', { exact: true })
    await expect(folder).toHaveValue('')
    await expect(folder.getByRole('option', { name: 'Travel' })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Save folder' })).toBeDisabled()
    await expectAccessible(page)
    await folder.selectOption('Trips')
    await dialog.getByRole('button', { name: 'Save folder' }).click()
    await expect(row).toContainText('To Trips')
  })

  test('a link to an entry that is gone says so', async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/legacy`)
    for (const query of ['rule', 'folder']) {
      await page.goto(`/en-US/rules?${query}=01945c6e-7b3a-7c1e-9d2f-000000099999`)
      await expect(page.getByRole('alert')).toContainText('This rule or folder no longer exists.')
    }
  })
})

test('a link leads to an entry that is not on the first page', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/legacy`)
  await request.post(`${apiOrigin}/__mock/many-folders`)
  await page.goto('/en-US/rules?folder=01945c6e-7b3a-7c1e-9d2f-000000071001')
  const dialog = page.getByRole('dialog', { name: 'Change remembered folder' })
  await expect(dialog).toContainText('jamie@example.com')
  await page.reload()
  await expect(dialog).toContainText('jamie@example.com')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(remembered(page)).toHaveCount(50)
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(remembered(page)).toHaveCount(61)
})

test('a rule that leaves mail in the inbox has no switch', async ({ page }) => {
  await page.goto('/en-US/rules')
  await add(page, own)
  const form = page.getByRole('dialog', { name: 'New rule' })
  await form.getByLabel('Sender').fill('jamie@example.com')
  await form.getByRole('button', { name: 'Save rule' }).click()
  await expect(arrivals(page)).toContainText('Always on')
  await expect(page.getByRole('switch')).toHaveCount(0)
})

for (const locale of ['de-DE', 'en-US'] as const) {
  test(`both groups fit a phone and large text in ${locale}`, async ({ page, request }) => {
    await request.post(`${apiOrigin}/__mock/example-rules?locale=${locale}`)
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto(`/${locale}/rules`)
    await expect(page.getByRole('switch')).toHaveCount(5)
    await expectNoSidewaysScroll(page)
    await expectAccessible(page)
    await page.getByRole('button', { name: 'billing@cloud.example' }).click()
    await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(2)
    await expectNoSidewaysScroll(page)
    await page.keyboard.press('Escape')
    await enlargeText(page)
    await expectNoSidewaysScroll(page)
    await page.getByRole('button', { name: 'billing@cloud.example' }).click()
    await expectNoSidewaysScroll(page)
  })
}

test('frequent senders can be chosen from an earlier scan, and only with a folder that exists', async ({
  page,
  request,
}) => {
  await page.goto('/en-US/cleanup')
  await page.getByRole('button', { name: 'Read inbox' }).click()
  await expect(page.getByRole('heading', { name: 'Senders' })).toBeVisible()
  // A fresh page: nothing but the click itself draws the list again.
  await page.goto('/en-US/rules')
  await add(page, 'Folders for frequent senders')
  const sender = page.getByRole('checkbox', { name: /news@shop/ })
  await sender.press('Space')
  await expect(sender).toBeChecked()
  const folder = page.getByLabel('Folder', { exact: true })
  const save = page.getByRole('button', { name: 'Save selected folders (1)' })
  await folder.selectOption('Travel')
  await expect(save).toBeEnabled()
  await folder.selectOption({ label: 'New folder' })
  await expect(save).toBeDisabled()
  await folder.selectOption('Travel')
  await save.click()
  await expect(page.getByText('Folders saved for future Done clicks.')).toBeVisible()
  await expect(sender).not.toBeChecked()

  await request.post(`${apiOrigin}/__mock/rename-folder`)
  await page.reload()
  await add(page, 'Folders for frequent senders')
  await sender.click()
  await expect(page.getByText('The folder Travel no longer exists')).toBeVisible()
  await expect(save).toBeDisabled()
  await folder.selectOption('Trips')
  await expect(save).toBeEnabled()
  await sender.click()
  await expect(save).toBeHidden()
})

test('a failed next page keeps the remembered folders and is asked again', async ({
  page,
  request,
  allowStatuses,
}) => {
  allowStatuses.push(500)
  await request.post(`${apiOrigin}/__mock/many-folders`)
  let refuse = true
  await page.route('**/v1/done-folders?*cursor=*', (route) =>
    refuse ? route.fulfill(internalError) : route.fallback(),
  )
  await page.goto('/en-US/rules')
  await expect(remembered(page)).toHaveCount(50)
  const more = page.getByRole('button', { name: 'Load more' })
  await more.press('Enter')
  await expect(page.getByRole('alert')).toContainText('The API reports an error.')
  await expect(remembered(page)).toHaveCount(50)
  refuse = false
  await more.press('Enter')
  await expect(remembered(page)).toHaveCount(60)
  await expect(page.getByRole('alert')).toBeHidden()
  expect(new Set(await remembered(page).getByRole('button').allInnerTexts()).size).toBe(60)
})

for (const { state, shown, all } of [
  { state: 'legacy', shown: 1, all: 1 },
  { state: 'many-folders', shown: 50, all: 60 },
]) {
  test(`a failed refresh of ${all} remembered folders offers to read them again`, async ({
    page,
    request,
    allowStatuses,
  }) => {
    allowStatuses.push(500)
    await request.post(`${apiOrigin}/__mock/${state}`)
    await page.goto('/en-US/rules')
    await expect(remembered(page)).toHaveCount(shown)
    let refuse = true
    await page.route('**/v1/done-folders?*', (route) =>
      refuse && !route.request().url().includes('cursor=') ? route.fulfill(internalError) : route.fallback(),
    )
    const first = remembered(page).first().getByRole('switch')
    await first.click()
    const alert = page.getByRole('alert')
    const retry = alert.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    await expect(alert).toHaveCount(1)
    await expect(remembered(page)).toHaveCount(shown)
    await expectAccessible(page)
    const more = page.getByRole('button', { name: 'Load more' })
    if (all > shown) {
      // A next page that answers must not hide that the folders above it are out of date.
      await more.press('Enter')
      await expect(page.locator('[data-sonner-toast][data-type=error]')).toBeVisible()
      await expect(retry).toBeVisible()
      await expect(remembered(page)).toHaveCount(shown)
    }
    refuse = false
    await retry.press('Enter')
    await expect(first).not.toBeChecked()
    await expect(alert).toHaveCount(0)
    await expect(remembered(page)).toHaveCount(shown)
    await expect(page.getByRole('button', { name: 'New rule' })).toBeFocused()
    if (all > shown) {
      await more.press('Enter')
      await expect(remembered(page)).toHaveCount(all)
    }
  })
}

test('an empty list that could not be read again is no empty page', async ({
  page,
  request,
  allowStatuses,
}) => {
  allowStatuses.push(500)
  await request.post(`${apiOrigin}/__mock/legacy`)
  await page.goto('/en-US/rules')
  let refuse = true
  await page.route('**/v1/done-folders?*', (route) =>
    route.fulfill(refuse ? { json: { items: [] } } : internalError),
  )
  await page.reload()
  await expect(page.getByText('No rules yet')).toBeVisible()
  refuse = false
  await add(page, own)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Sender').fill('jamie@example.com')
  await page.route('**/v1/rules', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 201, json: {} }) : route.fallback(),
  )
  await dialog.getByRole('button', { name: 'Save rule' }).click()
  await expect(page.getByRole('alert').getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByText('No rules yet')).toBeHidden()
})

test('the next page reads a list that is out of date again first', async ({
  page,
  request,
  allowStatuses,
}) => {
  allowStatuses.push(500)
  await request.post(`${apiOrigin}/__mock/many-folders`)
  await page.goto('/en-US/rules')
  await expect(remembered(page)).toHaveCount(50)
  await page.route('**/v1/done-folders?*', (route) => route.fulfill(internalError))
  const first = remembered(page).first().getByRole('switch')
  await first.click()
  await expect(page.getByRole('alert').getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.unroute('**/v1/done-folders?*')
  await page.getByRole('button', { name: 'Load more' }).press('Enter')
  await expect(remembered(page)).toHaveCount(60)
  await expect(first).not.toBeChecked()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a rule is moved step by step with the keyboard', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/two-mailboxes`)
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  await arrivals(page).first().getByRole('button').click()
  const dialog = page.getByRole('dialog')
  const down = dialog.getByRole('button', { name: 'Down' })
  await down.press('Enter')
  await expect(dialog).toContainText('Place 2 of 3.')
  await expect(down).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('Place 3 of 3.')
  await expect(down).toBeFocused()
  await expect(down).toBeDisabled()
  // The end of the list is no further step.
  await page.keyboard.press('Enter')
  const moves = (await calls(request)).filter((call) => call.path.endsWith('/move'))
  expect(moves.map((call) => call.body.index)).toEqual([1, 2])
})

test('the finish panel tells a rule that proposes from one that moves', async ({ page, request }) => {
  await request.post(`${apiOrigin}/__mock/done`)
  await request.post(`${apiOrigin}/__mock/held`)
  await page.goto('/en-US/rules')
  const rule = arrivals(page).getByRole('switch')
  await rule.click()
  await expect(rule).not.toBeChecked()
  await page.goto('/en-US')
  await page.getByRole('button', { name: 'Choose folder' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('switch', { name: /Remember for/ }).click()
  await expect(dialog).toContainText('This deletes the rule that proposes Travel for this mail.')
  await expect(dialog).not.toContainText('on arrival')
})

for (const kind of ['rule', 'remembered folder']) {
  test(`a deleted ${kind} hands the keyboard to the button of the page`, async ({ page, request }) => {
    // Without motion the panel is gone at once, and the question behind it closes last.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await request.post(`${apiOrigin}/__mock/${kind === 'rule' ? 'held' : 'many-folders'}`)
    await page.goto('/en-US/rules')
    const row = (kind === 'rule' ? arrivals(page) : remembered(page)).first().getByRole('button')
    const name = await row.innerText()
    await row.press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).press('Enter')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('button', { name, exact: true })).toHaveCount(0)
    // Each of the two closing dialogs moves the focus, so only the place where it stays counts.
    await page.waitForTimeout(500)
    await expect(page.getByRole('button', { name: 'New rule' })).toBeFocused({ timeout: 1 })
  })
}
