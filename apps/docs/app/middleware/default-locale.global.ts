// SPDX-License-Identifier: Elastic-2.0

// Duxt 0.29.0's catch-all route accepts the redundant prefix even though
// switchLocalePath expects the default language to be unprefixed.
export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.server) return
  if (to.path !== '/en-US' && !to.path.startsWith('/en-US/')) return
  const path = to.path.slice('/en-US'.length) || '/'
  if (path.startsWith('//') || /^\/(en-US|de-DE)(\/|$)/.test(path)) return
  return navigateTo({ path, query: to.query, hash: to.hash }, { replace: true })
})
