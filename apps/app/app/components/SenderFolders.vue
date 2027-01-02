<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { Mailbox } from '@inbox-agent/api-client'
const props = defineProps<{ mailbox: Mailbox }>()
const { t } = useI18n()
const { $api } = useNuxtApp()
const notify = useNotify()
const { refresh } = useMutations()
const query = useSendersQuery(() => props.mailbox.id)
const senders = computed(() => query.data.value?.pages[0]?.items.slice(0, 10) ?? [])
const choices = ref<Record<string, string>>({})
/** The senders whose chosen folder exists and is not just being named. */
const ready = ref<Record<string, boolean>>({})
const saving = ref(false)
const selected = computed(() => senders.value.filter((s) => Object.hasOwn(choices.value, s.id)))
async function save() {
  saving.value = true
  try {
    await $api.POST('/v1/mailboxes/{mailbox_id}/senders', {
      params: { path: { mailbox_id: props.mailbox.id } },
      body: selected.value.map((s) => ({ id: s.id, folder: choices.value[s.id]! })),
    })
    choices.value = {}
    refresh('cleanup', 'messages', 'done-folders')
    notify.success(t('done.saved'))
  } catch (error) {
    notify.failure(error)
  } finally {
    saving.value = false
  }
}
// Always a new object: Vue does not see a key that is only added when the reader asks with hasOwn.
function toggle(id: string, folder = '') {
  const { [id]: chosen, ...others } = choices.value
  choices.value = chosen === undefined ? { ...others, [id]: folder } : others
}
</script>
<template>
  <div class="flex flex-col gap-3">
    <h3 class="font-semibold">{{ mailbox.name }}</h3>
    <ScanStatus :mailbox="mailbox" />
    <p v-if="query.error.value" role="alert">{{ t(errorMessageKey(query.error.value)) }}</p>
    <div v-for="sender in senders" :key="sender.id" class="flex flex-col gap-2">
      <label class="flex items-center gap-2 break-all"
        ><UiCheckbox
          class="size-6"
          :model-value="Object.hasOwn(choices, sender.id)"
          @update:model-value="toggle(sender.id, sender.done_folder)"
        />
        {{ sender.sender_address }} ({{ sender.total }}) {{ sender.done_folder }}</label
      >
      <FolderField
        v-if="Object.hasOwn(choices, sender.id)"
        v-model="choices[sender.id]!"
        v-model:ready="ready[sender.id]"
        no-junk
        :mailbox-id="mailbox.id"
        :sender="sender.sender_name"
        :address="sender.sender_address"
        :archive="mailbox.archive_folder"
      />
    </div>
    <UiButton v-if="selected.length" :disabled="saving || selected.some((s) => !ready[s.id])" @click="save">{{
      t('done.save', { count: selected.length })
    }}</UiButton>
  </div>
</template>
