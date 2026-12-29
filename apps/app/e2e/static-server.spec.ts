// SPDX-License-Identifier: Elastic-2.0

import { get } from 'node:http'
import { expect, test } from '@playwright/test'

test('the test server rejects request targets with an authority', async () => {
  const api = new URL(process.env.E2E_API_URL!)
  for (const path of [`${api.origin}/v1/me`, `//${api.host}/v1/me`]) {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      get(process.env.E2E_APP_ORIGIN!, { path }, (response) => {
        response.resume()
        resolve(response.statusCode)
      }).on('error', reject)
    })
    expect(status).toBe(400)
  }
})
