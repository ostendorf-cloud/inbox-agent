<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { settingsLabels } from '#ui/settings'
const { t, locale } = useI18n()
useHead({ title: () => t('nav.settings') })
const session = useSessionStore()
const { languages, language } = useAppearance()
const labels = computed(() => settingsLabels[locale.value])
const groups = computed(() => [
  {
    id: 'general',
    label: labels.value.general,
    cards: ['account', 'appearance', ...(session.me?.push_public_key ? ['notifications'] : [])],
  },
  { id: 'mail', label: t('settings.mail'), cards: ['time-zone', 'done'] },
  { id: 'ai', label: labels.value.ai, cards: ['model'] },
  { id: 'data', label: labels.value.data, cards: ['export'] },
])
</script>
<template>
  <CustomSettingsPage
    :labels="labels"
    :groups="groups"
    :card-labels="{
      'time-zone': t('settings.timeZone.title'),
      done: t('settings.done.title'),
      model: labels.ai,
    }"
  >
    <template #account><AccountView /></template>
    <template #appearance
      ><CustomSettingsAppearance v-model:locale="language" :labels="labels" :locales="languages"
    /></template>
    <template #notifications="{ active }"><SettingsNotifications :active="active" /></template>
    <template #time-zone><SettingsTimeZone /></template>
    <template #done><SettingsDone /></template>
    <template #model><SettingsModel /></template>
    <template #export><SettingsAccount /></template>
  </CustomSettingsPage>
</template>
