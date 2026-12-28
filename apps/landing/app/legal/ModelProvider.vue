<!-- Content, all rights reserved. See NOTICE. -->
<script setup lang="ts">
// A personal model can have a different provider. The German text is binding.
const props = defineProps<{
  locale: string
  /** The setting model_provider_name of the deployment. Empty leaves the paragraph out. */
  name: string
  /** The setting model_provider_country of the deployment. */
  country: string
  localizedCountry: string
}>()

const words = computed(() =>
  props.locale.startsWith('de')
    ? { provider: 'Anbieter des gemeinsamen Modells:', country: 'Land:' }
    : {
        provider: 'Shared model provider:',
        country: 'Country:',
      },
)

// One item or none, and not v-if: static-server removes the element when the variable is empty, and
// the page it sends then agrees with the page the browser renders.
const names = computed(() => (props.name ? [props.name] : []))
// Both markers survive prerendering. Give each its own span for static-server to remove.
const countries = computed(() => [props.country, props.localizedCountry].filter(Boolean))
</script>

<template>
  <p v-for="value in names" :key="value" :data-ss-any="value" data-model-provider>
    {{ words.provider }} {{ value }}.<span v-for="item in countries" :key="item" :data-ss-any="item"
      >{{ ' ' }}{{ words.country }} {{ item }}.</span
    >
  </p>
</template>
