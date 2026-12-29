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
  <CustomPageFrame kind="full">
    <AccountView :key="returnTo" :return-to="returnTo" />
    <LegalLinks class="mx-auto mt-6 w-fit" />
  </CustomPageFrame>
</template>
