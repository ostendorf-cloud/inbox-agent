<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { Schemas } from '@inbox-agent/api-client'
const props = defineProps<{ items: Schemas['Finished'][] }>()
const { t } = useI18n()
const { undoActions, refresh } = useMutations()
const notify = useNotify()
const busy = ref(false)
const ids = computed(() =>
  props.items.filter((m) => !m.undo_state || m.undo_state === 'failed').map((m) => m.id),
)
async function undo(list: string[]) {
  busy.value = true
  try {
    const result = await sendBatches(list, undoActions)
    if (result.confirmed) notify.success(t('undo.requested', result.confirmed))
    if (result.unsent) notify.failure(result.error)
    if (Object.keys(result.refused).length) notify.problem(t('undo.notOpen', 1))
  } finally {
    busy.value = false
    refresh('messages')
  }
}
</script>
<template>
  <section class="flex flex-col gap-2">
    <div class="flex items-center justify-between">
      <h2 class="font-semibold">{{ t('done.history') }}</h2>
      <UiButton
        v-if="ids.length > 1"
        class="max-md:h-11"
        variant="outline"
        :disabled="busy"
        @click="undo(ids)"
        >{{ t('undo.all') }}</UiButton
      >
    </div>
    <div v-for="item in items" :key="item.id" class="flex flex-wrap items-center justify-between gap-2">
      <bdi class="break-words">{{ item.subject || t('message.noSubject') }} → {{ item.folder }}</bdi>
      <span v-if="item.undo_state === 'failed'">{{ t('undo.state.failed') }}</span>
      <span v-if="item.undo_state === 'requested'">{{ t('undo.state.requested') }}</span>
      <UiButton
        v-else-if="ids.includes(item.id)"
        class="max-md:h-11"
        variant="outline"
        :disabled="busy"
        :aria-label="t('undo.named', { subject: item.subject })"
        @click="undo([item.id])"
        >{{ t('undo.action') }}</UiButton
      >
    </div>
  </section>
</template>
