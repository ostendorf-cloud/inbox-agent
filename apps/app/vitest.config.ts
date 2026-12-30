// SPDX-License-Identifier: Elastic-2.0

import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '#ui': new URL('./node_modules/@ostendorf-cloud/ui/app', import.meta.url).pathname } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
