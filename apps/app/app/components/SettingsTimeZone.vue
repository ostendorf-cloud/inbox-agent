<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const session = useSessionStore()
const notify = useNotify()
const { updateMe } = useMutations()

const saved = computed(() => session.me?.time_zone ?? 'UTC')
let left = false
onBeforeUnmount(() => (left = true))
const { choice, saving, failed, choose, retry } = useLatestChoice({
  saved,
  async save(zone) {
    try {
      const person = await updateMe.mutateAsync({ time_zone: zone })
      if (session.me) session.set({ ...session.me, time_zone: person.time_zone })
    } catch (error) {
      // The card shows a refused save. Without the card only a message can.
      if (left) notify.problem(t('settings.timeZone.failed'))
      throw error
    }
  },
  done: () => notify.success(t('settings.timeZone.done')),
})
// The names hold underscores, and a person searches for "New York".
const options = computed(() =>
  timeZones(choice.value).map((zone) => ({ value: zone, label: zone.replaceAll('_', ' ') })),
)
</script>

<template>
  <CustomSettingsCard :title="t('settings.timeZone.title')">
    <CustomSettingsRow>
      <!-- The select reads out its own label and hint, which are the same words. -->
      <div aria-hidden="true">
        <p class="text-sm font-medium">{{ t('settings.timeZone.field') }}</p>
        <p class="text-sm text-muted-foreground">{{ t('settings.timeZone.text') }}</p>
      </div>
      <template #control>
        <CustomSelect
          :model-value="choice"
          class="w-64 max-w-full gap-0 [&>[data-slot=field-description]]:sr-only [&>[data-slot=field-label]]:sr-only"
          :label="t('settings.timeZone.field')"
          :hint="t('settings.timeZone.text')"
          :options="options"
          :search-label="t('settings.timeZone.search')"
          :empty-text="t('settings.timeZone.empty')"
          :aria-busy="saving"
          @update:model-value="choose"
        />
      </template>
    </CustomSettingsRow>
    <div v-if="failed" role="alert" class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-destructive">{{ t('settings.timeZone.failed') }}</p>
      <UiButton variant="outline" class="min-h-11" @click="retry">{{ t('states.error.retry') }}</UiButton>
    </div>
  </CustomSettingsCard>
</template>
