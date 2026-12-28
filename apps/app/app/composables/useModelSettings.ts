// SPDX-License-Identifier: Elastic-2.0

import type { Schemas } from '@inbox-agent/api-client'
import type { AiRequest, AiTest, AiSave, AiTarget, AiStatus } from '#ui/ai-settings'

export function useModelSettings() {
  const { $api } = useNuxtApp()
  const session = useSessionStore()
  const state = ref<Schemas['ModelState']>()
  const status = ref<AiStatus>()
  const failed = ref(false)
  function update(value: Schemas['ModelState']) {
    state.value = value
    if (session.me) session.set({ ...session.me, model_configured: value.enabled && !value.exhausted })
  }
  async function load() {
    try {
      update(body(await $api.GET('/v1/me/model')))
      failed.value = false
    } catch {
      failed.value = true
    }
  }
  onMounted(load)
  async function run({ id, subject }: AiRequest, send: () => Promise<{ data?: Schemas['ModelState'] }>) {
    status.value = { id, subject, result: 'pending' }
    try {
      const value = body(await send())
      update(value)
      status.value = { id, subject, result: value.diagnostic ?? 'updated' }
    } catch {
      status.value = { id, subject, result: 'failed' }
      await load()
    }
  }
  return {
    state,
    status,
    failed,
    load,
    save: (r: AiSave) => run(r, () => $api.PUT('/v1/me/model', { body: r.entry })),
    remove: (r: AiRequest) => run(r, () => $api.DELETE('/v1/me/model')),
    enable: (r: AiTarget) =>
      run(r, () => $api.PUT('/v1/me/model/approval', { body: { selection: r.selection } })),
    disable: (r: AiRequest) => run(r, () => $api.DELETE('/v1/me/model/approval')),
    test: (r: AiTest) =>
      run(r, () =>
        $api.POST('/v1/me/model/test', {
          body: 'entry' in r ? { entry: r.entry } : { selection: r.selection },
        }),
      ),
  }
}
