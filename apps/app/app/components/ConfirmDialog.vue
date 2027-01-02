<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
// A dialog that asks before something that cannot be taken back, and names what is lost.
// It closes itself when the person chooses. The parent sends the request.
withDefaults(
  defineProps<{ title: string; description: string; confirmLabel: string; destructive?: boolean }>(),
  { destructive: true },
)
const emit = defineEmits<{ confirm: []; closeAutoFocus: [event: Event] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()

// The parent hears the choice before the dialog closes, so that it still knows what it is about.
function confirm() {
  // While the dialog fades out, a second press still reaches the button.
  if (!open.value) return
  emit('confirm')
  open.value = false
}

// After a deletion the panel that holds the button closes too. It has already given the focus back to
// the page, and the button is about to be gone.
function leaveFocus(event: Event) {
  if (document.activeElement?.closest('main')) event.preventDefault()
  else emit('closeAutoFocus', event)
}
</script>

<template>
  <UiAlertDialog v-model:open="open">
    <UiAlertDialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </UiAlertDialogTrigger>
    <UiAlertDialogContent class="max-h-dvh overflow-y-auto" @close-auto-focus="leaveFocus">
      <UiAlertDialogHeader class="min-w-0">
        <UiAlertDialogTitle class="wrap-anywhere">{{ title }}</UiAlertDialogTitle>
        <UiAlertDialogDescription>{{ description }}</UiAlertDialogDescription>
      </UiAlertDialogHeader>
      <!-- What the choice is about, such as a sample. -->
      <slot />
      <UiAlertDialogFooter>
        <UiAlertDialogCancel>{{ t('dialog.cancel') }}</UiAlertDialogCancel>
        <UiButton :variant="destructive ? 'destructive' : 'default'" @click="confirm">
          {{ confirmLabel }}
        </UiButton>
      </UiAlertDialogFooter>
    </UiAlertDialogContent>
  </UiAlertDialog>
</template>
