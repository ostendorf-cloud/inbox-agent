// SPDX-License-Identifier: Elastic-2.0

import { useMutation, useQueryCache } from '@pinia/colada'
import { ApiError, type ActionKind, type Schemas } from '@inbox-agent/api-client'

/** Every change the app makes. A change refreshes the reads it touches. */
export function useMutations() {
  const { $api } = useNuxtApp()
  const cache = useQueryCache()

  function refresh(...roots: string[]) {
    for (const root of roots) void cache.invalidateQueries({ key: [root] })
  }

  // The list of folders is kept for a while. A refusal tells that it is out of date.
  function checkFolders(error: unknown) {
    if (error instanceof ApiError && error.code === 'folder_unavailable') refresh('folders')
  }

  const updateMe = useMutation({
    mutation: async (changes: Schemas['MeUpdate']) => body(await $api.PATCH('/v1/me', { body: changes })),
    // The day of a message depends on the time zone.
    onSettled: () => refresh('messages'),
  })

  const createMailbox = useMutation({
    mutation: async (input: Schemas['MailboxCreate']) =>
      body(await $api.POST('/v1/mailboxes', { body: input })),
    onSettled: () => refresh('mailboxes', 'messages'),
  })

  const updateMailbox = useMutation({
    mutation: async (input: { id: string; changes: Schemas['MailboxUpdate'] }) =>
      body(
        await $api.PATCH('/v1/mailboxes/{mailbox_id}', {
          params: { path: { mailbox_id: input.id } },
          body: input.changes,
        }),
      ),
    onSettled: () => refresh('mailboxes', 'messages'),
  })

  const deleteMailbox = useMutation({
    mutation: async (id: string) => {
      await $api.DELETE('/v1/mailboxes/{mailbox_id}', { params: { path: { mailbox_id: id } } })
    },
    onSettled: () => refresh('mailboxes', 'messages'),
  })

  const retrySummary = useMutation({
    mutation: async (id: string) => {
      await $api.POST('/v1/messages/{message_id}/retry-summary', { params: { path: { message_id: id } } })
    },
    onSettled: () => cache.invalidateQueries({ key: ['messages'] }),
  })

  const syncMailbox = useMutation({
    mutation: async (id: string) => {
      await $api.POST('/v1/mailboxes/{mailbox_id}/sync', { params: { path: { mailbox_id: id } } })
    },
  })

  /** Confirms or dismisses up to 100 proposals. The caller refreshes after the last batch. */
  async function decide(
    decision: 'confirm' | 'dismiss',
    ids: string[],
    expected_archives?: Schemas['ExpectedArchive'][],
  ) {
    return body(await $api.POST(`/v1/actions/${decision}`, { body: { ids, expected_archives } })).items
  }

  /** The same action for up to 100 messages. The caller refreshes after the last batch. */
  async function actOnMessages(
    kind: ActionKind,
    messageIds: string[],
    expected_archives?: Schemas['ExpectedArchive'][],
  ) {
    return body(
      await $api.POST('/v1/actions', { body: { kind, message_ids: messageIds, expected_archives } }),
    ).items
  }

  /** Undoes up to 100 actions of rules. The caller refreshes after the last batch. */
  async function undoActions(ids: string[]) {
    return body(await $api.POST('/v1/actions/undo', { body: { ids } })).items
  }

  const decideOne = useMutation({
    mutation: async (input: {
      decision: 'confirm' | 'dismiss'
      id: string
      expected?: Schemas['ExpectedArchive']
    }) => (await decide(input.decision, [input.id], input.expected ? [input.expected] : undefined))[0],
    onSettled: () => refresh('messages'),
  })

  const actOnMessage = useMutation({
    mutation: async (input: { id: string; action: Schemas['ActionCreate'] }) =>
      body(
        await $api.POST('/v1/messages/{message_id}/actions', {
          params: { path: { message_id: input.id } },
          body: input.action,
        }),
      ),
    onSettled: () => refresh('messages'),
  })

  const startScan = useMutation({
    mutation: async (id: string) =>
      body(await $api.POST('/v1/mailboxes/{mailbox_id}/scan', { params: { path: { mailbox_id: id } } })),
    onSettled: () => refresh('cleanup'),
  })

  const stopScan = useMutation({
    mutation: async (id: string) => {
      await $api.POST('/v1/mailboxes/{mailbox_id}/scan/stop', { params: { path: { mailbox_id: id } } })
    },
    onSettled: () => refresh('cleanup'),
  })

  /** A preview changes nothing, so nothing is read again. */
  const previewCleanup = useMutation({
    mutation: async (input: { id: string; cleanup: Schemas['CleanupCreate'] }) =>
      body(
        await $api.POST('/v1/mailboxes/{mailbox_id}/cleanups', {
          params: { path: { mailbox_id: input.id } },
          body: input.cleanup,
        }),
      ),
  })

  // A proposal and a draft change nothing that the app reads, so nothing is read again.
  const proposeReply = useMutation({
    mutation: async (input: { id: string; note: string }) =>
      body(
        await $api.POST('/v1/messages/{message_id}/reply-proposals', {
          params: { path: { message_id: input.id } },
          body: input.note.trim() ? { note: input.note } : {},
        }),
      ),
  })

  const confirmCleanup = useMutation({
    mutation: async (id: string) =>
      body(await $api.POST('/v1/cleanups/{cleanup_id}/confirm', { params: { path: { cleanup_id: id } } })),
    onSettled: () => refresh('cleanup'),
  })

  const undoCleanup = useMutation({
    mutation: async (id: string) => {
      await $api.POST('/v1/cleanups/{cleanup_id}/undo', { params: { path: { cleanup_id: id } } })
    },
    onSettled: () => refresh('cleanup', 'messages'),
  })

  const changeSort = useMutation({
    mutation: async (
      input: { mailbox_id: string } & (
        { action: 'scan' } | { action: 'confirm' | 'stop' | 'undo'; sort_id: string }
      ),
    ) => {
      const { mailbox_id } = input
      if (input.action === 'scan')
        await $api.POST('/v1/mailboxes/{mailbox_id}/archive-sorts', { params: { path: { mailbox_id } } })
      else
        await $api.POST(`/v1/mailboxes/{mailbox_id}/archive-sorts/{sort_id}/${input.action}`, {
          params: { path: { mailbox_id, sort_id: input.sort_id } },
        })
    },
    onSettled: () => refresh('cleanup', 'services', 'folders'),
  })

  const changeService = useMutation({
    mutation: async (
      input: { mailbox_id: string; service_id: string } & (
        { edit: Schemas['ServiceChange'] } | { regroup: Schemas['Regroup'] }
      ),
    ) => {
      const params = { path: { mailbox_id: input.mailbox_id, service_id: input.service_id } }
      if ('edit' in input)
        await $api.PATCH('/v1/mailboxes/{mailbox_id}/services/{service_id}', { params, body: input.edit })
      else
        await $api.POST('/v1/mailboxes/{mailbox_id}/services/{service_id}/regroup', {
          params,
          body: input.regroup,
        })
    },
    onSettled: () => refresh('services', 'messages'),
  })

  const stopCleanup = useMutation({
    mutation: async (id: string) =>
      body(await $api.POST('/v1/cleanups/{cleanup_id}/stop', { params: { path: { cleanup_id: id } } })),
    onSettled: () => refresh('cleanup'),
  })

  const createDraft = useMutation({
    mutation: async (input: { id: string; text: string }) =>
      body(
        await $api.POST('/v1/messages/{message_id}/drafts', {
          params: { path: { message_id: input.id } },
          body: { text: input.text },
        }),
      ),
  })

  // A change of the rules changes proposals and groups of stored mail.
  const changedRules = () => refresh('rules', 'rule-suggestions', 'messages', 'done-folders')

  const createRule = useMutation({
    mutation: async (input: Schemas['RuleCreate']) => body(await $api.POST('/v1/rules', { body: input })),
    onSettled: changedRules,
  })

  const updateRule = useMutation({
    mutation: async (input: { id: string; rule: Schemas['RuleInput'] }) =>
      body(
        await $api.PUT('/v1/rules/{rule_id}', {
          params: { path: { rule_id: input.id } },
          body: input.rule,
        }),
      ),
    onSettled: changedRules,
  })

  const deleteRule = useMutation({
    mutation: async (id: string) => {
      await $api.DELETE('/v1/rules/{rule_id}', { params: { path: { rule_id: id } } })
    },
    onSettled: changedRules,
  })

  const moveRule = useMutation({
    mutation: async (input: { id: string; index: number }) =>
      body(
        await $api.POST('/v1/rules/{rule_id}/move', {
          params: { path: { rule_id: input.id } },
          body: { index: input.index },
        }),
      ),
    onSettled: changedRules,
  })

  const switchRule = useMutation({
    mutation: async (input: { id: string; change: 'switch-on' | 'switch-off' | 'continue' }) =>
      body(
        await $api.POST(`/v1/rules/{rule_id}/${input.change}`, {
          params: { path: { rule_id: input.id } },
        }),
      ),
    onError: checkFolders,
    onSettled: changedRules,
  })

  const convertRule = useMutation({
    mutation: async (input: { id: string; conversion: Schemas['Conversion'] }) =>
      body(
        await $api.POST('/v1/rules/{rule_id}/convert', {
          params: { path: { rule_id: input.id } },
          body: input.conversion,
        }),
      ),
    onError: checkFolders,
    onSettled: changedRules,
  })

  const updateDoneFolder = useMutation({
    mutation: async (input: { id: string; changes: Schemas['DoneFolderUpdate'] }) =>
      body(
        await $api.PATCH('/v1/done-folders/{done_folder_id}', {
          params: { path: { done_folder_id: input.id } },
          body: input.changes,
        }),
      ),
    onError: checkFolders,
    onSettled: () => refresh('done-folders', 'messages', 'cleanup'),
  })

  // The entry itself is not read again: it is gone, and its panel is still closing.
  function endedDoneFolder() {
    void cache.invalidateQueries({ key: ['done-folders', 'list'] })
    refresh('rules', 'rule-suggestions', 'messages', 'cleanup')
  }

  const deleteDoneFolder = useMutation({
    mutation: async (id: string) => {
      await $api.DELETE('/v1/done-folders/{done_folder_id}', { params: { path: { done_folder_id: id } } })
    },
    onSettled: endedDoneFolder,
  })

  const convertDoneFolder = useMutation({
    mutation: async (input: { id: string; conversion: Schemas['Conversion'] }) =>
      body(
        await $api.POST('/v1/done-folders/{done_folder_id}/convert', {
          params: { path: { done_folder_id: input.id } },
          body: input.conversion,
        }),
      ),
    onError: checkFolders,
    onSettled: endedDoneFolder,
  })

  const createRuleRun = useMutation({
    mutation: async (input: { ruleId: string; mailboxId: string; services?: boolean }) =>
      body(
        await $api.POST('/v1/rules/{rule_id}/runs', {
          params: { path: { rule_id: input.ruleId } },
          body: { mailbox_id: input.mailboxId, ...(input.services ? { preview_services: true } : {}) },
        }),
      ),
    onSettled: () => refresh('cleanup'),
  })

  const changeRuleRun = useMutation({
    mutation: async (input: { id: string; change: 'confirm' | 'stop' | 'undo' }) =>
      body(
        await $api.POST(`/v1/rule-runs/{run_id}/${input.change}`, {
          params: { path: { run_id: input.id } },
        }),
      ),
    onSettled: () => refresh('cleanup', 'messages'),
  })

  const dismissSuggestion = useMutation({
    mutation: async (id: string) => {
      await $api.POST('/v1/rule-suggestions/{suggestion_id}/dismiss', {
        params: { path: { suggestion_id: id } },
      })
    },
    onSettled: () => refresh('rule-suggestions'),
  })

  const createFolder = useMutation({
    mutation: async (input: { mailboxId: string; folder: Schemas['FolderCreate'] }) =>
      body(
        await $api.POST('/v1/mailboxes/{mailbox_id}/folders', {
          params: { path: { mailbox_id: input.mailboxId } },
          body: input.folder,
        }),
      ),
    onSettled: () => refresh('folders'),
  })

  const createPushSubscription = useMutation({
    mutation: async (input: Schemas['PushSubscriptionCreate']) =>
      body(await $api.POST('/v1/push-subscriptions', { body: input })),
    onSettled: () => refresh('push'),
  })

  const deletePushSubscription = useMutation({
    mutation: async (id: string) => {
      await $api.DELETE('/v1/push-subscriptions/{subscription_id}', {
        params: { path: { subscription_id: id } },
      })
    },
    onSettled: () => refresh('push'),
  })

  return {
    createPushSubscription,
    deletePushSubscription,
    refresh,
    startScan,
    stopScan,
    previewCleanup,
    confirmCleanup,
    stopCleanup,
    undoCleanup,
    changeSort,
    changeService,
    proposeReply,
    createDraft,
    createRule,
    updateRule,
    deleteRule,
    moveRule,
    dismissSuggestion,
    switchRule,
    convertRule,
    updateDoneFolder,
    deleteDoneFolder,
    convertDoneFolder,
    createRuleRun,
    changeRuleRun,
    undoActions,
    createFolder,
    updateMe,
    createMailbox,
    updateMailbox,
    deleteMailbox,
    retrySummary,
    syncMailbox,
    decide,
    actOnMessages,
    decideOne,
    actOnMessage,
  }
}
