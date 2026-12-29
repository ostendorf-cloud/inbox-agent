// SPDX-License-Identifier: Elastic-2.0

import { useQuery } from '@pinia/colada'
export function useArchiveSort(mailboxId: () => string) {
  const { $api } = useNuxtApp()
  const notify = useNotify()
  const { changeSort } = useMutations()
  const query = useQuery({
    key: () => ['cleanup', 'archive-sort', mailboxId()],
    query: async ({ signal }) =>
      body(
        await $api.GET('/v1/mailboxes/{mailbox_id}/archive-sorts', {
          signal,
          params: { path: { mailbox_id: mailboxId() } },
        }),
      )[0] ?? null,
  })
  const job = computed(() => query.data.value)
  const active = computed(
    () => job.value && ['scan', 'resolving', 'running', 'preview', 'undo'].includes(job.value.state),
  )
  const busy = changeSort.isLoading
  async function request(action: 'scan' | 'confirm' | 'stop' | 'undo') {
    if (busy.value) return
    const mailbox_id = mailboxId()
    try {
      if (action === 'scan') await changeSort.mutateAsync({ mailbox_id, action })
      else if (job.value) await changeSort.mutateAsync({ mailbox_id, action, sort_id: job.value.id })
    } catch (error) {
      notify.failure(error)
    }
  }
  return { query, job, active, busy, request }
}
