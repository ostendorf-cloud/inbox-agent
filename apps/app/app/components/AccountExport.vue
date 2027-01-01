<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Download } from '@lucide/vue'

const { t } = useI18n()
</script>

<template>
  <div class="space-y-3">
    <p>{{ t('account.export.text') }}</p>
    <UiButton as-child variant="outline" class="h-auto min-h-11 max-w-full whitespace-normal">
      <!-- The API names the file. -->
      <a href="/v1/me/export" download>
        <Download aria-hidden="true" />
        {{ t('account.export.action') }}
      </a>
    </UiButton>
  </div>
</template>
