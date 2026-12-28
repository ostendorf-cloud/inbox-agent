<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { themeColor } from '@inbox-agent/theme/browser'

// The files of the site are named with the base path of the running site. The base path is a
// setting of the page and not of the bundle: static-server writes it into the HTML only.
const base = useRuntimeConfig().app.baseURL
const mode = useColorMode()
useHead({
  meta: [{ name: 'theme-color', content: () => themeColor(mode.value) }],
  link: [{ rel: 'icon', type: 'image/svg+xml', href: `${base}favicon.svg` }],
})
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
