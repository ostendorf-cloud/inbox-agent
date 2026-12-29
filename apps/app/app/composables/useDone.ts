// SPDX-License-Identifier: Elastic-2.0

import type { Message } from '@inbox-agent/api-client'

export function useDone() {
  const { $api } = useNuxtApp()
  const { refresh } = useMutations()
  const notify = useNotify()
  const { t } = useI18n()
  const selected = inject(doneSelection, null)
  const pending = ref(false)
  async function finish(messages: Message[], override?: string, remember = false) {
    if (pending.value) return
    const refused = new Map<keyof typeof resultMessageKeys, number>()
    let refusedCount = 0
    let firstId: string | undefined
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
                ...(override === undefined && m.done?.create ? { create: true } : {}),
                override: override !== undefined,
                remember,
              })),
            },
          }),
        ).items
        for (const { id, result, done } of results) {
          // A collapsed list has no rows to refresh its selected messages.
          const message = selected?.get(id)
          if (result === 'confirmed' || result === 'not_found' || result === 'not_open') {
            selected?.delete(id)
          } else if (message && done) {
            selected?.set(id, { ...message, done })
          }
          if (taken(result)) continue
          firstId ??= id
          refusedCount++
          refused.set(result, (refused.get(result) ?? 0) + 1)
        }
      }
    } catch (error) {
      notify.failure(error)
    } finally {
      pending.value = false
      refresh('messages', 'cleanup')
    }
    for (const [code, count] of refused) {
      const reason = code === 'not_open' ? t('done.notOpen', count) : t(resultMessageKeys[code], count)
      if (refusedCount === 1) {
        const subject = messages.find((m) => m.id === firstId)?.subject || t('message.noSubject')
        notify.problem(t('done.refused', { subject, reason }))
      } else if (
        code === 'destination_changed' ||
        code === 'folder_unavailable' ||
        code === 'mailbox_unavailable' ||
        code === 'sign_in_failed'
      ) {
        notify.problem(t('done.refused', { subject: t('day.list.count', count), reason }))
      } else {
        // The bulk messages already include the count.
        notify.problem(reason)
      }
    }
  }
  return { pending, finish }
}
