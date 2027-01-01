<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { ProviderReturn } from '#ui/accounts'

// The shared sign-in and the step that follows a provider. `returnTo` is the page after a sign-in,
// `providerReturn` the result of the provider on its landing page.
const props = defineProps<{ returnTo?: string; providerReturn?: ProviderReturn }>()
const emit = defineEmits<{ returned: [action: string] }>()
const { t } = useI18n()
const session = useSessionStore()
const { state, labels, returned } = useAccountState(props)
watch(returned, (action) => action && emit('returned', action))

const signInLabels = computed(() => ({ ...labels.value, passkey: t('signIn.passkey') }))

watch(
  () => state.snapshot?.account?.id,
  async (id) => {
    if (id && props.returnTo && (await session.refresh())) await navigateTo(props.returnTo)
  },
)
</script>

<template>
  <div>
    <CustomSignIn
      :state="state"
      :labels="signInLabels"
      :heading="t('signIn.title')"
      :divider="t('signIn.divider')"
      primary
    />
    <AccountDialog
      v-if="providerReturn && !state.loginReturn"
      :state="state"
      :labels="labels"
      with-deletion
    />
  </div>
</template>
