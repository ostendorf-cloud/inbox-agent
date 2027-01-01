// SPDX-License-Identifier: Elastic-2.0

import type { Command } from '#ui/accounts'
import { accountPath, settingsPath, type AccountPanel } from '#ui/account-page'

/** The panel of Your account that holds a command. */
export function accountPanelOf(action: string | undefined): AccountPanel | undefined {
  const panels: Partial<Record<Command['action'], AccountPanel>> = {
    register_passkey: 'passkeys',
    remove_passkey: 'passkeys',
    change_password: 'password',
    setup_totp: 'second-factor',
    confirmTotp: 'second-factor',
    disable_totp: 'second-factor',
    regenerate_codes: 'second-factor',
    link_oidc: 'linked-sign-ins',
    unlink_oidc: 'linked-sign-ins',
    create_api_key: 'api-keys',
    revoke: 'api-keys',
    deletion: 'delete',
  }
  return panels[action as Command['action']]
}

// The cards that Settings held before Your account took them over.
const moved: Record<string, AccountPanel | undefined> = {
  account: undefined,
  appearance: undefined,
  export: 'export',
}
const kept = ['notifications', 'time-zone', 'done', 'model']

/** Where a saved settings address leads now. Null when it still belongs to Settings. */
export function movedSettings<Query extends Record<string, unknown>>(to: {
  path: string
  query: Query
  hash: string
}) {
  const [, locale, page, ...rest] = to.path.replace(/\/$/, '').split('/')
  if ('/' + page !== settingsPath || rest.length) return null
  const card = to.hash.slice(1)
  const byCard = Object.hasOwn(moved, card)
  if (!byCard && (kept.includes(card) || to.query.tab !== 'data')) return null
  const { tab: _tab, ...query } = to.query
  const panel = byCard ? moved[card] : 'export'
  return { path: `/${locale}${accountPath}`, query: panel ? { ...query, panel } : query }
}
