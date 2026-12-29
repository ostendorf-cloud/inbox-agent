<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { Message } from '@inbox-agent/api-client'
import { Check, FolderInput } from '@lucide/vue'
const props = defineProps<{ message: Message }>()
const { t } = useI18n()
const { finish, pending } = useDone()
const picking = ref(false)
const folder = ref('')
const remember = ref(false)
const busy = computed(() => pending.value || props.message.action?.state === 'confirmed')
const owner = computed(() => props.message.list_id || props.message.sender_address)
const root = ref<HTMLElement>()
function submit() {
  if (!busy.value && props.message.done?.available && !picking.value) void finish([props.message])
}
function keyboard(e: KeyboardEvent) {
  if (
    e.key !== 'd' ||
    e.repeat ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    document.querySelector('[role="dialog"],[role="alertdialog"]')
  )
    return
  if (
    e.target instanceof HTMLElement &&
    e.target.closest('input,textarea,select,[contenteditable],[role="combobox"]')
  )
    return
  submit()
}
let start: Touch | undefined
function begin(e: TouchEvent) {
  start = e.touches.length === 1 ? e.touches[0] : undefined
}
function end(e: TouchEvent) {
  const last = e.changedTouches[0]
  if (start && last && last.clientX - start.clientX > 90 && Math.abs(last.clientY - start.clientY) < 30)
    submit()
  start = undefined
}
onMounted(() => {
  const row = root.value?.closest('li') ?? root.value
  row?.addEventListener('keydown', keyboard)
  row?.addEventListener('touchstart', begin, { passive: true })
  row?.addEventListener('touchend', end)
  onBeforeUnmount(() => {
    row?.removeEventListener('keydown', keyboard)
    row?.removeEventListener('touchstart', begin)
    row?.removeEventListener('touchend', end)
  })
})
</script>
<template>
  <div ref="root" class="flex flex-col items-start gap-2">
    <p v-if="message.done?.warning" class="text-sm">{{ t('done.warning') }}</p>
    <p v-if="message.done?.move_supported === false" class="text-sm">{{ t('message.actions.noMove') }}</p>
    <template v-else>
      <div class="flex flex-wrap gap-2">
        <UiButton
          v-if="message.done?.available"
          size="sm"
          class="h-auto min-h-9 whitespace-normal break-all max-md:min-h-11"
          aria-keyshortcuts="d"
          :disabled="busy"
          @click="submit"
          ><Check aria-hidden="true" />{{
            message.done.create
              ? t('done.create', { folder: message.done.folder })
              : t('done.into', { folder: message.done.folder })
          }}</UiButton
        >
        <p v-else>{{ t('done.unavailable') }}</p>
        <UiButton
          size="sm"
          variant="outline"
          class="max-md:h-11"
          :aria-expanded="picking"
          :disabled="busy"
          @click="picking = !picking"
          ><FolderInput aria-hidden="true" />{{ t('done.pick') }}</UiButton
        >
      </div>
      <form
        v-if="picking"
        class="flex w-full flex-col items-start gap-3 rounded-lg border p-3"
        @submit.prevent="finish([message], folder, remember)"
      >
        <FolderField
          v-model="folder"
          :mailbox-id="message.mailbox_id"
          :sender="message.sender_name"
          :address="message.sender_address"
          :archive="message.done?.archive_folder"
        />
        <label v-if="owner" class="flex items-center gap-2 break-all"
          ><UiCheckbox v-model="remember" class="size-6" />{{ t('done.remember', { owner }) }}</label
        >
        <UiButton type="submit" :disabled="busy || !folder">{{ t('done.submit') }}</UiButton>
      </form>
    </template>
  </div>
</template>
