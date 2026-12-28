<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AppVersion } from '#ui/app-version'

// Both Duxt layouts resolve this footer. The layer has no slot in its legal row.
const duxt = useDuxtConfig()
const localeLink = useDuxtLink()
const consent = useDuxtConsent()
const sidebarFoot = inject(duxtSidebarFootKey, undefined)
const { t } = useI18n()
const legal = computed(() => duxtLegalLinks(duxt.legal, duxt.footer?.legal, (key) => t(key)))

const release = useRuntimeConfig().public.appVersion
const version = computed<AppVersion>(() =>
  release.value
    ? { ...release, kind: 'release', label: t('version.release', { value: release.value }) }
    : { kind: 'build', value: t('version.local'), label: t('version.local') },
)
</script>

<template>
  <footer class="mx-auto mt-16 w-full max-w-(--duxt-container-width) px-4 lg:px-8">
    <div
      class="flex flex-col items-center gap-2 border-t py-5 text-sm text-muted-foreground sm:flex-row sm:justify-between sm:gap-3"
    >
      <NuxtLink :to="localeLink('/')" :aria-label="duxt.title" class="text-foreground sm:flex-1">
        <DuxtBrand size="sm" />
      </NuxtLink>
      <p
        v-if="duxt.poweredBy !== false && duxt.layerVersion"
        class="sm:flex-1 sm:text-center"
        :class="{ 'lg:hidden': sidebarFoot }"
      >
        <a
          :href="duxt.layerHomepage ?? duxt.layerRepository"
          target="_blank"
          rel="noopener"
          class="hover:text-foreground"
        >
          {{ t('duxt.footer.poweredBy') }} <span class="font-medium text-foreground">duxt</span>&nbsp;<span
            class="font-mono"
            >v{{ duxt.layerVersion }}</span
          >
        </a>
      </p>
      <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 sm:flex-1 sm:justify-end">
        <NuxtLink
          v-for="link in legal"
          :key="link.to"
          :to="localeLink(link.to)"
          :data-ss-any="link.to"
          :target="link.external ? '_blank' : undefined"
          :rel="link.external ? 'noopener' : undefined"
          class="hover:text-foreground"
          >{{ link.label }}</NuxtLink
        >
        <CustomAppVersion :version="version" />
        <button
          v-if="consent.connected.value"
          type="button"
          class="cursor-pointer hover:text-foreground"
          @click="consent.open()"
        >
          {{ t('duxt.footer.consent') }}
        </button>
      </div>
    </div>
  </footer>
</template>
