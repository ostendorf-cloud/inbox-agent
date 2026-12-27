<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const links = useSiteLinks()

const commands = computed(() => {
  const clone = links.value.repository ? [`git clone ${links.value.repository}`, 'cd inbox-agent'] : []
  return {
    docker: [...clone, 'docker compose --profile app up --build --detach'].join('\n'),
    podman: [...clone, 'podman compose --profile app up --build --detach'].join('\n'),
    helm: [
      'helm install inbox-agent oci://ghcr.io/ostendorf-cloud/charts/inbox-agent \\',
      '  --namespace inbox-agent --values values.yaml',
    ].join('\n'),
  }
})
const ways = [
  { value: 'docker', label: 'run.docker', note: 'run.composeNote' },
  { value: 'podman', label: 'run.podman', note: 'run.composeNote' },
  { value: 'helm', label: 'run.helm', note: 'run.helmNote' },
] as const
</script>

<template>
  <UiTabs default-value="docker">
    <UiTabsList :aria-label="t('run.label')" class="mx-auto h-auto max-w-full">
      <UiTabsTrigger
        v-for="way in ways"
        :key="way.value"
        :value="way.value"
        class="min-h-11 px-2 whitespace-normal sm:px-4 sm:whitespace-nowrap"
      >
        {{ t(way.label) }}
      </UiTabsTrigger>
    </UiTabsList>
    <UiTabsContent v-for="way in ways" :key="way.value" :value="way.value">
      <pre
        tabindex="0"
        class="overflow-x-auto rounded-lg border bg-card p-4 font-mono text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm"
      ><code>{{ commands[way.value] }}</code></pre>
      <p class="mt-2 text-center text-sm text-muted-foreground">{{ t(way.note) }}</p>
    </UiTabsContent>
  </UiTabs>
</template>
