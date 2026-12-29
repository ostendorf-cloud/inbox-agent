<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { ProfileAccount, ProviderReturn } from '#ui/accounts'

// The shared account view: sign-in, profile, sign-in methods, API keys and deletion. `returnTo` is
// the page after a sign-in, `providerReturn` the result of the provider on its landing page.
const props = defineProps<{ returnTo?: string; providerReturn?: ProviderReturn }>()
const { $accounts } = useNuxtApp()
const labels = useAccountLabels()
const { languages, language } = useAppearance()
const session = useSessionStore()
const localePath = useLocalePath()

const config = props.returnTo ? { ...$accounts, returnTo: props.returnTo } : $accounts
const actions = { confirmationMail: false }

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
  <CustomAccounts
    class="max-w-none"
    :config="config"
    :actions="actions"
    :labels="labels"
    :locale="language"
    :locales="languages"
    :provider-return="providerReturn"
    @locale="language = $event"
    @account="changed"
    @profile="refresh"
  />
</template>
