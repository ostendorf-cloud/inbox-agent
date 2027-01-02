<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { CircleAlert } from '@lucide/vue'

// A form in the panel at the right. The parent owns the values and sends the request. Input stays
// when the request fails.
defineProps<{
  title: string
  description?: string
  submitLabel: string
  busy?: boolean
  /** Why the last request failed, in words. */
  failure?: string
}>()
const emit = defineEmits<{ submit: [] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
</script>

<template>
  <SidePanel v-model:open="open" :title="title" :description="description">
    <slot name="before" />
    <form novalidate class="flex min-w-0 flex-col gap-5" @submit.prevent="emit('submit')">
      <slot />
      <UiAlert v-if="failure" variant="destructive" role="alert">
        <CircleAlert />
        <UiAlertDescription>{{ failure }}</UiAlertDescription>
      </UiAlert>
      <div class="flex flex-wrap gap-2.5">
        <UiButton type="submit" class="max-md:h-11" :disabled="busy">{{ submitLabel }}</UiButton>
        <UiButton type="button" variant="outline" class="max-md:h-11" @click="open = false">
          {{ t('dialog.cancel') }}
        </UiButton>
      </div>
    </form>
    <slot name="after" />
  </SidePanel>
</template>
