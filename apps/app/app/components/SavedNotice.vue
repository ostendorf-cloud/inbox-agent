<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { SavedEntry } from '@inbox-agent/api-client'

// The notice after a folder was remembered: what counts from now on, and the way to change it.
defineProps<{ entry: SavedEntry; owner: string; folder: string }>()
const { t } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <div class="min-w-0 wrap-anywhere">
    <p>
      {{
        entry.kind === 'rule'
          ? t('done.savedArrival', { owner, folder })
          : t('done.savedFinish', { owner, folder })
      }}
    </p>
    <NuxtLink
      :to="localePath({ path: '/rules', query: savedEntryQuery(entry) })"
      class="inline-flex min-h-6 items-center underline underline-offset-4"
      >{{ t('done.showRule') }}</NuxtLink
    >
  </div>
</template>
