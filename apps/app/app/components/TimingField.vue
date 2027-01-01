<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { DoneTiming } from '@inbox-agent/api-client'

// When a remembered folder is used: selected for Done, or for new mail without a click.
const model = defineModel<DoneTiming>({ required: true })
const { t } = useI18n()
const choices = computed(() => [
  { value: 'finish', label: t('done.timing.finish'), description: t('done.timing.finishHint') },
  { value: 'arrival', label: t('done.timing.arrival'), description: t('done.timing.arrivalHint') },
])
</script>

<template>
  <CustomChoiceTiles
    v-model="model"
    :label="t('done.timing.label')"
    :choices="choices"
    class="[&_input]:my-auto [&_input]:size-4.5 [&_label]:py-3 [&>div]:grid-cols-1! [&>div]:gap-2.5 [&>div>div]:has-checked:bg-primary/10 [&>legend]:sr-only"
  />
</template>
