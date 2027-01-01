<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { ApiError, type DoneFolder, type DoneTiming, type Mailbox } from '@inbox-agent/api-client'

// The editor of a folder that Done selects for one sender or one mailing list.
const props = defineProps<{ entry: DoneFolder; mailbox?: Mailbox }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const notify = useNotify()
const words = useRuleWords()
const { updateDoneFolder, deleteDoneFolder, convertDoneFolder } = useMutations()

const folder = ref('')
const ready = ref(false)
const timing = ref<DoneTiming>('finish')
const failure = ref('')
const replaces = ref<string>()
const deleting = ref(false)
const owner = computed(() => words.key(props.entry.key_kind, props.entry.key_value))

// By the id: a live update of the same entry must not take away what the person chose.
watch(
  [open, () => props.entry.id],
  ([value]) => {
    if (!value) return
    folder.value = props.entry.folder
    timing.value = 'finish'
    failure.value = ''
  },
  { immediate: true },
)
// The person agreed to replace the other entry with these values, not with later ones.
watch([folder, timing, open], () => (replaces.value = undefined))

async function submit() {
  if (!ready.value) return
  failure.value = ''
  const { id } = props.entry
  try {
    if (timing.value === 'arrival') {
      const saved = await convertDoneFolder.mutateAsync({
        id,
        conversion: { folder: folder.value, ...(replaces.value ? { replaces: replaces.value } : {}) },
      })
      if (props.entry.enabled) notify.saved(saved, owner.value, folder.value)
      else notify.success(t('rules.folders.proposes'))
    } else {
      await updateDoneFolder.mutateAsync({ id, changes: { folder: folder.value } })
      notify.success(t('rules.folders.done'))
    }
    open.value = false
  } catch (error) {
    const existing = error instanceof ApiError && error.code === 'saved_entry_exists' && error.problem?.saved
    if (existing) {
      replaces.value = existing.id
      failure.value = t('rules.folders.replacesRule')
    } else failure.value = t(errorMessageKey(error))
  }
}

async function remove() {
  try {
    await deleteDoneFolder.mutateAsync(props.entry.id)
    open.value = false
    notify.success(t('rules.folders.deleted'))
  } catch (error) {
    notify.failure(error)
  }
}
</script>

<template>
  <FormPanel
    v-model:open="open"
    :title="t('rules.folders.title')"
    :description="[owner, mailbox?.name].filter(Boolean).join(' · ')"
    :submit-label="t('rules.folders.save')"
    :busy="!ready || updateDoneFolder.isLoading.value || convertDoneFolder.isLoading.value"
    :failure="failure"
    @submit="submit"
  >
    <FolderField v-model="folder" v-model:ready="ready" no-junk :mailbox-id="entry.mailbox_id" />
    <TimingField v-model="timing" />
    <p v-if="!entry.enabled" class="text-sm">
      {{ timing === 'arrival' ? t('rules.folders.offArrival') : t('rules.folders.off') }}
    </p>
    <template #after>
      <div class="border-t pt-5">
        <UiButton variant="outline" size="sm" class="max-md:h-11" @click="deleting = true">
          <Trash2 aria-hidden="true" />
          {{ t('rules.delete.action') }}
        </UiButton>
      </div>
      <ConfirmDialog
        v-model:open="deleting"
        :title="t('rules.folders.deleteTitle', { owner })"
        :description="t('rules.folders.deleteText')"
        :confirm-label="t('rules.delete.action')"
        @confirm="remove"
      />
    </template>
  </FormPanel>
</template>
