// SPDX-License-Identifier: Elastic-2.0

/** The place for the focus when what had it is gone: the main action of the page, otherwise its title. */
export function focusPage() {
  const main = document.querySelector('main')
  const target =
    main?.querySelector<HTMLElement>('[data-page-action]') ?? main?.querySelector<HTMLElement>('h1')
  target?.focus({ preventScroll: true })
  // Who works with the keyboard has to see where the focus is. A title shows no ring, so the page stays.
  if (target?.matches('[data-page-action]:focus-visible')) target.scrollIntoView({ block: 'nearest' })
}
