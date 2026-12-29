<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const id = useId()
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
  <CustomSettingsCard :title="t('settings.done.title')" :description="t('settings.done.text')">
    <label :for="id" class="flex min-h-11 items-center justify-between gap-3"
      >{{ t('done.read') }}
      <UiSwitch
        :id="id"
        :disabled="updateMe.isLoading.value"
        :model-value="session.me?.mark_read_on_done ?? true"
        @update:model-value="setRead"
    /></label>
  </CustomSettingsCard>
</template>
