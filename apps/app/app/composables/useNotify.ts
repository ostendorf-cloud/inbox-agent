// SPDX-License-Identifier: Elastic-2.0

import type { SavedEntry } from '@inbox-agent/api-client'
import { toast } from 'vue-sonner'
import SavedNotice from '~/components/SavedNotice.vue'

/** The visible result of a change: a toast with the text, or with the message of the error. */
export function useNotify() {
  const { t } = useI18n()
  return {
    success(text: string) {
      toast.success(text)
    },
    /** A saved choice, with a link to the panel that changes it. */
    saved(entry: SavedEntry, owner: string, folder: string) {
      toast.success(markRaw(SavedNotice), { componentProps: { entry, owner, folder }, duration: 10_000 })
    },
    problem(text: string) {
      toast.error(text)
    },
    failure(error: unknown) {
      toast.error(t(errorMessageKey(error)))
    },
  }
}
