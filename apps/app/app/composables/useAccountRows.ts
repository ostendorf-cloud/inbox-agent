// SPDX-License-Identifier: Elastic-2.0

import type { AccountState, Command } from '#ui/accounts'

/** The names of passkeys, linked identities and API keys, as the panels and their dialog show them. */
export function useAccountRows(snapshot: () => AccountState['snapshot']) {
  const { t } = useI18n()
  const { dateTime } = useFormat()
  const labels = useAccountLabels()

  const passkeys = computed(() =>
    (snapshot()?.passkeys ?? []).map((key, index) => ({
      id: key.id,
      title: t('account.passkeys.name', { number: index + 1 }),
      text: t('account.added', { date: dateTime(key.created_at) }),
      matches: (command: Command) => command.action === 'remove_passkey' && command.target === key.id,
    })),
  )
  const identities = computed(() =>
    (snapshot()?.methods?.identities.items ?? []).map((identity) => ({
      id: JSON.stringify([identity.issuer, identity.provider?.id, identity.subject]),
      title: identity.provider?.display_name ?? labels.value.unknownProvider,
      text: identity.email ?? '',
      matches: (command: Command) =>
        command.action === 'unlink_oidc' &&
        command.target === identity.provider?.id &&
        command.subject === identity.subject &&
        command.issuer === identity.issuer,
    })),
  )
  const keys = computed(() =>
    (snapshot()?.keys ?? []).map((key) => ({
      id: key.id,
      title: key.name,
      text: [key.scope, t('account.added', { date: dateTime(key.created_at) })].join(' · '),
      matches: (command: Command) => command.action === 'revoke' && command.target === key.id,
    })),
  )
  /** What a command of one entry is about, without the technical identifiers. */
  function detail(command: Command) {
    const row = [...passkeys.value, ...identities.value, ...keys.value].find((entry) =>
      entry.matches(command),
    )
    return row && [row.title, row.text].filter(Boolean).join(' · ')
  }
  return { passkeys, identities, keys, detail }
}
