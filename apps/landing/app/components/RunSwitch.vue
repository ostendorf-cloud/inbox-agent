<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
const command = [
  'helm install inbox-agent oci://ghcr.io/ostendorf-cloud/charts/inbox-agent \\',
  '  --namespace inbox-agent --values values.yaml',
].join('\n')
const status = ref<'copied' | 'failed'>()

async function copyCommand() {
  try {
    await navigator.clipboard.writeText(command)
    status.value = 'copied'
  } catch {
    status.value = 'failed'
  }
}
</script>

<template>
  <div>
    <p class="mb-3 text-center text-sm text-muted-foreground">{{ t('run.helmNote') }}</p>
    <pre
      tabindex="0"
      class="overflow-x-auto rounded-lg border bg-card p-4 font-mono text-xs sm:text-sm"
    ><code>{{ command }}</code></pre>
    <div class="mt-2 flex flex-wrap items-center justify-end gap-2">
      <span role="status" class="text-sm">{{
        status === 'copied' ? t('run.copied') : status === 'failed' ? t('run.failed') : ''
      }}</span>
      <UiButton variant="outline" @click="copyCommand">{{ t('run.copy') }}</UiButton>
    </div>
  </div>
</template>
