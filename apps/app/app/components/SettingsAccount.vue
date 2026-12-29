<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { Download } from '@lucide/vue'

const { t } = useI18n()
</script>

<template>
  <CustomSettingsCard :title="t('settings.account.dataTitle')" :description="t('settings.account.dataText')">
    <UiButton as-child variant="outline" class="max-md:h-11">
      <!-- The API names the file. -->
      <a href="/v1/me/export" download>
        <Download aria-hidden="true" />
        {{ t('settings.account.download') }}
      </a>
    </UiButton>
  </CustomSettingsCard>
</template>
