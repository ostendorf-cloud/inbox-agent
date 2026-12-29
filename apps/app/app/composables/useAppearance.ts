// SPDX-License-Identifier: Elastic-2.0

import { storeLocale } from '#ui/locale'

export function useAppearance() {
  const { locale, locales, setLocale } = useI18n()
  const { $api } = useNuxtApp()
  const session = useSessionStore()
  const notify = useNotify()

  /** The account keeps the language of a signed-in person, on every device. */
  async function change(code: typeof locale.value) {
    storeLocale(code)
    await setLocale(code)
    if (!session.me || session.me.locale === code) return
    try {
      session.set(body(await $api.PATCH('/v1/me', { body: { locale: code } })))
    } catch (error) {
      notify.failure(error)
    }
  }

  const languages = computed(() =>
    locales.value.map((item) => ({ code: item.code, name: item.name ?? item.code })),
  )
  const language = computed({
    get: () => locale.value as string,
    set: (code: string) => {
      void change(code as typeof locale.value)
    },
  })
  const languageName = computed(
    () => languages.value.find((item) => item.code === locale.value)?.name ?? locale.value,
  )

  return { languages, language, languageName }
}
