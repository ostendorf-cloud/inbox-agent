<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { DoneTiming, Message } from '@inbox-agent/api-client'

// The deliberate choice of a folder for one mail, and whether it counts for the next ones too.
const props = defineProps<{ message: Message }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const localePath = useLocalePath()
const { choose, pending } = useDone()
const words = useRuleWords()

const folder = ref('')
const ready = ref(false)
const remember = ref(false)
const timing = ref<DoneTiming>('finish')
const failure = ref('')

const preference = computed(() => props.message.done?.preference)
const rule = computed(() => props.message.done?.arrival_rule)
const key = computed(() => messageKeyOf(props.message))
const owner = computed(() => (key.value ? words.key(key.value.kind, key.value.value) : ''))

watch(
  open,
  (value) => {
    if (!value) return
    const arrival = rule.value?.automatic ? rule.value : undefined
    const saved = arrival ?? (preference.value?.enabled ? preference.value : undefined)
    folder.value = (saved ?? preference.value ?? rule.value)?.folder ?? ''
    remember.value = !!saved
    timing.value = arrival ? 'arrival' : 'finish'
    failure.value = ''
  },
  { immediate: true },
)

const choice = computed(() => finishChoice(props.message, folder.value, remember.value, timing.value))
// Another rule that matches first keeps selecting its own folder.
const earlier = computed(
  () =>
    remember.value &&
    timing.value === 'finish' &&
    props.message.done?.source === 'rule' &&
    props.message.rule_id !== rule.value?.id,
)

async function submit() {
  if (pending.value || !ready.value) return
  failure.value = ''
  const refused = await choose(props.message, choice.value, owner.value)
  if (refused) failure.value = refused
  else open.value = false
}
</script>

<template>
  <FormPanel
    v-model:open="open"
    :title="t('done.submit')"
    :description="
      [message.subject || t('message.noSubject'), message.sender_name || message.sender_address].join(' · ')
    "
    :submit-label="t('done.submit')"
    :busy="pending || !ready"
    :failure="failure"
    @submit="submit"
  >
    <FolderField
      v-model="folder"
      v-model:ready="ready"
      no-junk
      :mailbox-id="message.mailbox_id"
      :sender="message.sender_name"
      :address="message.sender_address"
      :archive="message.done?.archive_folder"
    />
    <SwitchRow
      v-if="owner"
      v-model="remember"
      :label="t('done.remember', { owner })"
      :hint="t('done.rememberHint')"
    />
    <template v-if="remember">
      <TimingField v-model="timing" />
      <p v-if="choice.replaces" class="text-sm">
        {{
          timing === 'arrival'
            ? t('done.replacesFolder', { folder: preference?.folder })
            : t('done.replacesRule', { folder: rule?.folder })
        }}
      </p>
      <p v-if="earlier" class="text-sm">
        {{ t('done.earlierRule', { folder: message.done?.folder }) }}
        <NuxtLink
          :to="localePath({ path: '/rules', query: { rule: message.rule_id } })"
          class="underline underline-offset-4"
          >{{ t('done.showRule') }}</NuxtLink
        >
      </p>
    </template>
  </FormPanel>
</template>
