// SPDX-License-Identifier: Elastic-2.0

// Duxt 0.29.0 updates its navigation source in a watchEffect. Nuxt 4.7.1
// starts fetching synchronously on a key change, so the new key can hold
// the previous language's titles. Refresh only those trees after the effect.
export default defineNuxtPlugin((app) => {
  app.hook('i18n:localeSwitched', async () => {
    if (app.isHydrating) return
    await nextTick()
    const keys = Object.keys(app._asyncData).filter((key) => key.startsWith('duxt-navigation-'))
    if (keys.length) await app.runWithContext(() => refreshNuxtData(keys))
  })
})
