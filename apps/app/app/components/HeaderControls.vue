<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const { language, languages, languageName } = useAppearance()
</script>
<template>
  <CustomHeaderControls
    v-model="language"
    :locales="languages"
    :language-label="t('preferences.languageNow', { name: languageName })"
    :theme-label="t('preferences.theme')"
    :light-label="t('theme.light')"
    :dark-label="t('theme.dark')"
    :system-label="t('theme.system')"
  />
</template>
