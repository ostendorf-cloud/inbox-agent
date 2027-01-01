<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { accountPath } from '#ui/account-page'
import { AccountError } from '#ui/accounts/client'
import { accountClient, takeMailLink } from '#ui/accounts'
definePageMeta({ i18n: false, layout: 'blank' })
const { $accounts } = useNuxtApp()
const labels = useAccountLabels()
const { t } = useI18n()
const localePath = useLocalePath()
const router = useRouter()
const link = await takeMailLink(router, 'confirmation')
const state = ref(link ? 'ready' : 'invalid')
async function confirm() {
  if (!link || (state.value !== 'ready' && state.value !== 'retry')) return
  state.value = 'pending'
  try {
    await accountClient($accounts).POST('/v1/email-confirmations/confirm', {
      params: { header: { Origin: location.origin } },
      body: { token: link.token },
    })
    state.value = 'verified'
  } catch (error) {
    if (!(error instanceof AccountError && [400, 404, 410].includes(error.status))) {
      state.value = 'retry'
      return
    }
    state.value = 'invalid'
  }
  link.token = ''
}
</script>
<template>
  <CustomPageFrame kind="reading">
    <section class="space-y-4">
      <h1 tabindex="-1" class="text-xl font-semibold">{{ t('accounts.verifyAddress') }}</h1>
      <p role="status">
        {{
          state === 'verified'
            ? t('accounts.verifiedAddress')
            : state === 'invalid'
              ? labels.accountDeletion.invalid
              : state === 'pending'
                ? labels.pending
                : state === 'retry'
                  ? labels.error
                  : t('accounts.verifyFirst')
        }}
      </p>
      <UiButton v-if="state === 'ready'" @click="confirm">{{ t('accounts.verifyAddress') }}</UiButton>
      <UiButton v-if="state === 'retry'" @click="confirm">{{ labels.retry }}</UiButton>
      <NuxtLink class="block underline" :to="localePath(accountPath)">{{ t('accounts.back') }}</NuxtLink>
    </section>
  </CustomPageFrame>
</template>
