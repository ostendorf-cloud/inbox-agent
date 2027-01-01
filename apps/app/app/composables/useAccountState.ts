// SPDX-License-Identifier: Elastic-2.0

import { useAccounts, accountClient, type AccountConfig, type ProviderReturn } from '#ui/accounts'

/**
 * The shared account of the person, with the deletion rules of this server. `returnTo` is the page
 * after a sign-in, `providerReturn` the result of the provider on its landing page.
 */
export function useAccountState(options: { returnTo?: string; providerReturn?: ProviderReturn } = {}) {
  const { $accounts, $api } = useNuxtApp()
  const labels = useAccountLabels()
  const { language } = useAppearance()
  const session = useSessionStore()
  const { t } = useI18n()

  const mode = ref<'unknown' | 'verify' | 'immediate' | 'link'>('unknown')
  const sending = ref(false)
  const notice = ref<'sentVerification' | 'error'>()
  const blocked = computed(() =>
    mode.value === 'verify'
      ? t('accounts.verifyFirst')
      : mode.value === 'unknown'
        ? labels.value.pending
        : undefined,
  )

  // The shared form reloads the status after provider proof and before submission.
  // An unverified address and a server without SMTP have the same shared status.
  const config: AccountConfig = {
    ...$accounts,
    returnTo: options.returnTo,
    async fetch(request) {
      const send = $accounts.fetch ?? fetch
      if (!request.url.endsWith('/accounts/current/deletion')) return send(request)
      if (request.method === 'GET') {
        try {
          const [response, { data: me }] = await Promise.all([send(request), $api.GET('/v1/me')])
          const status = await response.clone().json()
          if (
            !response.ok ||
            typeof me?.smtp_enabled !== 'boolean' ||
            typeof status.email_confirmation_required !== 'boolean' ||
            typeof status.pending !== 'boolean' ||
            (!me.smtp_enabled && status.email_confirmation_required)
          )
            throw new Error()
          mode.value = me.smtp_enabled
            ? status.email_confirmation_required
              ? 'link'
              : 'verify'
            : 'immediate'
          return response
        } catch {
          mode.value = 'unknown'
          throw new Error('Deletion status unavailable')
        }
      }
      if (request.method === 'POST' && blocked.value) throw new Error('Deletion unavailable')
      const response = await send(request)
      if (request.method === 'POST' && response.ok && (await response.clone().json()).status === 'accepted') {
        session.forget()
        await session.expire()
      }
      return response
    },
  }

  async function verify() {
    sending.value = true
    try {
      await accountClient($accounts).POST('/v1/accounts/current/email-confirmation', {
        params: { header: { Origin: location.origin } },
      })
      notice.value = 'sentVerification'
    } catch {
      notice.value = 'error'
    } finally {
      sending.value = false
    }
  }

  // Other provider returns must leave the session check to the destination.
  const actions = { confirmationMail: false, deletion: !options.returnTo && !options.providerReturn }
  const returned = ref<string>()
  const resumed: ProviderReturn | undefined = options.providerReturn
    ? {
        consume(current) {
          const handoff = options.providerReturn!.consume(current)
          returned.value = handoff.intent?.action
          actions.deletion = returned.value === 'deletion'
          return handoff
        },
      }
    : undefined

  const state = useAccounts(
    config,
    () => labels.value,
    () => actions,
    undefined,
    resumed,
    () => language.value,
  )

  // Replacing the snapshot also replaces the commands behind an open form.
  const busy = computed(() =>
    Boolean(state.selected || state.pending || state.result.secret || state.result.codes),
  )
  let deferred = false
  function deferRefresh() {
    if (busy.value) deferred = true
    return busy.value
  }
  async function checkDeletion() {
    const snapshot = state.snapshot
    if (!snapshot?.deletion || deferRefresh()) return
    try {
      const { data } = await accountClient(config).GET('/v1/accounts/current/deletion')
      if (!data || deferRefresh() || state.snapshot !== snapshot) return
      state.snapshot = { ...snapshot, deletion: data }
      notice.value = undefined
    } catch {
      notice.value = 'error'
    }
  }
  function checkReturn() {
    if (mode.value === 'verify' && document.visibilityState === 'visible') void checkDeletion()
  }
  onMounted(() => document.addEventListener('visibilitychange', checkReturn))
  onUnmounted(() => document.removeEventListener('visibilitychange', checkReturn))
  watch(busy, (now) => {
    if (now || !deferred) return
    deferred = false
    void checkDeletion()
  })

  return { state, labels, mode, blocked, sending, notice, verify, checkDeletion, returned }
}
export type AccountStateView = ReturnType<typeof useAccountState>
