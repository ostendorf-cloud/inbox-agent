<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { ChevronRight, GitBranch, Mail } from '@lucide/vue'

// One saved rule or remembered folder. The row opens its panel, the switch acts on its own.
const props = defineProps<{
  name: string
  effect: string
  /** What the person has to know besides the effect, such as that the rule only proposes. */
  state?: string
  mailbox: string
  github?: boolean
  switchLabel?: string
  /** What stands in place of a switch. */
  fixed?: string
  on?: boolean
  busy?: boolean
}>()
const emit = defineEmits<{ open: []; switch: [on: boolean] }>()

const tones = [
  'bg-chart-1/15! text-chart-1!',
  'bg-chart-3/15! text-chart-3!',
  'bg-chart-4/15! text-chart-4!',
  'bg-chart-2/15! text-chart-2!',
]
const tone = computed(() => {
  if (props.github) return 'bg-chart-5/20! text-foreground!'
  let sum = 0
  for (const character of props.name) sum = (sum * 39 + character.codePointAt(0)!) % 65_521
  return tones[sum % tones.length]
})
</script>

<template>
  <li
    data-layout-rows
    class="relative flex min-w-0 items-center gap-3.5 border-t px-4.5 py-3.5 first:rounded-t-lg first:border-t-0 last:rounded-b-lg has-[button[data-row]:hover]:bg-accent/50"
  >
    <CustomMark :color-key="name" :class="['size-9!', tone]">
      <component :is="github ? GitBranch : Mail" class="size-4" />
    </CustomMark>
    <div class="min-w-0 flex-1 wrap-anywhere">
      <button
        type="button"
        data-row
        class="text-left text-sm font-semibold outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset md:text-base"
        @click="emit('open')"
      >
        <bdi>{{ name }}</bdi>
      </button>
      <p class="text-sm text-muted-foreground">
        <bdi>{{ effect }}</bdi>
        <template v-if="state"> · {{ state }}</template>
      </p>
    </div>
    <UiBadge variant="outline" class="max-w-48 max-sm:hidden">
      <bdi class="truncate">{{ mailbox }}</bdi>
    </UiBadge>
    <span v-if="fixed" class="shrink-0 text-sm text-muted-foreground">{{ fixed }}</span>
    <!-- At least 24 px high, the least a target may be. -->
    <UiSwitch
      v-else
      class="relative h-6 w-11 after:absolute after:-inset-2.5 [&>span]:size-5"
      :model-value="on"
      :disabled="busy"
      :aria-label="switchLabel"
      @update:model-value="(value: boolean) => emit('switch', value)"
    />
    <ChevronRight aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
  </li>
</template>
