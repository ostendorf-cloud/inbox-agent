<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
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
</script>

<template>
  <section class="flex flex-col gap-6">
    <h1 tabindex="-1" class="text-xl font-semibold outline-none">{{ t('signIn.returnTitle') }}</h1>
    <template v-if="providerReturn">
      <p class="text-muted-foreground">{{ t('signIn.returnText') }}</p>
      <AccountView :provider-return="providerReturn" />
    </template>
    <div v-else>
      <UiButton as-child class="max-md:h-11">
        <NuxtLink :to="localePath('/sign-in')">{{ t('signIn.toSignIn') }}</NuxtLink>
      </UiButton>
    </div>
    <LegalLinks />
  </section>
</template>
