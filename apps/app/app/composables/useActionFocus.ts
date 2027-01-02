// SPDX-License-Identifier: Elastic-2.0

import type { WatchSource } from 'vue'

/**
 * Hands the focus to the page when the button of an action goes away with the result. The result can
 * be read long after the request, so this watches the data that the buttons depend on. The component
 * that calls it has to outlast the button. Focus that the person moved elsewhere stays there.
 */
export function useActionFocus(...changes: WatchSource<unknown>[]) {
  let button: Element | null = null

  /** Remembers the button that starts an action. */
  function track(event: Event) {
    const started = event.currentTarget as Element
    // An open dialog holds the focus itself. The page behind it cannot be reached.
    button = started.closest('[role=dialog], [role=alertdialog]') ? null : started
  }

  function toPage(event?: Event) {
    event?.preventDefault()
    focusPage()
    button = document.activeElement
  }

  /** For a dialog that closes: its opener gets the focus back, or the page when the opener is gone. */
  function leaveDialog(event: Event) {
    if (button && !button.isConnected) toPage(event)
  }

  // Runs before the page is drawn again, so the button is still there when it is about to go.
  watch(changes, async () => {
    const started = button
    if (!started || document.activeElement !== started) return
    await nextTick()
    if (!started.isConnected && document.activeElement === document.body) toPage()
  })

  return { track, toPage, leaveDialog }
}
