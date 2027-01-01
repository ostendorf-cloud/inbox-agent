<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
// A panel at the right with the details of one thing. It takes the whole width of a phone.
defineProps<{ title: string; description?: string }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()

// The page opens the panel, so the library knows no trigger that gets the focus back.
let opener: Element | null = null
watch(
  open,
  (value) => {
    if (value) opener = document.activeElement
  },
  { immediate: true, flush: 'sync' },
)
function restoreFocus(event: Event) {
  event.preventDefault()
  const target =
    opener instanceof HTMLElement && opener.isConnected && opener !== document.body
      ? opener
      : (document.querySelector<HTMLElement>('main [data-page-action]') ??
        document.querySelector<HTMLElement>('main h1'))
  target?.focus({ preventScroll: true })
}
</script>

<template>
  <UiSheet v-model:open="open">
    <CustomSheetContent
      :close-label="t('dialog.close')"
      :aria-describedby="description ? undefined : null"
      class="w-full gap-5 overflow-y-auto px-4 py-5 motion-reduce:animate-none! motion-reduce:transition-none md:w-[32.5rem] md:max-w-[32.5rem] md:p-6.5"
      @close-auto-focus="restoreFocus"
    >
      <UiSheetHeader class="gap-1 p-0 pr-10 text-left">
        <UiSheetTitle class="text-lg wrap-anywhere">{{ title }}</UiSheetTitle>
        <UiSheetDescription v-if="description" class="wrap-anywhere">{{ description }}</UiSheetDescription>
      </UiSheetHeader>
      <slot />
    </CustomSheetContent>
  </UiSheet>
</template>
