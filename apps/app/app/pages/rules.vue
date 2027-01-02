<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { CircleAlert, FolderHeart, GitBranch, Lightbulb, ListFilter } from '@lucide/vue'
import { ApiError, type DoneFolder, type Rule } from '@inbox-agent/api-client'

const { t } = useI18n()
useHead({ title: () => t('nav.rules') })
const route = useRoute()
const router = useRouter()
const notify = useNotify()
const words = useRuleWords()
const { number } = useFormat()
const { switchRule, updateDoneFolder } = useMutations()

const rulesQuery = useRulesQuery()
const foldersQuery = useDoneFoldersQuery()
const suggestionsQuery = useSuggestionsQuery()
const mailboxesQuery = useMailboxesQuery()
const runsQuery = useRuleRunsQuery()
const queries = [rulesQuery, foldersQuery, suggestionsQuery, mailboxesQuery, runsQuery]
const runs = computed(() => runsQuery.data.value ?? [])
const rules = computed(() => rulesQuery.data.value ?? [])
const folders = computed(() => foldersQuery.data.value?.pages.flatMap((page) => page.items) ?? [])
const suggestions = computed(() => suggestionsQuery.data.value ?? [])
const mailboxes = computed(() => mailboxesQuery.data.value ?? [])
// "No rules yet" is only true when every list is read.
const status = computed<ViewStatus>(() => {
  const read = [rulesQuery, foldersQuery]
  const filled = rules.value.length + folders.value.length > 0
  // A failed refresh or next page keeps what is there.
  if (read.some((query) => query.status.value === 'error' && !(filled && query.data.value))) return 'error'
  if (read.some((query) => query.status.value === 'pending')) return 'loading'
  if (filled) return 'content'
  return pickViewStatus(suggestionsQuery.status.value, 0)
})
// A failed next page leaves the list right and shows its error there. After a failed refresh the list
// can be out of date, so its error stands above with the others until the list is read again.
const nextPageError = shallowRef<unknown>()
const nextPageFailed = computed(
  () => !!foldersQuery.error.value && foldersQuery.error.value === nextPageError.value,
)
const refreshFailed = computed(() => !!foldersQuery.error.value && !nextPageFailed.value)
const error = computed(() =>
  queries
    .filter((query) => query !== foldersQuery || refreshFailed.value)
    .map((query) => query.error.value)
    .find(Boolean),
)
async function loadMore() {
  if (foldersQuery.isLoading.value) return
  if (refreshFailed.value) {
    await foldersQuery.refetch()
    if (refreshFailed.value) return notify.failure(foldersQuery.error.value)
  }
  try {
    await foldersQuery.loadNextPage({ throwOnError: true })
  } catch (failure) {
    nextPageError.value = failure
  }
}

function retry() {
  for (const query of queries) void query.refetch()
}

// A panel gives the focus back to its row, which a deleted rule then takes along.
watch([rules, folders], async () => {
  const focused = document.activeElement
  await nextTick()
  if (focused && !focused.isConnected && document.activeElement === document.body) focusPage()
})

// The address names the open entry, so a link leads to its panel, also after a reload.
const ruleId = computed(() => String(route.query.rule ?? ''))
const folderId = computed(() => String(route.query.folder ?? ''))
const folderQuery = useDoneFolderQuery(folderId)
const rule = computed(() => rules.value.find((entry) => entry.id === ruleId.value))
const gone = computed(
  () =>
    (!!ruleId.value && rulesQuery.status.value === 'success' && !rule.value) ||
    (!!folderId.value &&
      folderQuery.error.value instanceof ApiError &&
      folderQuery.error.value.status === 404),
)
const unread = computed(() => (folderId.value && !gone.value ? folderQuery.error.value : undefined))
function show(query: { rule?: string; folder?: string }) {
  return router.push({ query: { ...route.query, rule: undefined, folder: undefined, ...query } })
}
// The panel keeps its last entry while it slides out.
const shownRule = shallowRef<Rule>()
const shownFolder = shallowRef<DoneFolder>()
watch(rule, (entry) => entry && (shownRule.value = entry), { immediate: true })
watch(folderQuery.data, (entry) => entry && (shownFolder.value = entry), { immediate: true })
const ruleOpen = computed({
  get: () => !!rule.value,
  set: (open) => {
    if (!open) void router.replace({ query: { ...route.query, rule: undefined } })
  },
})
const folderOpen = computed({
  get: () => !!folderId.value && folderQuery.data.value?.id === folderId.value,
  set: (open) => {
    if (!open) void router.replace({ query: { ...route.query, folder: undefined } })
  },
})

const creating = ref(false)
const githubOpen = ref(false)
// The entry of the menu that opened the dialog is gone. The button of the menu is still there.
function leaveGitHub(event: Event) {
  event.preventDefault()
  focusPage()
}
const sendersOpen = ref(false)
const suggestionsOpen = ref(false)
const switched = ref<Rule | null>(null)
const switching = ref(false)

const mailbox = (id?: string) =>
  id ? (mailboxes.value.find((box) => box.id === id)?.name ?? '') : t('rules.anyMailbox')

function state(entry: Rule): string | undefined {
  if (entry.held_count) return t('rules.state.held', { count: number(entry.held_count) })
  return entry.automatic || entry.action === 'keep' ? undefined : t('rules.state.proposes')
}

async function switchTo(entry: Rule, on: boolean) {
  if (on) {
    switched.value = entry
    switching.value = true
    return
  }
  try {
    await switchRule.mutateAsync({ id: entry.id, change: 'switch-off' })
    notify.success(t('rules.automatic.switchedOff'))
  } catch (failure) {
    notify.failure(failure)
  }
}

async function enable(entry: DoneFolder, enabled: boolean) {
  try {
    await updateDoneFolder.mutateAsync({ id: entry.id, changes: { enabled } })
    notify.success(enabled ? t('rules.folders.switchedOn') : t('rules.folders.switchedOff'))
  } catch (failure) {
    notify.failure(failure)
    // The panel names the folder that is gone and offers the others.
    if (failure instanceof ApiError && failure.code === 'folder_unavailable') void show({ folder: entry.id })
  }
}
</script>

<template>
  <CustomPageFrame kind="full">
    <ViewFrame
      :title="t('nav.rules')"
      :description="t('rules.intro')"
      :status="status"
      :error="error"
      :empty-title="t('rules.empty.title')"
      :empty-text="t('rules.empty.text')"
      @retry="retry"
    >
      <template #filters>
        <UiDropdownMenu v-if="status === 'content' || status === 'empty'" :modal="false">
          <UiDropdownMenuTrigger as-child>
            <UiButton data-page-action="beside" class="max-md:h-11">{{ t('rules.new') }}</UiButton>
          </UiDropdownMenuTrigger>
          <UiDropdownMenuContent align="end">
            <UiDropdownMenuItem class="min-h-9 max-md:min-h-11" @select="creating = true">
              <ListFilter aria-hidden="true" />
              {{ t('rules.menu.own') }}
            </UiDropdownMenuItem>
            <UiDropdownMenuItem class="min-h-9 max-md:min-h-11" @select="githubOpen = true">
              <GitBranch aria-hidden="true" />
              {{ t('rules.github.title') }}
            </UiDropdownMenuItem>
            <UiDropdownMenuItem
              v-if="mailboxes.length > 0"
              class="min-h-9 max-md:min-h-11"
              @select="sendersOpen = true"
            >
              <FolderHeart aria-hidden="true" />
              {{ t('rules.menu.senders') }}
            </UiDropdownMenuItem>
            <UiDropdownMenuItem
              v-if="suggestions.length > 0"
              class="min-h-9 max-md:min-h-11"
              @select="suggestionsOpen = true"
            >
              <Lightbulb aria-hidden="true" />
              {{ t('rules.menu.suggestions', { count: suggestions.length }) }}
            </UiDropdownMenuItem>
          </UiDropdownMenuContent>
        </UiDropdownMenu>
      </template>
      <template #empty-action>
        <UiButton class="max-md:h-11" @click="creating = true">{{ t('rules.menu.own') }}</UiButton>
      </template>

      <UiAlert v-if="gone || unread" :variant="unread ? 'destructive' : 'default'" role="alert">
        <CircleAlert />
        <UiAlertDescription>{{ unread ? t(errorMessageKey(unread)) : t('rules.gone') }}</UiAlertDescription>
      </UiAlert>

      <section class="flex flex-col gap-3" aria-labelledby="arrival-title">
        <h2 id="arrival-title" class="px-0.5 text-sm font-semibold">{{ t('rules.groups.arrival') }}</h2>
        <ol v-if="rules.length > 0" class="rounded-lg border bg-card" aria-labelledby="arrival-title">
          <RuleRow
            v-for="entry in rules"
            :key="entry.id"
            :name="words.name(entry)"
            :effect="words.effect(entry)"
            :state="state(entry)"
            :mailbox="mailbox(entry.mailbox_id)"
            :github="isGitHub(entry)"
            :fixed="entry.action === 'keep' ? t('rules.state.always') : undefined"
            :on="entry.automatic"
            :switch-label="t('rules.automatic.named', { name: words.name(entry) })"
            :busy="switchRule.isLoading.value"
            @open="show({ rule: entry.id })"
            @switch="switchTo(entry, $event)"
          />
        </ol>
        <p v-else class="rounded-lg border bg-card p-4.5 text-sm text-muted-foreground">
          {{ t('rules.groups.noArrival') }}
        </p>
      </section>

      <section class="flex flex-col gap-3" aria-labelledby="finish-title">
        <div class="flex items-baseline justify-between gap-3 px-0.5">
          <h2 id="finish-title" class="text-sm font-semibold">{{ t('rules.groups.finish') }}</h2>
          <p class="text-xs font-semibold max-sm:hidden">{{ t('rules.groups.finishNote') }}</p>
        </div>
        <ul v-if="folders.length > 0" class="rounded-lg border bg-card" aria-labelledby="finish-title">
          <RuleRow
            v-for="entry in folders"
            :key="entry.id"
            :name="words.key(entry.key_kind, entry.key_value)"
            :effect="t('rules.name.into', { folder: entry.folder })"
            :state="entry.enabled ? undefined : t('rules.state.off')"
            :mailbox="mailbox(entry.mailbox_id)"
            :on="entry.enabled"
            :switch-label="t('rules.folders.named', { name: words.key(entry.key_kind, entry.key_value) })"
            :busy="updateDoneFolder.isLoading.value"
            @open="show({ folder: entry.id })"
            @switch="enable(entry, $event)"
          />
        </ul>
        <p v-else class="rounded-lg border bg-card p-4.5 text-sm text-muted-foreground">
          {{ t('rules.groups.noFinish') }}
        </p>
        <UiAlert v-if="nextPageFailed" variant="destructive" role="alert">
          <CircleAlert />
          <UiAlertDescription>{{ t(errorMessageKey(nextPageError)) }}</UiAlertDescription>
        </UiAlert>
        <div v-if="foldersQuery.hasNextPage.value">
          <!-- A disabled button loses the focus. -->
          <UiButton
            variant="outline"
            size="sm"
            class="aria-disabled:opacity-50 max-md:h-11"
            :aria-disabled="foldersQuery.isLoading.value"
            @click="loadMore"
          >
            {{ t('day.group.loadMore') }}
          </UiButton>
        </div>
      </section>

      <template #dialogs>
        <RulePanel v-model:open="creating" />
        <RulePanel
          v-if="shownRule"
          v-model:open="ruleOpen"
          :rule="shownRule"
          :rules="rules"
          :runs="runs"
          :mailboxes="mailboxes"
        />
        <DoneFolderPanel
          v-if="shownFolder"
          v-model:open="folderOpen"
          :entry="shownFolder"
          :mailbox="mailboxes.find((box) => box.id === shownFolder?.mailbox_id)"
        />
        <SuggestionsPanel v-model:open="suggestionsOpen" :suggestions="suggestions" :mailboxes="mailboxes" />
        <SidePanel
          v-model:open="sendersOpen"
          :title="t('rules.menu.senders')"
          :description="t('done.setupHint')"
        >
          <SenderFolders v-for="box in mailboxes" :key="box.id" :mailbox="box" />
        </SidePanel>
        <GitHubRulesDialog v-model:open="githubOpen" @close-auto-focus="leaveGitHub" />
        <AutomaticDialog v-model:open="switching" :rule="switched" />
      </template>
    </ViewFrame>
  </CustomPageFrame>
</template>
