<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const selected = inject(doneSelection)!
const { t } = useI18n()
const messages = computed(() => [...selected.values()])
const { finish, pending } = useDone()
async function submit() {
  const confirmed = await finish(messages.value)
  for (const id of confirmed) selected.delete(id)
}
</script>
<template>
  <section
    v-if="messages.length"
    class="sticky top-2 z-10 flex max-h-64 flex-wrap items-center gap-3 overflow-auto rounded-lg border bg-background p-3 shadow-sm"
  >
    <span v-for="[folder, count] in folderCounts(messages)" :key="folder" class="break-all">{{
      t('done.count', { folder: folder || t('done.unavailable'), count })
    }}</span>
    <span v-for="m in messages.filter((item) => item.done?.warning)" :key="m.id" class="text-sm"
      >{{ m.subject }} · {{ t('done.warning') }}</span
    >
    <UiButton class="max-md:h-11" :disabled="pending" @click="submit">{{
      t('done.finish', { count: messages.length })
    }}</UiButton>
    <UiButton class="max-md:h-11" variant="outline" :disabled="pending" @click="selected.clear()">{{
      t('done.clear')
    }}</UiButton>
  </section>
</template>
