// SPDX-License-Identifier: Elastic-2.0

import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'image',
  workers: 1,
  use: { baseURL: 'http://localhost:3000', ignoreHTTPSErrors: true, locale: 'en-US', trace: 'off' },
})
