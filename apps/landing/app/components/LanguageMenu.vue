<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { storeLocale } from '#ui/locale'

// The language control: one icon button with the flag of the current language. It opens a list of the
// languages, each under its own name. The locale is in the path, so a reload shows the same language.
// A choice is stored in the local storage, which the pages without a language in the path read.
const { t, locale, locales, setLocale } = useI18n()

const current = computed(() => locales.value.find((item) => item.code === locale.value))
const label = computed(() => t('preferences.languageCurrent', { name: current.value?.name ?? locale.value }))
const choice = computed({
  get: () => locale.value,
  set: (code: string) => {
    storeLocale(code)
    void setLocale(code as typeof locale.value)
  },
})
</script>

<template>
  <UiDropdownMenu>
    <UiDropdownMenuTrigger as-child>
      <UiButton variant="ghost" size="icon" :aria-label="label" :title="label">
        <LocaleFlag :code="locale" />
      </UiButton>
    </UiDropdownMenuTrigger>
    <UiDropdownMenuContent align="end" class="min-w-40">
      <UiDropdownMenuRadioGroup v-model="choice">
        <UiDropdownMenuRadioItem v-for="item in locales" :key="item.code" :value="item.code">
          <LocaleFlag :code="item.code" />
          <span :lang="item.code">{{ item.name }}</span>
        </UiDropdownMenuRadioItem>
      </UiDropdownMenuRadioGroup>
    </UiDropdownMenuContent>
  </UiDropdownMenu>
</template>
