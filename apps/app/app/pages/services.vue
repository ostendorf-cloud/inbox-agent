<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { Schemas } from '@inbox-agent/api-client'

const { t } = useI18n()
useHead({ title: () => t('nav.services') })
const route = useRoute()
const router = useRouter()
const { $api } = useNuxtApp()
const notify = useNotify()
const { updateMailbox, refresh } = useMutations()
const boxes = useMailboxesQuery()
const options = computed(() => (boxes.data.value ?? []).map((b) => ({ label: b.name, value: b.id })))
const box = computed(
  () => boxes.data.value?.find((b) => b.id === route.query.mailbox) ?? boxes.data.value?.[0],
)
const id = computed({
  get: () => box.value?.id ?? '',
  set: (mailbox: string) => {
    void router.replace({ query: { mailbox } })
  },
})
const folders = useFoldersQuery(id)
const choices = computed(() => [
  { value: '', label: t('mailboxes.noFolder') },
  ...(folders.data.value?.items ?? [])
    .filter((f) => !f.trash && !f.junk && !f.drafts)
    .map((f) => ({ value: f.name, label: f.name })),
])
const minimum = ref(5)
const people = ref('')
const enabled = ref(false)
const cursor = ref<string>()
const search = ref('')
const term = computed(() => {
  try {
    return decodeURIComponent(route.hash.slice(1))
  } catch {
    return ''
  }
})
const editing = ref('')
const change = ref<Schemas['ServiceChange']>({ kind: 'service', name: '' })
const override = ref('')
const kinds = computed(() => [
  { value: 'service', label: t('services.service') },
  { value: 'person', label: t('services.person') },
  { value: 'excluded', label: t('services.excluded') },
])
watch(
  id,
  () => {
    minimum.value = box.value?.service_minimum ?? 5
    enabled.value = box.value?.sort_by_service ?? false
    people.value = box.value?.people_folder ?? ''
    editing.value = ''
    cursor.value = undefined
  },
  { immediate: true },
)
watch(
  term,
  () => {
    search.value = term.value
    cursor.value = undefined
  },
  { immediate: true },
)
watch([minimum, people], () => {
  cursor.value = undefined
})
const preview = useQuery({
  key: () => ['services', id.value, term.value, minimum.value, people.value, cursor.value ?? ''],
  enabled: () => !!id.value && Number.isInteger(minimum.value) && minimum.value > 0,
  query: async ({ signal }) =>
    body(
      await $api.POST('/v1/mailboxes/{mailbox_id}/services/preview', {
        signal,
        params: { path: { mailbox_id: id.value } },
        body: {
          minimum: minimum.value,
          people_folder: people.value,
          search: term.value,
          cursor: cursor.value,
        },
      }),
    ),
})
const page = computed(() => preview.data.value)
async function save() {
  if (!box.value) return
  try {
    await updateMailbox.mutateAsync({
      id: id.value,
      changes: {
        sort_by_service: enabled.value,
        service_minimum: minimum.value,
        people_folder: people.value,
      },
    })
    notify.success(t('services.saved'))
  } catch (error) {
    notify.failure(error)
  }
}
const selected = ref<string[]>([])
const group = ref('')
const newName = ref('')
const groups = computed(() => [
  { value: '', label: t('services.split') },
  ...(page.value?.items ?? [])
    .filter((s) => s.id !== editing.value)
    .map((s) => ({ value: s.id, label: s.settings.name })),
])
async function regroup() {
  try {
    await $api.POST('/v1/mailboxes/{mailbox_id}/services/{service_id}/regroup', {
      params: { path: { mailbox_id: id.value, service_id: editing.value } },
      body: {
        senders: selected.value,
        ...(group.value ? { destination: group.value } : { name: newName.value }),
      },
    })
    editing.value = ''
    refresh('services', 'messages')
    notify.success(t('services.saved'))
  } catch (error) {
    notify.failure(error)
  }
}
function toggle(sender: string, checked: boolean) {
  selected.value = checked ? [...selected.value, sender] : selected.value.filter((s) => s !== sender)
}
function edit(item: Schemas['Service']) {
  selected.value = []
  group.value = ''
  newName.value = ''
  editing.value = item.id
  change.value = { ...item.settings }
  override.value = item.settings.folder_override ?? ''
}
async function saveEdit() {
  try {
    await $api.PATCH('/v1/mailboxes/{mailbox_id}/services/{service_id}', {
      params: { path: { mailbox_id: id.value, service_id: editing.value } },
      body: { ...change.value, folder_override: change.value.kind === 'service' ? override.value : '' },
    })
    editing.value = ''
    refresh('services', 'messages')
    notify.success(t('services.saved'))
  } catch (error) {
    notify.failure(error)
  }
}
function find() {
  void router.replace({
    query: route.query,
    hash: search.value ? '#' + encodeURIComponent(search.value) : '',
  })
}
</script>
<template>
  <div class="flex max-w-3xl flex-col gap-5">
    <h1 class="text-2xl font-semibold">{{ t('nav.services') }}</h1>
    <p v-if="boxes.error.value || preview.error.value" role="alert">{{ t('services.failed') }}</p>
    <p v-if="boxes.data.value?.length === 0">{{ t('services.connect') }}</p>
    <template v-if="box">
      <SelectField v-model="id" :label="t('services.mailbox')" :options="options" />
      <form class="grid gap-3" @submit.prevent="save">
        <p v-if="page && !page.supported">{{ t('services.unsupported') }}</p>
        <template v-if="page?.supported || box.sort_by_service">
          <p>{{ t('services.consent') }}</p>
          <label class="flex items-center gap-2"
            ><UiCheckbox v-model="enabled" :disabled="!page?.supported && !enabled" />{{
              t('services.enable')
            }}</label
          >
        </template>
        <label
          >{{ t('services.minimum')
          }}<UiInput v-model.number="minimum" type="number" min="1" max="2147483647" required
        /></label>
        <SelectField v-model="people" :label="t('services.people')" :options="choices" />
        <UiButton
          class="justify-self-start"
          :disabled="updateMailbox.isLoading.value || (!page?.supported && enabled) || !page"
          type="submit"
          >{{ t('services.save') }}</UiButton
        >
      </form>
      <ArchiveSort :key="box.id" :mailbox-id="box.id" :enabled="!!box.sort_by_service && !!page?.supported" />
      <h2 class="text-lg font-semibold">{{ t('services.preview') }}</h2>
      <form class="grid gap-2" @submit.prevent="find">
        <UiInput v-model="search" type="search" :aria-label="t('services.search')" maxlength="320" />
        <UiButton class="justify-self-start" type="submit" variant="outline">{{
          t('services.search')
        }}</UiButton>
      </form>
      <p v-if="page?.items.length === 0">{{ t('services.empty') }}</p>
      <article
        v-for="item in page?.items"
        :key="item.id"
        class="grid min-w-0 gap-2 border-t pt-4 wrap-anywhere"
      >
        <h3 class="font-medium">{{ item.settings.name }}</h3>
        <p>{{ t('services.count', item.count) }}</p>
        <p>
          {{
            item.folder ? (item.create ? t('services.create') : t('services.reuse')) : t('services.unsafe')
          }}
          <bdi>{{ item.folder }}</bdi>
        </p>
        <ul class="text-sm text-muted-foreground">
          <li v-for="sender in item.senders" :key="sender">{{ sender }}</li>
        </ul>
        <form v-if="editing === item.id" class="grid gap-2" @submit.prevent="saveEdit">
          <label>{{ t('services.name') }}<UiInput v-model="change.name" maxlength="320" required /></label>
          <SelectField v-model="change.kind" :options="kinds" :label="t('services.kind')" />
          <SelectField
            v-if="change.kind === 'service'"
            v-model="override"
            :options="choices"
            :label="t('services.override')"
          />
          <UiButton type="submit">{{ t('services.save') }}</UiButton>
        </form>
        <UiButton v-else class="justify-self-start" variant="outline" @click="edit(item)">{{
          t('services.edit')
        }}</UiButton>
        <form v-if="editing === item.id" class="grid gap-3" @submit.prevent="regroup">
          <fieldset class="grid gap-2">
            <legend>{{ t('services.senders') }}</legend>
            <label v-for="sender in item.senders" :key="sender" class="flex items-center gap-2">
              <UiCheckbox
                :model-value="selected.includes(sender)"
                @update:model-value="(checked) => toggle(sender, checked === true)"
              /><bdi>{{ sender }}</bdi>
            </label>
          </fieldset>
          <SelectField v-model="group" :options="groups" :label="t('services.destination')" />
          <label v-if="!group"
            >{{ t('services.name') }}<UiInput v-model="newName" required maxlength="80"
          /></label>
          <UiButton type="submit" :disabled="!selected.length">{{
            group ? t('services.join') : t('services.split')
          }}</UiButton>
        </form>
      </article>
      <UiButton v-if="page?.next_cursor" @click="cursor = page.next_cursor">{{
        t('services.next')
      }}</UiButton>
      <UiButton v-if="cursor" @click="cursor = undefined">{{ t('services.first') }}</UiButton>
    </template>
  </div>
</template>
