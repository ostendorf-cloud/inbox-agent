<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Download } from '@lucide/vue'

const { t } = useI18n()
</script>

<template>
  <AccountView />
  <UiCard>
    <UiCardHeader>
      <h2 class="leading-none font-semibold">{{ t('settings.account.dataTitle') }}</h2>
      <UiCardDescription>{{ t('settings.account.dataText') }}</UiCardDescription>
    </UiCardHeader>
    <UiCardContent>
      <UiButton as-child variant="outline" class="max-md:h-11">
        <!-- The API names the file. -->
        <a href="/v1/me/export" download>
          <Download aria-hidden="true" />
          {{ t('settings.account.download') }}
        </a>
      </UiButton>
    </UiCardContent>
  </UiCard>
</template>
