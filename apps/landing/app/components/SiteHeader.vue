<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t, locale, locales, setLocale } = useI18n()
const localePath = useLocalePath()
const links = useSiteLinks()
const languages = computed(() => locales.value.map(({ code, name }) => ({ code, name: name ?? code })))
const current = computed(() => languages.value.find((item) => item.code === locale.value))
const language = computed({
  get: () => locale.value,
  set: (code: string) => {
    void setLocale(code as typeof locale.value)
  },
})
</script>

<template>
  <!-- Let the controls wrap before the shared header truncates the product name. -->
  <CustomSiteHeader
    v-model="language"
    container-class="max-w-6xl max-sm:[&>a:first-child]:min-w-max!"
    :home-to="localePath('/')"
    :home-label="t('nav.home', { product: t('app.name') })"
    :nav-label="t('nav.label')"
    :docs-url="links.docs ?? ''"
    :docs-label="t('nav.docs')"
    :locales="languages"
    :language-label="t('preferences.languageCurrent', { name: current?.name ?? locale })"
    :theme-label="t('preferences.theme')"
    :light-label="t('theme.light')"
    :dark-label="t('theme.dark')"
    :system-label="t('theme.system')"
  >
    <template #logo>
      <span class="flex items-center gap-2">
        <BrandMark />
        {{ t('app.name') }}
      </span>
    </template>
    <template #controls>
      <UiButton v-if="links.repository" as-child variant="ghost" size="icon">
        <a :href="links.repository" :aria-label="t('nav.repository')" :title="t('nav.repository')">
          <GithubMark />
        </a>
      </UiButton>
      <!-- Keep the fragment boundaries when static-server removes the app link. -->
      <UiButton v-for="href in links.app ? [links.app] : []" :key="href" as-child size="sm">
        <a :href="href" :data-ss-any="href">{{ t('footer.app') }}</a>
      </UiButton>
    </template>
  </CustomSiteHeader>
</template>
