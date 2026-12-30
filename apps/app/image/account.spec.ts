// SPDX-License-Identifier: Elastic-2.0

import { expect, test, type Page } from '@playwright/test'

function observe(page: Page, path: string) {
  const responses: string[] = []
  page.on('response', (response) => {
    const current = new URL(response.url()).pathname
    if (current === path) {
      const target = new URL(response.headers().location ?? '', response.url())
      responses.push(`${response.status()} to ${target.pathname}`)
    } else if (current === path + '/') {
      responses.push(String(response.status()))
    }
  })
  return responses
}

for (const slash of ['', '/']) {
  const spelling = slash ? 'direct' : 'redirected'
  test(spelling + ' provider return restores the session', async ({ page }) => {
    const responses = observe(page, '/account/return')
    const intercepted = Promise.withResolvers<undefined>()
    if (slash) {
      // Stop after the real callback sets its cookies, before the bare directory request goes out.
      const client = await page.context().newCDPSession(page)
      await client.send('Fetch.enable', {
        patterns: [{ urlPattern: 'http://localhost:3000/account/return', requestStage: 'Request' }],
      })
      client.on('Fetch.requestPaused', async ({ requestId }) => {
        await client.send('Fetch.failRequest', { requestId, errorReason: 'Aborted' })
        intercepted.resolve(undefined)
      })
    }
    let results = 0
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === '/auth/v1/oidc/results') results++
    })
    await page.goto('/de-DE/rules')
    await page.getByRole('button', { name: 'Anmelden mit Example ID' }).click()
    if (slash) {
      await intercepted.promise
      await page.goto('/account/return/')
    }
    await expect(page.getByRole('heading', { name: 'Regeln', level: 1 })).toBeVisible()
    await expect(page).toHaveURL('/de-DE/rules')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Regeln', level: 1 })).toBeVisible()
    expect(responses).toEqual(slash ? ['200'] : ['301 to /account/return/', '200'])
    expect(results).toBe(1)
  })
  for (const name of ['verify', 'delete']) {
    test(spelling + ' ' + name + ' consumes the fragment without confirming', async ({ page }) => {
      const path = '/account/' + name
      const responses = observe(page, path)
      let confirmations = 0
      page.on('request', (r) => {
        if (new URL(r.url()).pathname.endsWith('/confirm')) confirmations++
      })
      await page.addInitScript(() => {
        sessionStorage.setItem('proof-arrived', String(location.hash === '#' + 'v'.repeat(43)))
      })
      await page.route('**/account-deletions/preview', (route) =>
        route.fulfill({ json: { email: 'demo@example.org', expires_at: '2099-01-01T00:00:00Z' } }),
      )
      await page.goto(path + slash + '#' + 'v'.repeat(43))
      await expect(
        page.getByRole('button', {
          name: name === 'verify' ? 'Verify email address' : 'Delete account for good',
        }),
      ).toBeVisible()
      expect(await page.evaluate(() => sessionStorage.getItem('proof-arrived'))).toBe('true')
      expect(await page.evaluate(() => location.hash.length)).toBe(0)
      expect(responses).toEqual(slash ? ['200'] : ['301 to ' + path + '/', '200'])
      expect(confirmations).toBe(0)
    })
  }
}
