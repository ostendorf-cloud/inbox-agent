<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AccountDeletionLabels, AccountLabels, AccountState } from '#ui/accounts'

// The dialog of an account change: its fields, the proof, and the values that appear only once. It
// lives beside the panels, so that closing a panel never hides a value or the result of a request.
const props = defineProps<{
  state: AccountState
  labels: AccountLabels & { accountDeletion: AccountDeletionLabels }
  withDeletion?: boolean
}>()
const { detail } = useAccountRows(() => props.state.snapshot)

const once = computed(() => props.state.result.secret ?? props.state.result.codes?.join('\n'))
const command = computed(() => {
  const selected = props.state.selected
  if (!selected || ['logout', 'provider', 'passkey', 'complete'].includes(selected.action)) return
  if (selected.action === 'deletion' && !props.withDeletion) return
  // The provider opens at once. The dialog is only for a refusal or the proof.
  if (selected.action === 'link_oidc' && props.state.pending && !props.state.verified) return
  return { ...selected, detail: detail(selected) ?? selected.detail }
})

// A dialog lands in the document when it mounts. One that mounts as it opens stands above the panel.
const openings = ref(0)
watch(
  () => !!command.value || !!once.value,
  (open) => open && openings.value++,
)

let trigger: Element | null = null
watch(
  () => !!props.state.selected,
  (selected) => {
    if (selected) trigger = document.activeElement
  },
  { flush: 'sync' },
)
function restore(event: Event) {
  event.preventDefault()
  if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
}
// The values appear once, so a click beside the dialog does not close it.
function keepOnce(event: Event) {
  if (once.value) event.preventDefault()
}
</script>

<template>
  <UiDialog :key="openings" :open="!!command || !!once" @update:open="!$event && state.dismiss()">
    <CustomDialogContent
      class="max-h-[90dvh] overflow-y-auto"
      :close-label="labels.dismiss"
      @close-auto-focus="restore"
      @interact-outside="keepOnce"
    >
      <CustomAccountForm
        v-if="command"
        :key="command.action"
        :command="command"
        :state="state"
        :labels="labels"
        @submit="state.submit"
      >
        <template v-if="command.action === 'deletion'">
          <p>{{ labels.warning }}</p>
          <p>{{ labels.accountDeletion.exportHint }}</p>
          <AccountExport />
        </template>
      </CustomAccountForm>
      <template v-else-if="once">
        <UiDialogTitle class="pe-8">{{ state.result.secret ? labels.secret : labels.codes }}</UiDialogTitle>
        <UiDialogDescription class="break-all whitespace-pre-wrap">{{ once }}</UiDialogDescription>
        <UiDialogClose as-child>
          <UiButton>{{ labels.dismiss }}</UiButton>
        </UiDialogClose>
      </template>
    </CustomDialogContent>
  </UiDialog>
</template>
