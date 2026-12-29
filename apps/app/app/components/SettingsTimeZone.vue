<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const session = useSessionStore()
const notify = useNotify()
const { updateMe } = useMutations()

const savedZone = computed(() => session.me?.time_zone ?? 'UTC')
let baseline = savedZone.value
const zone = ref(baseline)
watch(savedZone, (current) => {
  if (zone.value === baseline) zone.value = current
  baseline = current
})
const options = computed(() => timeZones(savedZone.value).map((value) => ({ value, label: value })))

async function save() {
  try {
    const submitted = zone.value
    const person = await updateMe.mutateAsync({ time_zone: submitted })
    // A newer selection can equal the old saved zone. Advance the baseline before the watcher runs.
    baseline = person.time_zone
    session.set(person)
    if (zone.value === submitted) zone.value = person.time_zone
    notify.success(t('settings.timeZone.done'))
  } catch (error) {
    notify.failure(error)
  }
}
</script>

<template>
  <CustomSettingsCard :title="t('settings.timeZone.title')" :description="t('settings.timeZone.text')">
    <form class="flex flex-wrap items-end gap-2" @submit.prevent="save">
      <div class="min-w-0 flex-1 basis-56">
        <SelectField v-model="zone" :label="t('settings.timeZone.field')" :options="options" />
      </div>
      <UiButton type="submit" class="max-md:h-11" :disabled="updateMe.isLoading.value">
        {{ t('settings.timeZone.save') }}
      </UiButton>
    </form>
  </CustomSettingsCard>
</template>
