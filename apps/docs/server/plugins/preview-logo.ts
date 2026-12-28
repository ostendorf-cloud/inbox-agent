// SPDX-License-Identifier: Elastic-2.0

// The preview renderer drops the text in the wordmark SVG. Let duxt draw
// the product name with its bundled font instead. The header keeps the SVG.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('nuxt-og-image:context', ({ options }) => {
    if (options.props?.logo) options.props.logo = ''
  })
})
