// SPDX-License-Identifier: Elastic-2.0

import { ref, watch, type Ref } from 'vue'

/**
 * A setting that saves on selection. One request runs at a time. A choice made meanwhile follows, and
 * neither an answer nor a refresh replaces it. After a failure the choice stays for another try.
 */
export function useLatestChoice<T>(options: {
  saved: Readonly<Ref<T>>
  save: (value: T) => Promise<void>
  done?: () => void
}) {
  const choice = ref(options.saved.value) as Ref<T>
  const saving = ref(false)
  const failed = ref(false)
  watch(options.saved, (value) => {
    if (!saving.value && !failed.value) choice.value = value
  })

  async function retry() {
    if (saving.value) return
    saving.value = true
    failed.value = false
    try {
      let sent: T
      do {
        sent = choice.value
        await options.save(sent)
      } while (choice.value !== sent)
      options.done?.()
    } catch {
      failed.value = true
    } finally {
      saving.value = false
    }
    if (!failed.value) choice.value = options.saved.value
  }
  function choose(value: T) {
    choice.value = value
    return retry()
  }
  return { choice, saving, failed, choose, retry }
}
