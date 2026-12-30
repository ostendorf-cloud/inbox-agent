<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { useSidebar } from '#ui/components/ui/sidebar'
import { BrushCleaning, CalendarDays, Folders, ListFilter, Mail, Settings } from '@lucide/vue'

const { t } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const { setOpenMobile } = useSidebar()

watch(
  () => route.path,
  () => setOpenMobile(false),
)

const { languages, language } = useAppearance()
const session = useSessionStore()
const notify = useNotify()
const name = computed(() => session.me?.name || session.me?.email || '')
const picture = computed(() => {
  const me = session.me
  return me?.picture_version ? `/auth/v1/accounts/${me.id}/pictures/${me.picture_version}` : undefined
})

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
  { to: '/settings', icon: Settings, labelKey: 'nav.settings' },
]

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
      <UiSidebarGroup>
        <UiSidebarGroupContent>
          <nav :aria-label="t('nav.label')">
            <UiSidebarMenu>
              <UiSidebarMenuItem v-for="item in items" :key="item.to">
                <UiSidebarMenuButton as-child :is-active="active(item.to)">
                  <NuxtLink :to="localePath(item.to)">
                    <component :is="item.icon" />
                    <span>{{ t(item.labelKey) }}</span>
                  </NuxtLink>
                </UiSidebarMenuButton>
              </UiSidebarMenuItem>
            </UiSidebarMenu>
          </nav>
        </UiSidebarGroupContent>
      </UiSidebarGroup>
    </UiSidebarContent>
    <UiSidebarFooter>
      <div class="px-2">
        <LegalLinks />
      </div>
      <CustomUserMenu
        v-if="session.me"
        v-model="language"
        :locales="languages"
        :settings-to="localePath('/settings')"
        :account-id="session.me.id"
        :name="name"
        :picture-url="picture"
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
