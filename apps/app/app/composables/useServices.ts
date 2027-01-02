// SPDX-License-Identifier: Elastic-2.0

import { useQuery } from '@pinia/colada'
import type { Schemas } from '@inbox-agent/api-client'

export function useServices() {
  const { t } = useI18n()
  const route = useRoute()
  const router = useRouter()
  const { $api } = useNuxtApp()
  const notify = useNotify()
  const { updateMailbox, changeService } = useMutations()
  const localePath = useLocalePath()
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
  /** A service can be gone after a change. The heading of the preview always stands there. */
  async function focus(id = 'services-preview') {
    await nextTick()
    document.getElementById(document.getElementById(id) ? id : 'services-preview')?.focus()
  }
  async function regroup() {
    if (changeService.isLoading.value) return
    const changed = editing.value
    try {
      await changeService.mutateAsync({
        mailbox_id: id.value,
        service_id: changed,
        regroup: {
          senders: selected.value,
          ...(group.value ? { destination: group.value } : { name: newName.value }),
        },
      })
      notify.success(t('services.saved'))
      if (editing.value !== changed) return
      editing.value = ''
      void focus()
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
    void focus('service-name')
  }
  function close() {
    const id = editing.value
    editing.value = ''
    void focus(`edit-${id}`)
  }
  /** Gives up what was typed. The next edit starts from the saved values. */
  function cancel() {
    if (!changeService.isLoading.value) close()
  }
  async function saveEdit() {
    if (changeService.isLoading.value) return
    const saved = editing.value
    try {
      await changeService.mutateAsync({
        mailbox_id: id.value,
        service_id: saved,
        edit: { ...change.value, folder_override: change.value.kind === 'service' ? override.value : '' },
      })
      // Another service can be open by now, and its input is not saved.
      if (editing.value === saved) close()
      notify.success(t('services.saved'))
    } catch (error) {
      notify.failure(error)
    }
  }
  /** Another page starts at the heading, because the button that was used can be gone. */
  function turn(next?: string) {
    cursor.value = next
    void focus()
  }
  const loading = computed(
    () => boxes.status.value === 'pending' || (preview.isLoading.value && preview.status.value === 'pending'),
  )
  function find() {
    void router.replace({
      query: route.query,
      hash: search.value ? '#' + encodeURIComponent(search.value) : '',
    })
  }
  return {
    boxes,
    preview,
    box,
    id,
    options,
    save,
    page,
    enabled,
    minimum,
    people,
    choices,
    updateMailbox,
    find,
    search,
    editing,
    change,
    kinds,
    override,
    edit,
    saveEdit,
    regroup,
    selected,
    toggle,
    group,
    groups,
    newName,
    cursor,
    cancel,
    turn,
    loading,
    connect: computed(() => localePath('/mailboxes?connect=1')),
  }
}
