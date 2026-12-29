// SPDX-License-Identifier: Elastic-2.0

import { useQueryCache } from '@pinia/colada'
import { defineStore } from 'pinia'
import { accountClient } from '#ui/accounts'
import { ref } from 'vue'
import { ApiError, type Me } from '@inbox-agent/api-client'

// The session of the person, filled from GET /v1/me.
export const useSessionStore = defineStore('session', () => {
  const me = ref<Me | null>(null)
  const loaded = ref(false)
  let pending: Promise<Me | null> | null = null

  async function read(): Promise<Me | null> {
    const { $api } = useNuxtApp()
    try {
      const { data } = await $api.GET('/v1/me')
      me.value = data ?? null
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error
      me.value = null
    }
    loaded.value = true
    return me.value
  }

  /** Returns the person. Asks the API once, then answers from memory. */
  function load(): Promise<Me | null> {
    if (loaded.value) return Promise.resolve(me.value)
    pending ??= read().finally(() => {
      pending = null
    })
    return pending
  }

  /** Takes over the person as the API returned it after a change. */
  function set(value: Me) {
    me.value = value
  }

  function clearCache() {
    const cache = useQueryCache()
    for (const entry of cache.getEntries()) cache.remove(entry)
  }

  /** Forgets the session and the data that was read with it. */
  function clear() {
    me.value = null
    clearCache()
  }

  /** Forgets who is signed in, so that the next page asks the API. */
  function forget() {
    clear()
    loaded.value = false
  }

  /**
   * Asks the API again. When the person is another one or gone, the data of the one before goes, and
   * so do the notifications of this browser.
   */
  async function refresh(): Promise<Me | null> {
    const before = me.value?.id
    const next = await read()
    if (before && next?.id !== before) {
      clearCache()
      await endSubscription()
    }
    return next
  }

  /** The API said that the session is over. */
  async function expire() {
    clear()
    await endSubscription()
  }

  /**
   * Stops the notifications of this browser, ends the session on the server, then forgets it. Throws
   * when the server does not answer.
   */
  async function signOut() {
    const { $accounts } = useNuxtApp()
    await forgetThisBrowser()
    await accountClient($accounts).DELETE('/v1/sessions/current', {
      params: { header: { Origin: location.origin } },
    })
    clear()
  }

  return { me, load, set, clear, forget, refresh, expire, signOut }
})
