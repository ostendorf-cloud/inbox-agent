// SPDX-License-Identifier: Elastic-2.0

import { execFileSync } from 'node:child_process'
import { defineConfig, devices } from '@playwright/test'

/** A port that is free now. It is picked once per run; the workers read it from the environment. */
function freePort(): string {
  const script =
    "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"
  return execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim()
}

process.env.E2E_LANDING_PORT ||= freePort()
const site = `http://127.0.0.1:${process.env.E2E_LANDING_PORT}`
process.env.E2E_LANDING_BARE_PORT ||= freePort()
const bare = `http://127.0.0.1:${process.env.E2E_LANDING_BARE_PORT}`
process.env.E2E_LANDING_NO_COPIES_PORT ||= freePort()
const noCopies = `http://127.0.0.1:${process.env.E2E_LANDING_NO_COPIES_PORT}`

const providerServers = ['LEGACY', 'NO_COUNTRY', 'NO_PROVIDER', 'NO_OPERATOR'].map((variant) => {
  const port = (process.env[`E2E_LANDING_${variant}_PORT`] ||= freePort())
  return {
    command: 'node e2e/static-server.ts',
    url: `http://127.0.0.1:${port}/en-US`,
    env: { E2E_LANDING_PORT: port, E2E_PROVIDER: variant },
    reuseExistingServer: false,
  }
})

// The suite runs the build of the image. `task check:landing-e2e` builds first.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: site, locale: 'en-US', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    ...providerServers,
    { command: 'node e2e/static-server.ts', url: `${site}/en-US`, reuseExistingServer: false },
    {
      command: 'node e2e/static-server.ts',
      url: `${bare}/en-US`,
      env: { E2E_LANDING_PORT: process.env.E2E_LANDING_BARE_PORT, E2E_LANDING_BARE: '1' },
      reuseExistingServer: false,
    },
    {
      command: 'node e2e/static-server.ts',
      url: `${noCopies}/en-US`,
      env: { E2E_LANDING_PORT: process.env.E2E_LANDING_NO_COPIES_PORT, E2E_LANDING_NO_COPIES: '1' },
      reuseExistingServer: false,
    },
  ],
})
