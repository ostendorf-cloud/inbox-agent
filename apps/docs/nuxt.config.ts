// SPDX-License-Identifier: Elastic-2.0

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { appVersion } from '@inbox-agent/theme/app-version'
import { themeColor } from '@inbox-agent/theme/browser'
import { legalUrls, siteUrl } from './site'

// The base path of the site, without a trailing slash. The theme writes the address of the logo as
// it finds it, so the address carries the base path. The image build sets a placeholder for it,
// which the file server replaces when it starts.
const basePath = (process.env.NUXT_APP_BASE_URL ?? '').replace(/\/+$/, '')

const uiApp = fileURLToPath(new URL('./app', import.meta.resolve('@ostendorf-cloud/ui')))

// The documentation site of Inbox Agent. It extends the duxt layer and reads its pages from the
// docs folder at the root of the repository. The API reference comes from api/openapi.yaml.
export default defineNuxtConfig({
  // The release fixture must not overwrite the local build or its generated types.
  $env: {
    footer: {
      buildDir: '.tmp/footer/.nuxt',
      // The public home page redirects. Exercise the default layout on a fixture route.
      hooks: {
        'pages:extend'(pages) {
          pages.push({
            name: 'footer',
            path: '/footer',
            file: fileURLToPath(new URL('./tests/FooterPage.vue', import.meta.url)),
          })
        },
      },
      nitro: { output: { dir: '.tmp/footer/.output' }, prerender: { routes: ['/footer', '/de-DE/footer'] } },
    },
  },
  appConfig: {
    duxt: {
      ogImage: { accent: themeColor('dark') },
      logo: { src: `${basePath}/wordmark.svg`, srcDark: `${basePath}/wordmark-dark.svg` },
    },
  },

  compatibilityDate: '2026-12-01',
  extends: ['@kirchdev/duxt', '@kirchdev/duxt-api-reference'],
  modules: ['@nuxt/eslint'],
  // Use only the version component. The full UI layer overrides Duxt's font and stores
  // the reader's theme under a different key. Duxt's Tailwind builds the component styles.
  alias: { '#ui': uiApp },
  imports: { transform: { include: [/\/CustomAppVersion\.vue/] } },
  vite: {
    plugins: [
      {
        name: 'docs-version-styles',
        enforce: 'pre',
        async load(id) {
          if (id.endsWith('/@kirchdev/duxt/app/assets/css/duxt.css')) {
            return `${await readFile(id, 'utf8')}\n@source "${uiApp}/components/custom/CustomAppVersion.vue";`
          }
        },
      },
    ],
  },
  devtools: { enabled: false },
  telemetry: false,

  // The preview picture of a page is 1200 by 630 pixels, the size that link previews ask for.
  // A busy machine takes longer than the default to draw a picture during the static build.
  ogImage: { defaults: { width: 1200, height: 630 }, security: { renderTimeout: 120_000 } },

  // The brand tokens, loaded after the layer.
  css: ['@inbox-agent/theme/tokens.css'],

  devServer: {
    host: '127.0.0.1',
    port: 3100,
  },

  // The robots module answers /robots.txt at run time only. The image has no server, so the build
  // writes the file from server/routes/robots.txt.ts. The module refuses to generate a robots.txt
  // under a base path and logs an error while the app writes its own, so it is switched off.
  robots: { robotsTxt: false },
  nitro: { prerender: { routes: ['/robots.txt'] } },

  // The public settings of the page. The legal links are placeholders in the image build, and the
  // file server writes the addresses into the HTML (see app/plugins/legal-links.ts).
  runtimeConfig: { public: { appVersion: appVersion(process.env.RELEASE_VERSION), legal: legalUrls } },

  // The origin of the site: canonical links, hreflang, the sitemap and llms.txt need it.
  i18n: {
    locales: [
      { code: 'en-US', language: 'en-US', name: 'English (US)', file: 'en-US.json' },
      { code: 'de-DE', language: 'de-DE', name: 'Deutsch', file: 'de-DE.json' },
    ],
    defaultLocale: 'en-US',
    baseUrl: siteUrl,
    detectBrowserLanguage: { fallbackLocale: 'en-US' },
  },

  // Icons come from the bundle of the site, never from the Iconify API. The layer names the
  // icons of its own components, and this one is chosen at run time by the language menu.
  icon: {
    // Never fall back to the Iconify API: an icon that is not in the bundle stays empty.
    fallbackToApi: false,
    // The server renders the icons into the pages. The browser uses the bundle only.
    provider: { server: 'server', client: 'none' },
    clientBundle: { icons: ['lucide:globe'] },
  },

  app: {
    head: {
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
})
