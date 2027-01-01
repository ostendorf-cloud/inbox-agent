<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { accountPath } from '#ui/account-page'
import { takeMailLink, type AccountConfig } from '#ui/accounts'
definePageMeta({ i18n: false, layout: 'blank' })
const { $accounts } = useNuxtApp()
const labels = useAccountLabels()
const session = useSessionStore()
const { locale, t } = useI18n()
const localePath = useLocalePath()
const expires = ref('')
const config: AccountConfig = {
  ...$accounts,
  async fetch(request) {
    expires.value = ''
    const response = await ($accounts.fetch ?? fetch)(request)
    if (response.ok && request.url.endsWith('/account-deletions/preview')) {
      const data = await response.clone().json()
      expires.value = new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(data.expires_at))
    }
    return response
  },
}
const link = await takeMailLink(useRouter(), 'deletion')
async function deleted() {
  await session.refresh().catch(() => session.forget())
}
</script>
<template>
  <CustomPageFrame kind="reading">
    <section class="space-y-4">
      <CustomAccountDeletionPage
        :config="config"
        :labels="labels"
        :consequences="
          labels.warning + (expires ? ' ' + labels.accountDeletion.expires.replace('{date}', expires) : '')
        "
        :link="link"
        @deleted="deleted"
      />
      <NuxtLink class="block underline" :to="localePath(accountPath)">{{ t('accounts.back') }}</NuxtLink>
    </section>
  </CustomPageFrame>
</template>
