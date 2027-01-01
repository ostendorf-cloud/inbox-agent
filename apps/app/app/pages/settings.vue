<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { settingsLabels } from '#ui/settings'

const { t, locale } = useI18n()
useHead({ title: () => t('nav.settings') })
const session = useSessionStore()
const labels = computed(() => settingsLabels[locale.value])
const groups = computed(() => [
  {
    id: 'general',
    label: labels.value.general,
    cards: session.me?.push_public_key ? ['notifications'] : [],
  },
  { id: 'mail', label: t('settings.mail'), cards: ['time-zone', 'done'] },
  { id: 'ai', label: labels.value.ai, cards: ['model'] },
])

// The link to a card shows on hover and with the keyboard. AI is the only card of its tab and has its
// switch in that corner, so the address of the tab is enough.
const quietLinks = [
  '[&_a.absolute]:opacity-0 [&_a.absolute:focus-visible]:opacity-100 [&_div[id]:hover>a.absolute]:opacity-100',
  '[&_#model>a.absolute]:hidden',
]
</script>

<template>
  <CustomSettingsPage
    :class="quietLinks"
    app-only
    :description="t('settings.text')"
    :labels="labels"
    :groups="groups"
    :card-labels="{
      'time-zone': t('settings.timeZone.title'),
      done: t('settings.done.title'),
      model: labels.ai,
    }"
  >
    <template #notifications="{ active }"><SettingsNotifications :active="active" /></template>
    <template #time-zone><SettingsTimeZone /></template>
    <template #done><SettingsDone /></template>
    <template #model><SettingsModel /></template>
  </CustomSettingsPage>
</template>
