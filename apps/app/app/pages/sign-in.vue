<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
definePageMeta({ layout: 'blank' })

const { t, locale } = useI18n()
const route = useRoute()
useHead({ title: () => t('signIn.title') })
// The page the person wanted, in the language that is active now.
const returnTo = computed(() => returnPath(route.query.return_to, locale.value))
</script>

<template>
  <section class="flex flex-col gap-6">
    <h1 tabindex="-1" class="text-xl font-semibold outline-none">{{ t('signIn.title') }}</h1>
    <p class="text-muted-foreground">{{ t('signIn.text') }}</p>
    <AccountView :key="returnTo" :return-to="returnTo" />
    <LegalLinks />
  </section>
</template>
