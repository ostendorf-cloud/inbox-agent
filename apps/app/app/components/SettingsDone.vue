<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const id = useId()
const session = useSessionStore()
const notify = useNotify()
const { updateMe } = useMutations()
async function setRead(on: boolean) {
  try {
    const person = await updateMe.mutateAsync({ mark_read_on_done: on })
    if (session.me) session.set({ ...session.me, mark_read_on_done: person.mark_read_on_done })
  } catch (error) {
    notify.failure(error)
  }
}
</script>

<template>
  <CustomSettingsCard :title="t('settings.done.title')">
    <CustomSettingsRow>
      <UiLabel :for="id" class="leading-normal">{{ t('done.read') }}</UiLabel>
      <template #control>
        <UiSwitch
          :id="id"
          :disabled="updateMe.isLoading.value"
          :model-value="session.me?.mark_read_on_done ?? true"
          @update:model-value="setRead"
        />
      </template>
    </CustomSettingsRow>
  </CustomSettingsCard>
</template>
