// SPDX-License-Identifier: Elastic-2.0

import { themeColor } from '@inbox-agent/theme/browser'

export default defineNuxtPlugin(() => {
  const mode = useColorMode()
  useHead({
    meta: [{ name: 'theme-color', content: () => themeColor(mode.value) }],
  })
})
