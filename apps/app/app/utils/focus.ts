// SPDX-License-Identifier: Elastic-2.0

/** The place for the focus when what had it is gone: the main action of the page, otherwise its title. */
export function focusPage() {
  const main = document.querySelector('main')
  const target =
    main?.querySelector<HTMLElement>('[data-page-action]') ?? main?.querySelector<HTMLElement>('h1')
  target?.focus({ preventScroll: true })
}
