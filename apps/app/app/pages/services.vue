<!-- SPDX-License-Identifier: Elastic-2.0 -->
<script setup lang="ts">
const { t } = useI18n()
useHead({ title: () => t('nav.services') })
const {
  boxes,
  preview,
  box,
  id,
  options,
  save,
  page,
  enabled,
  minimum,
  people,
  choices,
  updateMailbox,
  find,
  search,
  editing,
  change,
  kinds,
  override,
  edit,
  saveEdit,
  regroup,
  selected,
  toggle,
  group,
  groups,
  newName,
  cursor,
  cancel,
  turn,
  loading,
  connect,
} = useServices()
</script>
<template>
  <CustomPageFrame kind="full">
    <div class="flex flex-col gap-5">
      <h1 tabindex="-1" class="text-2xl font-semibold outline-none">{{ t('nav.services') }}</h1>
      <div v-if="boxes.error.value">
        <p role="alert">{{ t('services.mailboxesFailed') }}</p>
        <UiButton variant="outline" size="sm" class="mt-3" @click="boxes.refetch()">
          {{ t('states.error.retry') }}
        </UiButton>
      </div>
      <template v-if="boxes.data.value?.length === 0">
        <p>{{ t('services.connect') }}</p>
        <UiButton as-child class="self-start max-md:h-11">
          <NuxtLink :to="connect">{{ t('mailboxes.connect.action') }}</NuxtLink>
        </UiButton>
      </template>
      <template v-if="box">
        <SelectField v-model="id" class="max-w-2xl" :label="t('services.mailbox')" :options="options" />
        <form class="grid max-w-2xl gap-3" @submit.prevent="save">
          <p v-if="page && !page.supported">{{ t('services.unsupported') }}</p>
          <template v-if="page?.supported || box.sort_by_service">
            <p>{{ t('services.consent') }}</p>
            <label class="flex items-center gap-2"
              ><UiCheckbox v-model="enabled" :disabled="!page?.supported && !enabled" />{{
                t('services.enable')
              }}</label
            >
          </template>
          <label
            >{{ t('services.minimum')
            }}<UiInput v-model.number="minimum" type="number" min="1" max="2147483647" required
          /></label>
          <SelectField v-model="people" :label="t('services.people')" :options="choices" />
          <UiButton
            class="justify-self-start"
            :disabled="updateMailbox.isLoading.value || (!page?.supported && enabled) || !page"
            type="submit"
            >{{ t('services.save') }}</UiButton
          >
        </form>
        <ArchiveSort
          :key="box.id"
          :mailbox-id="box.id"
          :enabled="!!box.sort_by_service && !!page?.supported"
        />
        <h2 id="services-preview" tabindex="-1" class="text-lg font-semibold outline-none">
          {{ t('services.preview') }}
        </h2>
        <form class="grid max-w-2xl gap-2" @submit.prevent="find">
          <TextField v-model="search" type="search" :label="t('services.search')" :maxlength="320" />
          <UiButton class="justify-self-start" type="submit" variant="outline">{{
            t('services.find')
          }}</UiButton>
        </form>
        <div v-if="preview.error.value">
          <p role="alert">{{ t('services.failed') }}</p>
          <UiButton variant="outline" size="sm" class="mt-3" @click="preview.refetch()">
            {{ t('states.error.retry') }}
          </UiButton>
        </div>
        <p v-if="page?.items.length === 0">{{ t('services.empty') }}</p>
        <article
          v-for="item in page?.items"
          :key="item.id"
          class="grid min-w-0 gap-2 border-t pt-4 wrap-anywhere"
          @keydown.esc="editing === item.id && !$event.isComposing && cancel()"
        >
          <h3 class="font-medium">{{ item.settings.name }}</h3>
          <p>{{ t('services.count', item.count) }}</p>
          <p>
            {{
              item.folder ? (item.create ? t('services.create') : t('services.reuse')) : t('services.unsafe')
            }}
            <bdi>{{ item.folder }}</bdi>
          </p>
          <ul class="text-sm text-muted-foreground">
            <li v-for="sender in item.senders" :key="sender">{{ sender }}</li>
          </ul>
          <form v-if="editing === item.id" class="grid max-w-2xl gap-2" @submit.prevent="saveEdit">
            <label
              >{{ t('services.name')
              }}<UiInput id="service-name" v-model="change.name" maxlength="320" required
            /></label>
            <SelectField v-model="change.kind" :options="kinds" :label="t('services.kind')" />
            <SelectField
              v-if="change.kind === 'service'"
              v-model="override"
              :options="choices"
              :label="t('services.override')"
            />
            <UiButton type="submit">{{ t('services.save') }}</UiButton>
            <UiButton type="button" variant="outline" @click="cancel">{{ t('dialog.cancel') }}</UiButton>
          </form>
          <UiButton
            v-else
            :id="`edit-${item.id}`"
            class="justify-self-start"
            variant="outline"
            @click="edit(item)"
            >{{ t('services.edit') }}</UiButton
          >
          <form v-if="editing === item.id" class="grid max-w-2xl gap-3" @submit.prevent="regroup">
            <fieldset class="grid gap-2">
              <legend>{{ t('services.senders') }}</legend>
              <label v-for="sender in item.senders" :key="sender" class="flex items-center gap-2">
                <UiCheckbox
                  :model-value="selected.includes(sender)"
                  @update:model-value="(checked) => toggle(sender, checked === true)"
                /><bdi>{{ sender }}</bdi>
              </label>
            </fieldset>
            <SelectField v-model="group" :options="groups" :label="t('services.destination')" />
            <label v-if="!group"
              >{{ t('services.name') }}<UiInput v-model="newName" required maxlength="80"
            /></label>
            <UiButton type="submit" :disabled="!selected.length">{{
              group ? t('services.join') : t('services.split')
            }}</UiButton>
          </form>
        </article>
        <UiButton v-if="page?.next_cursor" @click="turn(page.next_cursor)">{{ t('services.next') }}</UiButton>
        <UiButton v-if="cursor" @click="turn()">{{ t('services.first') }}</UiButton>
      </template>
      <div v-if="loading" role="status">
        <span class="sr-only">{{ t('states.loading') }}</span>
        <UiSkeleton class="h-16" />
      </div>
    </div>
  </CustomPageFrame>
</template>
