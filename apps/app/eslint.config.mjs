// SPDX-License-Identifier: Elastic-2.0

// @ts-check
import theme, { templates } from '@ostendorf-cloud/ui/app/eslint.mjs'
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  theme,
  templates,
  { ignores: ['.output/**', '.nuxt/**', 'coverage/**'] },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': 'allow-with-description' }],
      'vue/no-v-html': 'error',
      // Prettier owns the layout of the templates.
      'vue/html-self-closing': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/html-indent': 'off',
      'vue/html-closing-bracket-newline': 'off',
    },
  },
)
