<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router'
import { accountPath } from '#ui/account-page'
import { takeProviderReturn } from '#ui/accounts'

// The provider sends the browser here. The address has no language, because it is fixed on the server.
definePageMeta({ i18n: false, layout: 'blank' })

const { t } = useI18n()
const { $accounts } = useNuxtApp()
const router = useRouter()
useHead({ title: () => t('signIn.returnTitle') })
// Another person may have signed in, so nothing of the page before stays.
useSessionStore().forget()
const providerReturn = await takeProviderReturn(router, $accounts)
const localePath = useLocalePath()

const leaving = ref(false)
// The person comes back to the panel where the change began.
const panel = ref<string>()
onBeforeRouteLeave((to) => {
  leaving.value = true
  if (panel.value && !to.query.panel && to.path.endsWith(accountPath))
    return { ...to, query: { ...to.query, panel: panel.value }, replace: true }
})
const removeHook = router.afterEach((_to, _from, failure) => {
  if (failure) leaving.value = false
})
onUnmounted(removeHook)
if (!providerReturn) await navigateTo(localePath('/sign-in'), { replace: true })
</script>

<template>
  <CustomPageFrame kind="full">
    <div v-if="providerReturn" v-show="!leaving">
      <AccountView :provider-return="providerReturn" @returned="panel = accountPanelOf($event)" />
    </div>
    <LegalLinks class="mx-auto mt-6 w-fit" />
  </CustomPageFrame>
</template>
