<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { Message } from '@inbox-agent/api-client'

// One message of a list. Sender, subject and summary come from a mail or a model, so they are
// text: no markup is read and no address becomes a link.
const props = defineProps<{ message: Message; busy?: boolean }>()
const emit = defineEmits<{ confirm: [id: string]; dismiss: [id: string]; undo: [id: string] }>()
const { t } = useI18n()
const localePath = useLocalePath()
const { time } = useFormat()
const selected = inject(doneSelection, null)
function toggle() {
  const m = props.message
  if (selected?.has(m.id)) selected.delete(m.id)
  else selected?.set(m.id, m)
}
watch(
  () => props.message,
  (m) => {
    if (!selected?.has(m.id)) return
    if (!m.in_inbox || m.action?.state === 'confirmed') selected.delete(m.id)
    else selected.set(m.id, m)
  },
)
</script>

<template>
  <!-- The state of a mail decides its actions, so the layout check compares no row with another. -->
  <li data-layout-rows class="flex min-w-0 flex-col gap-1.5 py-3">
    <div class="flex items-baseline justify-between gap-3 text-sm">
      <UiCheckbox
        v-if="selected && message.done && message.in_inbox"
        class="size-6"
        :aria-label="t('done.select', { subject: message.subject })"
        :model-value="selected.has(message.id)"
        :disabled="message.action?.state === 'confirmed'"
        @update:model-value="toggle"
      />
      <p class="mr-auto min-w-0 truncate text-muted-foreground">
        <bdi>{{ message.sender_name || message.sender_address }}</bdi>
      </p>
      <p class="max-w-3/5 shrink-0 text-right text-muted-foreground">
        <span v-if="!message.seen" class="mr-2 font-medium text-foreground">{{ t('message.unread') }}</span>
        <time class="whitespace-nowrap" :datetime="message.received_at">{{ time(message.received_at) }}</time>
      </p>
    </div>
    <h3 :class="['min-w-0 text-base wrap-anywhere', message.seen ? 'font-normal' : 'font-semibold']">
      <NuxtLink
        :to="localePath(`/messages/${message.id}`)"
        class="inline-block rounded-sm py-0.5 underline-offset-4 hover:underline"
      >
        <bdi>{{ message.subject || t('message.noSubject') }}</bdi>
      </NuxtLink>
    </h3>
    <p v-if="message.summary" class="text-sm break-words">
      <bdi>{{ message.summary }}</bdi>
    </p>
    <p v-else-if="message.state === 'pending'" class="text-sm text-muted-foreground">
      {{ t('message.pending') }}
    </p>
    <p v-else-if="message.state === 'failed'" class="text-sm text-muted-foreground">
      {{ t('message.summaryFailed') }}
    </p>
    <RuleMark :message="message" />
    <DoneAction v-if="message.in_inbox && message.done" :message="message" />
    <ActionStatus
      v-if="message.action && distinctProposal(message)"
      :action="message.action"
      :subject="message.subject || t('message.noSubject')"
      :busy="busy"
      @confirm="emit('confirm', message.action.id)"
      @dismiss="emit('dismiss', message.action.id)"
      @undo="emit('undo', message.action.id)"
    />
  </li>
</template>
