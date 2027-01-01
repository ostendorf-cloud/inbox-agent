<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const id = useId()
const session = useSessionStore()
const notify = useNotify()
const { updateMe } = useMutations()

const saved = computed(() => session.me?.time_zone ?? 'UTC')
const { choice, saving, failed, choose, retry } = useLatestChoice({
  saved,
  async save(zone) {
    const person = await updateMe.mutateAsync({ time_zone: zone })
    if (session.me) session.set({ ...session.me, time_zone: person.time_zone })
  },
  done: () => notify.success(t('settings.timeZone.done')),
})
const options = computed(() => timeZones(choice.value))
</script>

<template>
  <CustomSettingsCard :title="t('settings.timeZone.title')">
    <CustomSettingsRow>
      <UiLabel :for="id" class="leading-normal">{{ t('settings.timeZone.field') }}</UiLabel>
      <p :id="`${id}-hint`" class="text-sm text-muted-foreground">{{ t('settings.timeZone.text') }}</p>
      <template #control>
        <UiNativeSelect
          :id="id"
          :model-value="choice"
          class="w-full max-md:h-11"
          :aria-describedby="`${id}-hint`"
          :aria-busy="saving"
          :aria-invalid="failed || undefined"
          @update:model-value="choose(String($event))"
        >
          <UiNativeSelectOption v-for="zone in options" :key="zone" :value="zone">{{
            zone
          }}</UiNativeSelectOption>
        </UiNativeSelect>
      </template>
    </CustomSettingsRow>
    <div v-if="failed" role="alert" class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-destructive">{{ t('settings.timeZone.failed') }}</p>
      <UiButton variant="outline" class="min-h-11" @click="retry">{{ t('states.error.retry') }}</UiButton>
    </div>
  </CustomSettingsCard>
</template>
