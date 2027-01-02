<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
// A labeled select with a hint. It is the native select, because the other one writes a style
// element at run time, which the policy of the app forbids.
defineProps<{
  label: string
  options: { value: string; label: string; disabled?: boolean }[]
  hint?: string
  invalid?: boolean
  disabled?: boolean
}>()

const model = defineModel<string>({ required: true })
const id = useId()
</script>

<template>
  <UiField>
    <UiFieldLabel :for="id">{{ label }}</UiFieldLabel>
    <div class="relative [&>[data-slot=native-select-wrapper]]:w-full">
      <UiNativeSelect
        :id="id"
        v-model="model"
        :class="['w-full', $slots.icon && 'pl-9']"
        :disabled="disabled"
        :aria-invalid="invalid || undefined"
        :aria-describedby="hint ? `${id}-hint` : undefined"
      >
        <UiNativeSelectOption
          v-for="option in options"
          :key="option.value"
          :value="option.value"
          :disabled="option.disabled"
        >
          {{ option.label }}
        </UiNativeSelectOption>
      </UiNativeSelect>
      <span v-if="$slots.icon" class="pointer-events-none absolute inset-y-0 left-3 flex items-center">
        <slot name="icon" />
      </span>
    </div>
    <UiFieldDescription v-if="hint" :id="`${id}-hint`">{{ hint }}</UiFieldDescription>
  </UiField>
</template>
