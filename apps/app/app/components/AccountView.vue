<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import {
  useAccounts,
  accountClient,
  type AccountConfig,
  type ProfileAccount,
  type ProviderReturn,
} from '#ui/accounts'

// The shared account view: sign-in, profile, sign-in methods, API keys and deletion. `returnTo` is
// the page after a sign-in, `providerReturn` the result of the provider on its landing page.
const props = defineProps<{ returnTo?: string; providerReturn?: ProviderReturn }>()
const { $accounts, $api } = useNuxtApp()
const labels = useAccountLabels()
const { languages, language } = useAppearance()
const session = useSessionStore()
const localePath = useLocalePath()

const { t } = useI18n()
const signIn = computed(() => ({
  heading: t('signIn.title'),
  primary: Boolean(props.returnTo || props.providerReturn),
}))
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
  returnTo: props.returnTo,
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
        mode.value = me.smtp_enabled ? (status.email_confirmation_required ? 'link' : 'verify') : 'immediate'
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
// Replacing the snapshot also replaces the commands behind an open form.
let deferred = false
function deferRefresh() {
  if (!state.selected && !state.pending && !state.result.secret && !state.result.codes) return false
  deferred = true
  return true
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
// Other provider returns must leave the session check to the destination.
const actions = { confirmationMail: false, deletion: !props.returnTo && !props.providerReturn }
const resumed: ProviderReturn | undefined = props.providerReturn
  ? {
      consume(current) {
        const handoff = props.providerReturn!.consume(current)
        actions.deletion = handoff.intent?.action === 'deletion'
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

watch(
  () => Boolean(state.selected || state.pending || state.result.secret || state.result.codes),
  (busy) => {
    if (busy || !deferred) return
    deferred = false
    void checkDeletion()
  },
)

// The view also drops the account while it reads again, so the API says whether the session ended.
async function changed(account?: ProfileAccount) {
  if (props.providerReturn) return
  if (props.returnTo) {
    if (account && (await session.refresh())) await navigateTo(props.returnTo)
    return
  }
  if (account && account.id === session.me?.id) return
  try {
    if (await session.refresh()) return
  } catch {
    return
  }
  await navigateTo(localePath('/sign-in'))
}

async function refresh() {
  if (!props.providerReturn) await session.refresh().catch(() => undefined)
}
</script>

<template>
  <div :class="{ '[&>section]:max-w-none': !returnTo && !providerReturn }">
    <CustomAccounts
      :state="state"
      :sign-in="signIn"
      :config="config"
      :actions="actions"
      :labels="labels"
      :locale="language"
      :locales="languages"
      :provider-return="resumed"
      @locale="language = $event"
      @account="changed"
      @profile="refresh"
    />
  </div>
  <CustomAccountDeletion
    v-if="!returnTo && (!providerReturn || state.snapshot?.deletion)"
    class="mt-4"
    :state="state"
    :labels="labels"
    :locale="language"
    :consequences="labels.warning"
    :blocked="blocked"
  >
    <template #export
      ><a class="underline" href="/v1/me/export" download>{{ t('settings.account.download') }}</a>
      <p>{{ t('settings.account.dataText') }}</p></template
    >
  </CustomAccountDeletion>
  <div
    v-if="(mode === 'verify' || (mode === 'unknown' && state.snapshot?.deletion)) && !returnTo"
    class="space-y-2"
  >
    <p v-if="notice" role="status">{{ t(`accounts.${notice}`) }}</p>
    <UiButton v-if="mode === 'verify'" :disabled="sending" @click="verify">{{
      t('accounts.sendVerification')
    }}</UiButton>
    <UiButton variant="outline" @click="checkDeletion">{{ labels.retry }}</UiButton>
  </div>
</template>
