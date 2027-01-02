<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const props = defineProps<{ mailboxId: string; enabled: boolean }>()
const { t } = useI18n()
const { query, job, active, busy, request } = useArchiveSort(() => props.mailboxId)
const confirmScan = ref(false)
const canUndo = computed(() => {
  const current = job.value
  return !!current && !active.value && (current.can_undo ?? current.moved > 0)
})
const canScan = computed(() => props.enabled && !active.value && query.status.value === 'success')
watch([() => job.value?.id, canScan, canUndo], () => {
  confirmScan.value = false
})
const { track, leaveDialog } = useActionFocus(query.data, query.error, () => props.enabled)
function act(event: Event, action: 'scan' | 'confirm' | 'stop' | 'undo') {
  if (busy.value) return
  track(event)
  if (action === 'scan' && canUndo.value) confirmScan.value = true
  else void request(action)
}
const states = {
  scan: messageKey('sort.scan'),
  resolving: messageKey('sort.resolving'),
  running: messageKey('sort.running'),
  preview: messageKey('sort.preview'),
  failed: messageKey('sort.failed'),
  done: messageKey('sort.done'),
  stopped: messageKey('sort.stopped'),
  undo: messageKey('sort.undoing'),
  undone: messageKey('sort.undone'),
}
</script>
<template>
  <section v-if="enabled || job || query.error.value" class="grid gap-3 rounded-lg border p-4 wrap-anywhere">
    <h2 class="text-lg font-semibold">{{ t('sort.title') }}</h2>
    <p>{{ t('sort.scope') }}</p>
    <div v-if="query.error.value">
      <p role="alert">{{ t('sort.loadFailed') }}</p>
      <UiButton variant="outline" size="sm" class="mt-3" @click="query.refetch()">
        {{ t('states.error.retry') }}
      </UiButton>
    </div>
    <template v-if="job">
      <p role="status">
        {{ t(states[job.state]) }}
        {{
          t('sort.counts', {
            total: job.total,
            moved: job.moved,
            skipped: job.skipped,
            returned: job.returned,
          })
        }}
      </p>
      <ul v-if="job.state === 'preview'">
        <li v-for="d in job.destinations" :key="d.folder">
          {{ d.create ? t('services.create') : t('services.reuse') }} <bdi>{{ d.folder }}</bdi> ({{
            t('services.count', d.count)
          }})
        </li>
      </ul>
    </template>
    <details v-if="job?.sample?.length">
      <summary>{{ t('rules.run.sample') }}</summary>
      <ul>
        <li v-for="(m, i) in job.sample" :key="i">
          <bdi>{{ m.sender_name || m.sender_address }}</bdi> · <bdi>{{ m.subject }}</bdi>
        </li>
      </ul>
    </details>
    <div class="flex flex-wrap gap-2">
      <UiButton
        v-if="canScan"
        class="aria-disabled:opacity-50"
        :aria-disabled="busy"
        @click="act($event, 'scan')"
        >{{ t('sort.start') }}</UiButton
      >
      <UiButton
        v-if="enabled && job?.state === 'preview' && job.destinations.length"
        class="aria-disabled:opacity-50"
        :aria-disabled="busy"
        @click="act($event, 'confirm')"
        >{{ t('sort.confirm') }}</UiButton
      >
      <UiButton
        v-if="active"
        variant="outline"
        class="aria-disabled:opacity-50"
        :aria-disabled="busy"
        @click="act($event, 'stop')"
        >{{ t('sort.stop') }}</UiButton
      >
      <UiButton
        v-if="canUndo"
        variant="outline"
        class="aria-disabled:opacity-50"
        :aria-disabled="busy"
        @click="act($event, 'undo')"
        >{{ t('sort.undo') }}</UiButton
      >
    </div>
    <ConfirmDialog
      v-model:open="confirmScan"
      :title="t('sort.rescanTitle')"
      :description="t('sort.rescanWarning')"
      :confirm-label="t('sort.start')"
      @confirm="request('scan')"
      @close-auto-focus="leaveDialog"
    />
  </section>
</template>
