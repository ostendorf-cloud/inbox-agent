<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AiLabels, AiModel, AiPresentation, AiSelection } from '#ui/ai-settings'
const { t, locale } = useI18n()
const session = useSessionStore()
const { state, status, failed, load, save, remove, enable, disable, test } = useModelSettings()
const labels = computed<AiLabels>(() => ({
  title: t('ai.labels.title'),
  location: t('ai.labels.location'),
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
const regions = computed(() => new Intl.DisplayNames(locale.value, { type: 'region' }))
function withLocation<T extends AiSelection>(selection?: T) {
  if (!selection) return
  const { country } = selection
  return {
    ...selection,
    country: /^[A-Z]{2}$/.test(country) ? regions.value.of(country)! : country || t('ai.unknownLocation'),
  }
}
const disclosure = computed(() => {
  const s = state.value
  if (!s?.effective) return
  return { selection: s.effective, data: t('ai.disclosure') }
})
const presentation = computed<AiPresentation>(() => ({
  purpose: t('ai.purpose'),
  modelHeading: t('ai.choice'),
  connect: t('ai.labels.draft'),
  edit: t('ai.edit'),
  consent: t('ai.disclosure'),
  sharing: {
    heading: t('ai.sharing.title'),
    detailsLabel: t('ai.sharing.more'),
    sent: { label: t('ai.sharing.sent'), items: [t('ai.sharing.sentItems')] },
    replaced: { label: t('ai.sharing.shortened'), items: [t('ai.sharing.shortenedItems')] },
    never: { label: t('ai.sharing.never'), items: [t('ai.sharing.neverItems')] },
    documentation: { href: t('ai.sharing.guide'), label: t('ai.sharing.guideLabel') },
  },
}))
</script>
<template>
  <div v-if="failed" role="alert" class="flex flex-wrap items-center justify-between gap-3">
    <p>{{ t('ai.failed') }}</p>
    <UiButton variant="outline" class="min-h-11" @click="load">{{ t('ai.retry') }}</UiButton>
  </div>
  <!-- The page shows no link in the corner of this card, so the head needs no room for it. On a phone the three groups of the explanation stand below each other. -->
  <CustomAiSettings
    v-else-if="state && session.me"
    class="[&_header]:pt-5! max-sm:[&_header_section>div]:grid-cols-1"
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
    :presentation="presentation"
    @draft="onDraft"
    @save="save"
    @test="test"
    @enable="enable"
    @disable="disable"
    @remove="remove"
  >
    <template v-if="state.exhausted" #consent-status>
      <p role="status">{{ labels.exhausted }}</p>
    </template>
    <template #sharing-details>
      <p>{{ t('ai.disclosure') }}</p>
      <p>{{ labels.editor }}</p>
    </template>
  </CustomAiSettings>
  <div v-else role="status">
    <span class="sr-only">{{ t('states.loading') }}</span><UiSkeleton class="h-48" />
  </div>
</template>
