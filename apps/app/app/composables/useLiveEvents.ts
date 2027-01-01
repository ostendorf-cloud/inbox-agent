// SPDX-License-Identifier: Elastic-2.0

import { useQueryCache } from '@pinia/colada'

/** The reads that an event of the stream makes stale, as prefixes of query keys. */
export const staleKeys = {
  messages: [['messages'], ['rules'], ['rule-suggestions'], ['done-folders']],
  mailboxes: [['mailboxes'], ['messages', 'day']],
  cleanup: [['cleanup']],
} as const

export type StreamEvent = keyof typeof staleKeys

const retryAfter = 10_000
// A sync sends many events in a short time. They lead to one read per second.
const collectFor = 1000

/**
 * Keeps the reads of the app current through the server-sent events of the person. The events
 * carry no content, so the reads run again. After a reconnect everything is read again, because the
 * stream has no replay.
 */
export function useLiveEvents() {
  const session = useSessionStore()
  const cache = useQueryCache()
  let stream: EventSource | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let flush: ReturnType<typeof setTimeout> | undefined
  const waiting = new Set<StreamEvent>()
  let lost = false
  let generation = 0

  function refresh(event: StreamEvent) {
    waiting.add(event)
    flush ??= setTimeout(() => {
      flush = undefined
      for (const name of waiting) {
        for (const key of staleKeys[name]) void cache.invalidateQueries({ key: [...key] })
      }
      waiting.clear()
    }, collectFor)
  }

  function close() {
    generation++
    clearTimeout(flush)
    flush = undefined
    waiting.clear()
    clearTimeout(retry)
    stream?.close()
    stream = null
  }

  // Every reconnect needs a fresh identity check, including those EventSource would
  // otherwise attempt on its own. Never reopen after the layout or session went away.
  async function resume() {
    close()
    lost = true
    if (document.hidden || !session.me) return
    const current = generation
    try {
      const person = await session.refresh()
      if (current === generation && person) open()
    } catch {
      if (current === generation) retry = setTimeout(resume, retryAfter)
    }
  }

  function open() {
    close()
    stream = new EventSource('/v1/events')
    stream.addEventListener('messages', () => refresh('messages'))
    stream.addEventListener('mailboxes', () => refresh('mailboxes'))
    stream.addEventListener('cleanup', () => refresh('cleanup'))
    stream.onopen = () => {
      if (lost) {
        refresh('messages')
        refresh('mailboxes')
        refresh('cleanup')
      }
      lost = false
    }
    stream.onerror = () => {
      close()
      retry = setTimeout(resume, retryAfter)
    }
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    watch(
      () => session.me?.id,
      (id) => (id ? open() : close()),
      { immediate: true },
    )
  })
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('focus', resume)
    close()
  })
}
