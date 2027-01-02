// SPDX-License-Identifier: Elastic-2.0

import type { ActionKind, Schemas } from '@inbox-agent/api-client'

/** What a bulk action does, once its messages are counted. */
export interface BulkPlan {
  /** The action, `confirm` for the proposals of a group or `undo` for what a rule did. */
  kind: ActionKind | 'confirm' | 'undo'
  ids: string[]
  previews?: Record<string, Schemas['ExpectedArchive']>
  kinds: Partial<Record<ActionKind, number>>
}

/** Says how many ids the server refused, once for each reason. */
export function useRefusals() {
  const { t } = useI18n()
  const notify = useNotify()
  return (refused: BulkOutcome['refused'], undo: boolean) => {
    for (const [code, count] of Object.entries(refused)) {
      // There is no proposal to have decided: there is nothing left to undo.
      const key =
        undo && code === 'not_open'
          ? messageKey('undo.notOpen')
          : resultMessageKeys[code as keyof typeof resultMessageKeys]
      notify.problem(t(key, count))
    }
  }
}

/**
 * A bulk action in three steps: read every page and count, ask in a dialog that names the numbers,
 * then send in batches. The dialog confirms exactly the messages that were counted.
 */
export function useBulk() {
  const { t } = useI18n()
  const notify = useNotify()
  const refusals = useRefusals()
  const { decide, actOnMessages, undoActions, refresh } = useMutations()

  const busy = ref(false)
  const plan = ref<BulkPlan | null>(null)
  const open = ref(false)

  /** The button was disabled while counting and lost the focus. */
  async function release(button: Element | null) {
    if (!busy.value) return
    busy.value = false
    await nextTick()
    if (button instanceof HTMLElement && document.activeElement === document.body) button.focus()
  }

  async function prepare(count: () => Promise<BulkPlan>, nothing: string) {
    if (busy.value) return
    const button = document.activeElement
    busy.value = true
    try {
      const next = await count()
      if (next.ids.length === 0) {
        notify.success(nothing)
        refresh('messages')
        return
      }
      plan.value = next
      // The dialog gives the focus back to the button, so the button needs it first.
      await release(button)
      open.value = true
    } catch (error) {
      notify.failure(error)
    } finally {
      await release(button)
    }
  }

  async function run() {
    const current = plan.value
    if (!current) return
    busy.value = true
    const { kind, ids } = current
    const outcome = await sendBatches(
      ids,
      (batch) => {
        const expected = current.previews?.[batch[0] ?? '']
          ? batch.map((id) => current.previews![id]!)
          : undefined
        if (kind === 'confirm') return decide('confirm', batch, expected)
        return kind === 'undo' ? undoActions(batch) : actOnMessages(kind, batch, expected)
      },
      current.previews,
    )
    refresh('messages')
    busy.value = false
    if (outcome.confirmed > 0) {
      notify.success(t(kind === 'undo' ? 'undo.requested' : 'bulk.done', outcome.confirmed))
    }
    refusals(outcome.refused, kind === 'undo')
    if (outcome.unsent > 0) {
      notify.problem(t('bulk.unsent', outcome.unsent))
      notify.failure(outcome.error)
    }
  }

  return { busy, plan, open, prepare, run }
}

type Selection = Map<string, import('@inbox-agent/api-client').Message>
export const doneSelection: InjectionKey<Selection> = Symbol('doneSelection')

export function useDoneSelection() {
  const selected = inject(doneSelection, null)
  const read = useMessagePageReader()
  const notify = useNotify()
  async function select(date: string, filters: MessageFilter[]) {
    if (!selected) return
    try {
      for (const filter of filters) {
        const messages = await walkPages((cursor) => read(date, filter, batchSize, cursor))
        for (const m of messages)
          if (m.in_inbox && m.done && m.action?.state !== 'confirmed') selected.set(m.id, m)
      }
    } catch (error) {
      notify.failure(error)
    }
  }
  return { selected, select }
}
