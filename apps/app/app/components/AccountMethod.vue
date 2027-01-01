<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
import type { AccountLabels, AccountState, Command } from '#ui/accounts'
import { commandLabel } from '#ui/accounts/actions'

// The content of one account panel: what is set up and the changes the server offers.
const props = defineProps<{
  state: AccountState
  labels: AccountLabels
  method: 'passkeys' | 'password' | 'second-factor' | 'linked-sign-ins' | 'api-keys'
}>()
const { t } = useI18n()
const { passkeys, identities, keys } = useAccountRows(() => props.state.snapshot)

const view = computed(() => {
  const methods = props.state.snapshot?.methods
  const own: Record<
    typeof props.method,
    { text?: string; rows: typeof keys.value; add: Command['action'][] }
  > = {
    passkeys: {
      text: passkeys.value.length ? '' : props.labels.emptyPasskeys,
      rows: passkeys.value,
      add: ['register_passkey'],
    },
    password: {
      text: methods?.password_set ? t('account.password.isSet') : t('account.password.isMissing'),
      rows: [],
      add: ['change_password'],
    },
    'second-factor': {
      text: methods?.totp_enabled
        ? `${props.labels.remaining}: ${methods.recovery_codes_remaining}`
        : t('account.secondFactor.isOff'),
      rows: [],
      add: methods?.totp_enabled ? ['regenerate_codes', 'setup_totp', 'disable_totp'] : ['setup_totp'],
    },
    'linked-sign-ins': { rows: identities.value, add: ['link_oidc'] },
    'api-keys': {
      text: keys.value.length ? '' : props.labels.emptyKeys,
      rows: keys.value,
      add: ['create_api_key'],
    },
  }
  return own[props.method]
})
const rows = computed(() =>
  view.value.rows.map((row) => ({
    ...row,
    command: props.state.choices.find((command) => row.matches(command)),
  })),
)
const commands = computed(() =>
  view.value.add.flatMap((action) => props.state.choices.filter((command) => command.action === action)),
)
</script>

<template>
  <div class="space-y-4" :data-ui-account-part="method">
    <p v-if="view.text" class="text-sm text-muted-foreground">{{ view.text }}</p>
    <ul v-if="rows.length" class="divide-y border-y">
      <li v-for="row in rows" :key="row.id" class="flex items-center justify-between gap-4 py-3">
        <div class="min-w-0 wrap-anywhere">
          <p class="font-medium">{{ row.title }}</p>
          <p v-if="row.text" class="text-sm text-muted-foreground">{{ row.text }}</p>
        </div>
        <UiButton
          v-if="row.command"
          variant="outline"
          class="h-auto min-h-11 max-w-1/2 shrink-0 whitespace-normal"
          :disabled="state.pending"
          :aria-label="
            [commandLabel(labels, row.command.action), row.title, row.text].filter(Boolean).join(' · ')
          "
          @click="state.choose(row.command)"
          >{{ commandLabel(labels, row.command.action) }}</UiButton
        >
      </li>
    </ul>
    <CustomAccountActions
      v-if="commands.length"
      :commands="commands"
      :labels="labels"
      :pending="state.pending"
      @choose="state.choose"
    />
  </div>
</template>
