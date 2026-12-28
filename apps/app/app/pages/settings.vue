<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
useHead({ title: () => t('nav.settings') })
const session = useSessionStore()
const notify = useNotify()
const { updateMe } = useMutations()
async function setRead(on: boolean) {
  try {
    session.set(await updateMe.mutateAsync({ mark_read_on_done: on }))
  } catch (error) {
    notify.failure(error)
  }
}
</script>

<template>
  <section class="flex max-w-3xl flex-col gap-6">
    <h1 tabindex="-1" class="text-xl font-semibold outline-none">{{ t('nav.settings') }}</h1>
    <SettingsAccount />
    <SettingsTimeZone />
    <UiCard
      ><UiCardHeader class="flex items-center justify-between gap-3"
        ><h2 class="font-semibold">{{ t('done.read') }}</h2>
        <UiSwitch
          class="h-6 w-11 [&>span]:size-5"
          :aria-label="t('done.read')"
          :disabled="updateMe.isLoading.value"
          :model-value="session.me?.mark_read_on_done ?? true"
          @update:model-value="setRead" /></UiCardHeader
    ></UiCard>
    <SettingsAppearance />
    <SettingsModel />
    <SettingsNotifications />
    <SettingsDelete />
  </section>
</template>
