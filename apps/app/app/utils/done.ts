// SPDX-License-Identifier: Elastic-2.0

import type { DoneTiming, Message, SavedEntry, Schemas } from '@inbox-agent/api-client'

export function distinctProposal(m: Message) {
  const a = m.action
  if (!m.done || !m.in_inbox || a?.state !== 'proposed' || !m.done.available) return true
  return (a.kind === 'archive' ? m.done.archive_folder : a.target_folder) !== m.done.folder
}

export function suggestFolder(
  folders: Schemas['Folder'][],
  archive: string | undefined,
  sender: string,
  address: string,
) {
  const root = folders.find((f) => f.name === archive && !f.trash && !f.junk)
  const delimiter = root?.separator
  const parent = delimiter ? root.name : ''
  const domain = address.split('@')[1]?.split('.')[0] ?? ''
  const raw = sender.trim() || domain
  const name = Array.from(raw)
    .filter((c) => c !== delimiter && c !== '/' && c !== '\\' && !/\p{C}/u.test(c))
    .join('')
    .trim()
    .slice(0, 100)
  const prefix = parent ? parent + delimiter : ''
  const existing = folders.find(
    (f) =>
      !f.trash &&
      !f.junk &&
      [name, domain].some((child) => child && f.name.toLowerCase() === (prefix + child).toLowerCase()),
  )
  return { parent, name, existing: existing?.name }
}

export function folderCounts(messages: Message[]) {
  const counts = new Map<string, number>()
  for (const m of messages) {
    const folder = m.done?.folder ?? ''
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  return [...counts]
}

/** What a folder is remembered for: the mailing list of the mail, or else its sender. */
export function messageKeyOf(message: Message): { kind: 'sender' | 'list'; value: string } | undefined {
  if (message.list_id) return { kind: 'list', value: message.list_id }
  return /^[^@]+@.+/.test(message.sender_address)
    ? { kind: 'sender', value: message.sender_address }
    : undefined
}

/**
 * The choice of the panel as the server takes it. What is saved for the other time would count
 * twice, so the choice names it for removal. The panel says so before.
 */
export function finishChoice(
  message: Message,
  folder: string,
  remember: boolean,
  timing: DoneTiming,
): Schemas['DoneChoice'] {
  if (!remember) return { folder, override: true, remember: false }
  const other = timing === 'arrival' ? message.done?.preference : message.done?.arrival_rule
  return { folder, override: true, remember: true, timing, ...(other ? { replaces: other.id } : {}) }
}

/** The address of the panel that changes a saved entry. */
export const savedEntryQuery = (entry: SavedEntry) =>
  entry.kind === 'rule' ? { rule: entry.id } : { folder: entry.id }
