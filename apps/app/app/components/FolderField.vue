<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Folder } from '@lucide/vue'

// The folder of a move, with the choice to create a new one. A folder is created when the person
// selects the button for it, not while typing.
const props = defineProps<{
  mailboxId: string
  sender?: string
  address?: string
  archive?: string
  /** What Done selects or moves without a click never goes to the junk folder. */
  noJunk?: boolean
}>()
const model = defineModel<string>({ required: true })
/** The mailbox has the chosen folder, and no new one is being named. */
const ready = defineModel<boolean>('ready', { default: false })
const { t } = useI18n()
const notify = useNotify()
const { createFolder } = useMutations()

const adding = ref(false)
const folders = useFoldersQuery(() => props.mailboxId)
// A rule never deletes, so the trash is neither a target nor a place for a new folder.
const offered = computed(() =>
  (folders.data.value?.items ?? []).filter((folder) => !folder.trash && (!props.noJunk || !folder.junk)),
)
// A folder that was renamed or deleted is named as the problem and never offered. While the list is
// read again it can lack a folder that was just created.
const missing = computed(
  () =>
    !!folders.data.value &&
    !folders.isLoading.value &&
    !!model.value &&
    !offered.value.some((folder) => folder.name === model.value),
)
// No folder has this name, because a name holds no control character.
const newFolder = '\0new'
const options = computed(() => [
  { value: '', label: t('message.actions.chooseFolder') },
  ...offered.value.map(({ name }) => ({ value: name, label: name })),
  { value: newFolder, label: t('rules.folder.new') },
])
const choice = computed({
  get: () => (adding.value ? newFolder : missing.value ? '' : model.value),
  set: (value) => {
    adding.value = value === newFolder
    if (!adding.value) model.value = value
  },
})
const parents = computed(() => [
  { value: '', label: t('rules.folder.top') },
  ...offered.value
    .filter((f) => f.separator !== '')
    .map((folder) => ({ value: folder.name, label: folder.name })),
])

const name = ref('')
const parent = ref('')

watch(
  offered,
  (items) => {
    if (!props.address || !items.length || adding.value) return
    const suggestion = suggestFolder(items, props.archive, props.sender ?? '', props.address)
    name.value = suggestion.name
    parent.value = suggestion.parent
    if (!model.value && suggestion.existing) model.value = suggestion.existing
  },
  { immediate: true },
)
watchEffect(() => {
  ready.value = !!folders.data.value && !!model.value && !missing.value && !adding.value
})
async function create() {
  if (!name.value.trim()) return
  try {
    const folder = await createFolder.mutateAsync({
      mailboxId: props.mailboxId,
      folder: { name: name.value, ...(parent.value ? { parent: parent.value } : {}) },
    })
    model.value = folder.name
    adding.value = false
    name.value = ''
    notify.success(t('rules.folder.done'))
  } catch (error) {
    notify.failure(error)
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3">
    <SelectField
      v-if="folders.data.value"
      v-model="choice"
      :label="t('message.actions.folder')"
      :options="options"
      :invalid="missing && !adding"
    >
      <template #icon><Folder aria-hidden="true" class="size-4" /></template>
    </SelectField>
    <div v-else-if="!folders.error.value" role="status">
      <span class="sr-only">{{ t('states.loading') }}</span>
      <UiSkeleton class="h-15" />
    </div>
    <p v-if="missing && !adding" role="alert" class="text-sm text-destructive">
      {{ t('done.missing', { folder: model }) }}
    </p>
    <div v-if="folders.error.value" role="alert" class="flex flex-col items-start gap-2 text-sm">
      <p class="text-destructive">{{ t(errorMessageKey(folders.error.value)) }}</p>
      <UiButton type="button" variant="outline" size="sm" class="max-md:h-11" @click="folders.refetch()">
        {{ t('states.error.retry') }}
      </UiButton>
    </div>
    <fieldset v-if="adding" class="flex min-w-0 flex-col gap-3 rounded-lg border p-3">
      <legend class="px-1 text-sm font-medium">{{ t('rules.folder.new') }}</legend>
      <TextField
        v-model="name"
        :label="t('rules.folder.name')"
        :maxlength="500"
        @keydown.enter.prevent="create"
      />
      <SelectField v-model="parent" :label="t('rules.folder.parent')" :options="parents" />
      <div class="flex flex-wrap gap-2">
        <UiButton
          type="button"
          size="sm"
          class="max-md:h-11"
          :disabled="createFolder.isLoading.value || !name.trim()"
          @click="create"
        >
          {{ t('rules.folder.create') }} </UiButton><UiButton
          type="button"
          variant="ghost"
          size="sm"
          class="max-md:h-11"
          @click="adding = false"
          >{{ t('done.cancel') }}</UiButton
        >
      </div>
    </fieldset>
  </div>
</template>
