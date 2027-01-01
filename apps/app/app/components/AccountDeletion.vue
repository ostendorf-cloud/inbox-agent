<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AccountStateView } from '../composables/useAccountState'

// The deletion of the account. With email delivery the address is verified first.
const props = defineProps<{ account: AccountStateView }>()
const { t, locale } = useI18n()
const { state, labels, mode, blocked, sending, notice, verify, checkDeletion } = props.account
</script>

<template>
  <div class="space-y-4" data-ui-account-part="deletion">
    <template v-if="!state.snapshot?.deletion">
      <p role="status">{{ state.pending ? labels.pending : labels.error }}</p>
      <UiButton variant="outline" class="min-h-11" :disabled="state.pending" @click="state.reload">{{
        labels.retry
      }}</UiButton>
    </template>
    <template v-else>
      <CustomAccountDeletion
        :state="state"
        :labels="labels"
        :locale="locale"
        :consequences="labels.warning"
        :blocked="blocked"
      >
        <template #export><AccountExport /></template>
      </CustomAccountDeletion>
      <div v-if="mode === 'verify' || mode === 'unknown'" class="space-y-3">
        <p v-if="notice" role="status">{{ t(`accounts.${notice}`) }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton v-if="mode === 'verify'" class="min-h-11" :disabled="sending" @click="verify">{{
            t('accounts.sendVerification')
          }}</UiButton>
          <UiButton variant="outline" class="min-h-11" @click="checkDeletion">{{ labels.retry }}</UiButton>
        </div>
      </div>
    </template>
  </div>
</template>
