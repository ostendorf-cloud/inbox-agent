<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { accountPath, settingsPath } from '#ui/account-page'
import { BrushCleaning, CalendarDays, Folders, ListFilter, Mail } from '@lucide/vue'

const { t } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const session = useSessionStore()
const notify = useNotify()
const name = computed(() => session.me?.name || session.me?.email || '')

async function signOut() {
  try {
    await session.signOut()
    await navigateTo(localePath('/sign-in'))
  } catch (error) {
    notify.failure(error)
  }
}
const items = [
  { to: '/', icon: CalendarDays, labelKey: 'nav.today' },
  { to: '/cleanup', icon: BrushCleaning, labelKey: 'nav.cleanup' },
  { to: '/rules', icon: ListFilter, labelKey: 'nav.rules' },
  { to: '/services', icon: Folders, labelKey: 'nav.services' },
  { to: '/mailboxes', icon: Mail, labelKey: 'nav.mailboxes' },
]
const groups = computed(() => [
  {
    id: 'main',
    entries: items.map((item) => ({
      id: item.to,
      to: localePath(item.to),
      label: t(item.labelKey),
      icon: item.icon,
      active: active(item.to),
    })),
  },
])

// Every day and every message belongs to the first entry.
function active(path: string): boolean {
  if (path !== '/') return route.path.startsWith(localePath(path))
  const home = localePath('/').replace(/\/$/, '')
  const here = route.path.replace(/\/$/, '')
  return here === home || here.startsWith(`${home}/days/`) || here.startsWith(`${home}/messages/`)
}
</script>

<template>
  <UiSidebar collapsible="offcanvas" role="complementary" :aria-label="t('nav.sidebar')">
    <UiSidebarHeader>
      <div class="flex items-center gap-2 px-2 py-1.5">
        <BrandMark />
        <span class="text-base font-semibold">{{ t('app.name') }}</span>
      </div>
    </UiSidebarHeader>
    <UiSidebarContent>
      <CustomSidebarNavigation :label="t('nav.label')" :groups="groups" />
    </UiSidebarContent>
    <UiSidebarFooter>
      <div class="px-2">
        <LegalLinks />
      </div>
      <CustomUserMenu
        v-if="session.me"
        :account-id="session.me.id"
        :name="name"
        :picture-url="session.pictureUrl"
        :account-navigation="{
          accountTo: localePath(accountPath),
          settingsTo: localePath(settingsPath),
          label: t('account.title'),
          accountDescription: t('userMenu.account'),
          settingsDescription: t('userMenu.settings'),
        }"
        :labels="{
          menu: t('userMenu.label'),
          language: t('preferences.language'),
          theme: t('preferences.theme'),
          light: t('theme.light'),
          dark: t('theme.dark'),
          system: t('theme.system'),
          settings: t('nav.settings'),
          signOut: t('userMenu.signOut'),
        }"
        @sign-out="signOut"
      />
    </UiSidebarFooter>
    <CustomSidebarRail :label="t('nav.toggle')" />
  </UiSidebar>
</template>
