<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import { CircleAlert, Trash2 } from '@lucide/vue'
import type { PushBrowser } from '@inbox-agent/api-client'

// Switches the notifications of this browser and lists all browsers that get them. It shows only
// when the server has a key for web push.
const { t } = useI18n()
const session = useSessionStore()
const notify = useNotify()
const { dateTime } = useFormat()
const { createPushSubscription, deletePushSubscription } = useMutations()

const key = computed(() => session.me?.push_public_key)
const list = usePushSubscriptionsQuery(() => Boolean(key.value))
const browsers = computed(() => list.data.value ?? [])
const status = computed(() => pickViewStatus(list.status.value, browsers.value.length))

// What the browser says about itself. Nothing tells when it changes, so it is read again after
// each change made here.
const own = ref<string | null>(null)
const permission = ref<NotificationPermission>('default')
const supported = ref(false)
const appleMobile = ref(false)
const standalone = ref(false)
const read = ref(false)

async function readBrowser() {
  supported.value = pushSupported()
  appleMobile.value = isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)
  standalone.value = window.matchMedia('(display-mode: standalone)').matches
  permission.value = 'Notification' in window ? Notification.permission : 'default'
  own.value = await ownFingerprint().catch(() => null)
  read.value = true
}
onMounted(readBrowser)

const entry = computed(() => browsers.value.find((browser) => browser.fingerprint === own.value))
const state = computed(() =>
  pushState({
    supported: supported.value,
    appleMobile: appleMobile.value,
    standalone: standalone.value,
    permission: permission.value,
    listed: entry.value !== undefined,
  }),
)
const stateKeys: Record<PushState, string> = {
  unsupported: messageKey('settings.notifications.state.unsupported'),
  install: messageKey('settings.notifications.state.install'),
  denied: messageKey('settings.notifications.state.denied'),
  off: messageKey('settings.notifications.state.off'),
  on: messageKey('settings.notifications.state.on'),
}

const busy = ref(false)
const failed = ref(false)

async function turnOn() {
  // The browser asks only here, after the click.
  if ((await Notification.requestPermission()) !== 'granted') return
  let input
  try {
    input = await subscribeBrowser(key.value!)
  } catch {
    input = null
  }
  if (!input) {
    failed.value = true
    return
  }
  try {
    await createPushSubscription.mutateAsync(input)
  } catch (error) {
    await endSubscription()
    throw error
  }
  notify.success(t('settings.notifications.done.on'))
}

async function remove(browser: PushBrowser) {
  await deletePushSubscription.mutateAsync(browser.id)
  if (browser.fingerprint === own.value) await endSubscription()
}

async function change(action: () => Promise<void>) {
  busy.value = true
  failed.value = false
  try {
    await action()
  } catch (error) {
    notify.failure(error)
  } finally {
    await readBrowser()
    busy.value = false
  }
}

function toggle(on: boolean) {
  void change(async () => {
    if (on) return turnOn()
    if (!entry.value) return
    await remove(entry.value)
    notify.success(t('settings.notifications.done.off'))
  })
}

const selected = ref<PushBrowser | null>(null)
const asking = ref(false)

function ask(browser: PushBrowser) {
  selected.value = browser
  asking.value = true
}

function confirmed() {
  const browser = selected.value
  if (!browser) return
  void change(async () => {
    await remove(browser)
    notify.success(t('settings.notifications.remove.done'))
  })
}
const props = defineProps<{ active: boolean }>()
watch(
  () => props.active,
  (active) => {
    if (!active) asking.value = false
  },
)
</script>

<template>
  <div v-if="key" class="space-y-6">
    <CustomSettingsCard
      :title="t('settings.notifications.title')"
      :description="t('settings.notifications.text')"
    >
      <CustomSettingsRow>
        <UiLabel for="push-switch" class="leading-normal">{{ t('settings.notifications.switch') }}</UiLabel>
        <p v-if="read" id="push-state" role="status" class="text-sm text-muted-foreground">
          {{ t(stateKeys[state]) }}
        </p>
        <template #control>
          <UiSwitch
            id="push-switch"
            :model-value="state === 'on'"
            :disabled="
              busy ||
              !read ||
              status === 'loading' ||
              status === 'error' ||
              (state !== 'on' && state !== 'off')
            "
            aria-describedby="push-state"
            @update:model-value="toggle($event === true)"
          />
        </template>
      </CustomSettingsRow>
      <p v-if="failed" role="alert" class="text-sm text-destructive">
        {{ t('settings.notifications.failed') }}
      </p>
    </CustomSettingsCard>

    <CustomSettingsCard :title="t('settings.notifications.list')">
      <div v-if="status === 'loading'" role="status">
        <span class="sr-only">{{ t('states.loading') }}</span>
        <UiSkeleton class="h-16" />
      </div>
      <UiAlert v-else-if="status === 'error'" variant="destructive" role="alert">
        <CircleAlert />
        <UiAlertDescription>
          <p>{{ t(errorMessageKey(list.error.value)) }}</p>
          <UiButton variant="outline" size="sm" class="mt-3" @click="list.refetch()">
            {{ t('states.error.retry') }}
          </UiButton>
        </UiAlertDescription>
      </UiAlert>
      <p v-else-if="status === 'empty'" class="text-sm text-muted-foreground">
        {{ t('settings.notifications.empty') }}
      </p>
      <ul v-else class="divide-y">
        <li v-for="browser in browsers" :key="browser.id" class="py-3 first:pt-0 last:pb-0">
          <CustomSettingsRow>
            <p class="text-sm font-medium">
              <bdi>{{ browser.label }}</bdi>
              <UiBadge v-if="browser.fingerprint === own" variant="secondary" class="ms-2">
                {{ t('settings.notifications.this') }}
              </UiBadge>
            </p>
            <p class="text-sm text-muted-foreground">
              {{ t('settings.notifications.added', { date: dateTime(browser.created_at) }) }}
            </p>
            <template #control>
              <UiButton
                variant="outline"
                class="min-h-11"
                :disabled="busy"
                :aria-label="t('settings.notifications.remove.named', { label: browser.label })"
                @click="ask(browser)"
              >
                <Trash2 aria-hidden="true" />
                {{ t('settings.notifications.remove.action') }}
              </UiButton>
            </template>
          </CustomSettingsRow>
        </li>
      </ul>
    </CustomSettingsCard>

    <ConfirmDialog
      v-model:open="asking"
      :title="t('settings.notifications.remove.title', { label: selected?.label ?? '' })"
      :description="t('settings.notifications.remove.text')"
      :confirm-label="t('settings.notifications.remove.action')"
      @confirm="confirmed"
    />
  </div>
</template>
