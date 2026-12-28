<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AppVersion } from '#ui/app-version'

// The links to the imprint and to the privacy policy: the pages of the landing page or own ones of
// the operator. They show when the settings name an address, open in a new tab and are absent otherwise.
const { t } = useI18n()
const { $settings } = useNuxtApp()

const links = computed(() =>
  [
    { href: $settings.imprint_url, label: t('legal.imprint') },
    { href: $settings.privacy_url, label: t('legal.privacy') },
  ].filter((link): link is { href: string; label: string } => link.href !== null),
)

const release = useRuntimeConfig().public.appVersion
const version = computed<AppVersion>(() =>
  release.value
    ? { ...release, kind: 'release', label: t('version.release', { value: release.value }) }
    : { kind: 'build', value: t('version.local'), label: t('version.local') },
)
</script>

<template>
  <nav :aria-label="t('legal.label')">
    <ul class="flex flex-wrap items-center gap-x-4 text-xs text-muted-foreground">
      <li v-for="link in links" :key="link.label">
        <a
          :href="link.href"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-block rounded-sm py-1.5 underline-offset-4 hover:underline"
        >
          {{ link.label }}<span class="sr-only"> {{ t('legal.newTab') }}</span>
        </a>
      </li>
      <li><CustomAppVersion :version="version" /></li>
    </ul>
  </nav>
</template>
