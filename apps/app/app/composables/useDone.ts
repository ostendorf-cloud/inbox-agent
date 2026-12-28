// SPDX-License-Identifier: Elastic-2.0

import type { Message } from '@inbox-agent/api-client'

export function useDone() {
  const { $api } = useNuxtApp()
  const { refresh } = useMutations()
  const notify = useNotify()
  const { t } = useI18n()
  const pending = ref(false)
  async function finish(messages: Message[], override?: string, remember = false) {
    const confirmed: string[] = []
    if (pending.value) return confirmed
    pending.value = true
    try {
      for (const batch of batches(messages)) {
        const results = body(
          await $api.POST('/v1/actions', {
            body: {
              kind: 'move',
              message_ids: batch.map((m) => m.id),
              done: batch.map((m) => ({
                folder: override ?? m.done?.folder ?? '',
                override: override !== undefined,
                remember,
              })),
            },
          }),
        ).items
        for (const { id, result } of results) {
          if (taken(result)) {
            if (result === 'confirmed') confirmed.push(id)
            continue
          }
          notify.problem(
            t('done.refused', {
              subject: batch.find((m) => m.id === id)?.subject || t('message.noSubject'),
              reason: t(resultMessageKeys[result], 1),
            }),
          )
        }
      }
    } catch (error) {
      notify.failure(error)
    } finally {
      pending.value = false
      refresh('messages', 'cleanup')
    }
    return confirmed
  }
  return { pending, finish }
}
