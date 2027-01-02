<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
// A switch at the right of its label and of what it does.
defineProps<{ label: string; hint?: string; disabled?: boolean }>()
const model = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <CustomSettingsRow>
    <UiLabel :for="id" class="font-semibold wrap-anywhere">{{ label }}</UiLabel>
    <p v-if="hint" :id="`${id}-hint`" class="text-sm text-muted-foreground">{{ hint }}</p>
    <template #control>
      <!-- At least 24 px high, the least a target may be. -->
      <UiSwitch
        :id="id"
        v-model="model"
        class="h-6 w-11 [&>span]:size-5"
        :disabled="disabled"
        :aria-describedby="hint ? `${id}-hint` : undefined"
      />
    </template>
  </CustomSettingsRow>
</template>
