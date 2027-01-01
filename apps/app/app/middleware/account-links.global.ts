// SPDX-License-Identifier: Elastic-2.0

// Saved addresses of account controls that were on the settings page.
export default defineNuxtRouteMiddleware((to) => {
  const target = movedSettings(to)
  if (target) return navigateTo(target, { replace: true })
})
