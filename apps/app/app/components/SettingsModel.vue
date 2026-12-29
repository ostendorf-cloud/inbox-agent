<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AiModel, AiLabels, AiSelection } from '#ui/ai-settings'
const { t, locale } = useI18n()
const session = useSessionStore()
const { state, status, failed, load, save, remove, enable, disable, test } = useModelSettings()
const labels = computed<AiLabels>(() => ({
  title: t('ai.labels.title'),
  person: t('ai.labels.person'),
  organization: t('ai.labels.organization'),
  viewer: t('ai.labels.viewer'),
  editor: t('ai.labels.editor'),
  operator: t('ai.labels.operator'),
  missing: t('ai.labels.missing'),
  unavailable: t('ai.labels.unavailable'),
  own: t('ai.labels.own'),
  empty: t('ai.labels.empty'),
  forbidden: t('ai.labels.forbidden'),
  invalid: t('ai.labels.invalid'),
  current: t('ai.labels.current'),
  none: t('ai.labels.none'),
  enable: t('ai.labels.enable'),
  disable: t('ai.labels.disable'),
  off: t('ai.labels.off'),
  on: t('ai.labels.on'),
  waiting: t('ai.labels.waiting'),
  used: t('ai.labels.used'),
  limit: t('ai.labels.limit'),
  unlimited: t('ai.labels.unlimited'),
  exhausted: t('ai.labels.exhausted'),
  stored: t('ai.labels.stored'),
  absent: t('ai.labels.absent'),
  retain: t('ai.labels.retain'),
  required: t('ai.labels.required'),
  protocol: t('ai.labels.protocol'),
  openai: t('ai.labels.openai'),
  claude: t('ai.labels.claude'),
  endpoint: t('ai.labels.endpoint'),
  address: t('ai.labels.address'),
  name: t('ai.labels.name'),
  key: t('ai.labels.key'),
  preset: t('ai.labels.preset'),
  draft: t('ai.labels.draft'),
  test: t('ai.labels.test'),
  selected: t('ai.labels.selected'),
  cost: t('ai.labels.cost'),
  save: t('ai.labels.save'),
  cancel: t('ai.labels.cancel'),
  close: t('ai.labels.close'),
  remove: t('ai.labels.remove'),
  confirm: t('ai.labels.confirm'),
  fallback: t('ai.labels.fallback'),
  pending: t('ai.labels.pending'),
  success: t('ai.labels.success'),
  refused: t('ai.labels.refused'),
  unknown: t('ai.labels.unknown'),
  invalidAddress: t('ai.labels.invalidAddress'),
  unreachable: t('ai.labels.unreachable'),
  schema: t('ai.labels.schema'),
  tools: t('ai.labels.tools'),
  limited: t('ai.labels.limited'),
  truncated: t('ai.labels.truncated'),
  budget: t('ai.labels.budget'),
  inconclusive: t('ai.labels.inconclusive'),
  failed: t('ai.labels.failed'),
  updated: t('ai.labels.updated'),
}))
const presets: AiModel[] = [
  { protocol: 'openai', endpoint: 'https://api.openai.com/v1', name: 'gpt-4.1-mini' },
  { protocol: 'claude', endpoint: 'https://api.anthropic.com/v1', name: 'claude-sonnet-4-5' },
]
const draft = ref<AiModel>()
function onDraft(next?: AiModel) {
  const previous = draft.value
  if (
    previous?.protocol !== next?.protocol ||
    previous?.endpoint !== next?.endpoint ||
    previous?.name !== next?.name
  )
    draft.value = next
}
const policy = computed(() => ({
  edit: true,
  allowOwn: !!state.value?.allowOwn,
  approve: (model: AiModel) => model.endpoint.startsWith('https://'),
}))
const draftDisclosure = computed(() =>
  draft.value
    ? { ...draft.value, provider: new URL(draft.value.endpoint).host, data: t('ai.probe') }
    : undefined,
)
function withLocation<T extends AiSelection>(selection?: T) {
  if (!selection) return
  return { ...selection, country: selection.country || t('ai.unknownLocation') }
}
const disclosure = computed(() => {
  const s = state.value
  if (!s?.effective) return
  const model = s.own ?? s.operator
  if (!model) return
  return { selection: s.effective, data: model.endpoint + ' · ' + t('ai.disclosure') }
})
</script>
<template>
  <UiButton v-if="failed" variant="outline" @click="load">{{ t('ai.retry') }}</UiButton>
  <section v-else-if="state && session.me" class="min-w-0 space-y-3 [overflow-wrap:anywhere]">
    <p v-if="state.exhausted" role="status">{{ labels.exhausted }}</p>
    <CustomAiSettings
      :settings="{
        kind: 'person',
        subject: session.me.id,
        displayName: session.me.name || session.me.email,
        operator: withLocation(state.operator),
        own: withLocation(state.own),
        consent: state.enabled ? state.effective : undefined,
      }"
      :policy="policy"
      :labels="labels"
      :locale="locale"
      :presets="presets"
      :status="status"
      :disclosure="disclosure"
      :draft-disclosure="draftDisclosure"
      @draft="onDraft"
      @save="save"
      @test="test"
      @enable="enable"
      @disable="disable"
      @remove="remove"
    />
  </section>
  <div v-else role="status">
    <span class="sr-only">{{ t('states.loading') }}</span><UiSkeleton class="h-48" />
  </div>
</template>
