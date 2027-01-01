<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { Mailbox, RuleSuggestion } from '@inbox-agent/api-client'

// The rules that the earlier decisions of the person suggest. None is added without a click.
const props = defineProps<{ suggestions: RuleSuggestion[]; mailboxes: Mailbox[] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const localePath = useLocalePath()
const notify = useNotify()
const { createRule, dismissSuggestion } = useMutations()

watch(
  () => props.suggestions.length,
  (count) => {
    if (count === 0) open.value = false
  },
)

async function accept(suggestion: RuleSuggestion) {
  try {
    await createRule.mutateAsync(suggestion.rule)
    notify.success(t('rules.form.done'))
  } catch (failure) {
    notify.failure(failure)
  }
}

async function refuse(suggestion: RuleSuggestion) {
  try {
    await dismissSuggestion.mutateAsync(suggestion.id)
    notify.success(t('rules.suggestions.refused'))
  } catch (failure) {
    notify.failure(failure)
  }
}
</script>

<template>
  <SidePanel
    v-model:open="open"
    :title="t('rules.suggestions.title')"
    :description="t('rules.suggestions.text')"
  >
    <ul class="flex flex-col gap-3">
      <li
        v-for="suggestion in suggestions"
        :key="suggestion.id"
        class="flex min-w-0 flex-col gap-3 rounded-lg border p-4"
      >
        <RuleText :rule="suggestion.rule" :mailboxes="mailboxes" />
        <p class="text-sm">{{ t('rules.suggestions.why', { count: suggestion.decisions.length }) }}</p>
        <ul class="flex flex-col gap-1 text-sm">
          <li v-for="decision in suggestion.decisions" :key="decision.message_id" class="break-words">
            <NuxtLink
              :to="localePath(`/messages/${decision.message_id}`)"
              class="inline-block min-h-6 underline underline-offset-4"
            >
              <bdi>{{ decision.subject || t('message.noSubject') }}</bdi>
            </NuxtLink>
            {{ ' ' }}
            <bdi class="text-muted-foreground">{{ decision.sender_name || decision.sender_address }}</bdi>
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            class="max-md:h-11"
            :disabled="createRule.isLoading.value"
            @click="accept(suggestion)"
          >
            {{ t('rules.suggestions.add') }}
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            class="max-md:h-11"
            :disabled="dismissSuggestion.isLoading.value"
            @click="refuse(suggestion)"
          >
            {{ t('rules.suggestions.refuse') }}
          </UiButton>
        </div>
      </li>
    </ul>
  </SidePanel>
</template>
