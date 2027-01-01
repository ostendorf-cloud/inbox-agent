<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Globe, Moon } from '@lucide/vue'

const { t } = useI18n()
useHead({ title: () => t('account.title') })
const route = useRoute()
const localePath = useLocalePath()
const session = useSessionStore()
const notify = useNotify()
const { languages, language } = useAppearance()

const account = useAccountState()
const { state, labels, mode } = account
const { passkeys, identities, keys } = useAccountRows(() => state.snapshot)

// The state also drops the account while it reads again, so the API says whether the session ended.
watch(
  () => state.snapshot && (state.snapshot.account?.id ?? null),
  async (id) => {
    if (id === undefined || id === session.me?.id) return
    try {
      if (await session.refresh()) return
    } catch {
      return
    }
    await navigateTo(localePath('/sign-in'))
  },
)
watch(
  () => state.snapshot?.account,
  (own) => {
    if (own?.id !== session.me?.id) return
    if ((own?.displayName ?? '') === session.me?.name && own?.pictureVersion === session.me.picture_version)
      return
    void session.refresh().catch(() => undefined)
  },
)

// Closing a panel, also with Back, drops its open form. A request that is on its way keeps its
// result: a value that appears once or an error shows even when the panel is closed.
const panel = computed(() => route.query.panel)
watch([panel, () => state.pending], ([open, pending], [before]) => {
  const selected = state.selected
  if (!selected || pending || open === accountPanelOf(selected.action)) return
  if (open === before && selected.action !== 'deletion') return
  const message = state.message
  state.dismiss()
  if (open === before && message) notify.problem(message)
})

const panels = computed(() => {
  const { methods, offered, deletion } = state.snapshot ?? {}
  return {
    profile: { label: t('account.edit') },
    ...(offered?.passkey
      ? {
          passkeys: {
            label: t('account.passkeys.title'),
            summary: t('account.passkeys.count', passkeys.value.length),
          },
        }
      : {}),
    password: {
      label: labels.value.password,
      summary: methods?.password_set ? t('account.password.on') : t('account.password.off'),
    },
    'second-factor': { label: t('account.secondFactor.title'), summary: t('account.secondFactor.text') },
    'linked-sign-ins': {
      label: t('account.providers.title'),
      summary:
        [...new Set(identities.value.map((identity) => identity.title))].join(', ') ||
        t('account.providers.none'),
    },
    'api-keys': { label: labels.value.apiKeys, summary: t('account.keys.count', keys.value.length) },
    export: { label: t('account.export.title'), summary: t('account.export.summary') },
    delete: {
      label: labels.value.deletion,
      summary: deletion?.pending
        ? t('account.delete.pending')
        : ['verify', 'link'].includes(mode.value)
          ? t('account.delete.mail')
          : undefined,
    },
  }
})
// The switch opens its panel, so its state attribute is that of the panel. The color follows
// aria-checked. Every row starts below the title of its card.
const rows = [
  '[&_[role=switch][aria-checked=true]]:bg-primary [&_[role=switch][aria-checked=false]]:bg-input',
  '[&_li>button]:-mx-3 [&_li>button]:w-[calc(100%+1.5rem)]',
]
// The draft shows the language as a select. The switch passes no class on, so its frame gives the
// button a border and an arrow.
const select = [
  '*:min-h-11 *:border *:border-input *:bg-background *:shadow-xs',
  "*:after:-mt-1 *:after:size-2 *:after:rotate-45 *:after:border-r-[1.5px] *:after:border-b-[1.5px] *:after:content-['']",
]
const message = computed(() => (state.selected || state.deletionMessage ? '' : state.message))
</script>

<template>
  <div>
    <CustomAccountPage
      :class="rows"
      :labels="{
        title: t('account.title'),
        description: t('account.text'),
        signIn: t('account.signIn'),
        devices: '',
        appearance: t('account.appearance'),
        data: t('account.data'),
        close: t('dialog.close'),
        loading: t('states.loading'),
        empty: labels.error,
        retry: labels.retry,
      }"
      :profile="
        session.me
          ? {
              id: session.me.id,
              name: session.me.name,
              email: session.me.email,
              pictureUrl: session.pictureUrl,
            }
          : undefined
      "
      :panels="panels"
      :second-factor-enabled="state.snapshot?.methods?.totp_enabled"
      :loading="!state.snapshot && (state.pending || !state.failed)"
      :error="state.snapshot ? undefined : state.message || labels.error"
      @retry="state.reload"
    >
      <template #profile>
        <p role="status" class="text-sm empty:hidden">{{ message }}</p>
        <CustomProfileEditor
          v-if="state.snapshot?.account"
          :key="state.snapshot.account.id"
          :account="state.snapshot.account"
          :state="state"
          :labels="labels.editor!"
          :cancel="labels.cancel"
        />
      </template>
      <template
        v-for="method in ['passkeys', 'password', 'second-factor', 'linked-sign-ins', 'api-keys'] as const"
        :key="method"
        #[method]
      >
        <p role="status" class="text-sm empty:hidden">{{ message }}</p>
        <AccountMethod :state="state" :labels="labels" :method="method" />
      </template>
      <template #appearance>
        <div class="divide-y" data-ui-account-part="language and appearance">
          <CustomSettingsRow class="py-2">
            <div class="flex items-center gap-3">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground max-sm:hidden"
              >
                <Globe class="size-4" aria-hidden="true" />
              </span>
              <p class="text-sm font-medium">{{ t('preferences.language') }}</p>
            </div>
            <template #control>
              <div :class="select">
                <CustomLanguageSwitch
                  v-model="language"
                  show-name
                  :locales="languages"
                  :label="t('preferences.language')"
                />
              </div>
            </template>
          </CustomSettingsRow>
          <CustomSettingsRow class="py-2">
            <div class="flex items-center gap-3">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground max-sm:hidden"
              >
                <Moon class="size-4" aria-hidden="true" />
              </span>
              <p class="text-sm font-medium">{{ t('preferences.theme') }}</p>
            </div>
            <template #control>
              <CustomThemeSwitch
                inline
                :label="t('preferences.theme')"
                :light-label="t('theme.light')"
                :dark-label="t('theme.dark')"
                :system-label="t('theme.system')"
              />
            </template>
          </CustomSettingsRow>
        </div>
      </template>
      <template #export><AccountExport data-ui-account-part="export" /></template>
      <template #delete><AccountDeletion :account="account" /></template>
    </CustomAccountPage>
    <AccountDialog :state="state" :labels="labels" />
  </div>
</template>
