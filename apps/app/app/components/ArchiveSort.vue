<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { useQuery } from '@pinia/colada'
const props = defineProps<{ mailboxId: string; enabled: boolean }>()
const { $api } = useNuxtApp()
const { t } = useI18n()
const notify = useNotify()
const busy = ref(false)
const { refresh } = useMutations()
const query = useQuery({
  key: () => ['cleanup', 'archive-sort', props.mailboxId],
  query: async ({ signal }) =>
    body(
      await $api.GET('/v1/mailboxes/{mailbox_id}/archive-sorts', {
        signal,
        params: { path: { mailbox_id: props.mailboxId } },
      }),
    )[0] ?? null,
})
const job = computed(() => query.data.value)
const active = computed(
  () => job.value && ['scan', 'resolving', 'running', 'preview', 'undo'].includes(job.value.state),
)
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
async function request(action: 'scan' | 'confirm' | 'stop' | 'undo') {
  if (busy.value) return
  busy.value = true
  const mailbox_id = props.mailboxId
  try {
    if (action === 'scan')
      await $api.POST('/v1/mailboxes/{mailbox_id}/archive-sorts', { params: { path: { mailbox_id } } })
    else if (job.value)
      await $api.POST(`/v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/${action}`, {
        params: { path: { mailbox_id, sort_id: job.value.id } },
      })
    refresh('cleanup', 'services', 'folders')
  } catch (error) {
    notify.failure(error)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section v-if="enabled || job" class="grid gap-3 rounded-lg border p-4 wrap-anywhere">
    <h2 class="text-lg font-semibold">{{ t('sort.title') }}</h2>
    <p>{{ t('sort.scope') }}</p>
    <p v-if="query.error.value" role="alert">{{ t('services.failed') }}</p>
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
        v-if="enabled && !active && query.status.value === 'success'"
        :disabled="busy"
        @click="request('scan')"
        >{{ t('sort.start') }}</UiButton
      >
      <UiButton
        v-if="enabled && job?.state === 'preview' && job.destinations.length"
        :disabled="busy"
        @click="request('confirm')"
        >{{ t('sort.confirm') }}</UiButton
      >
      <UiButton v-if="active" variant="outline" :disabled="busy" @click="request('stop')">{{
        t('sort.stop')
      }}</UiButton>
      <UiButton
        v-if="!active && job && (job.can_undo ?? job.moved > 0)"
        variant="outline"
        :disabled="busy"
        @click="request('undo')"
        >{{ t('sort.undo') }}</UiButton
      >
    </div>
  </section>
</template>
