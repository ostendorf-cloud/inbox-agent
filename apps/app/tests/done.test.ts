// SPDX-License-Identifier: Elastic-2.0
import type { Message } from '@inbox-agent/api-client'
import { expect, test } from 'vitest'
import { finishChoice, messageKeyOf, savedEntryQuery, suggestFolder } from '../app/utils/done'
test('folder names respect the mailbox hierarchy', () => {
  const root = { name: 'Archive', archive: true, trash: false, drafts: false }
  expect(
    suggestFolder(
      [
        { ...root, separator: '.' },
        { ...root, name: 'Archive.Shop' },
      ],
      'Archive',
      'S.h/op\n',
      '',
    ),
  ).toEqual({ parent: 'Archive', name: 'Shop', existing: 'Archive.Shop' })
  expect(suggestFolder([{ ...root, separator: '' }], 'Archive', '', 'a@shop.example').parent).toBe('')
  expect(suggestFolder([], 'Archive', 'One/Two', '').name).toBe('OneTwo')
})

const mail = (values: Partial<Message>) => ({ sender_address: 'a@shop.example', ...values }) as Message

test('a folder is remembered for the list, or else for a whole address', () => {
  expect(messageKeyOf(mail({ list_id: 'news.example' }))).toEqual({ kind: 'list', value: 'news.example' })
  expect(messageKeyOf(mail({}))).toEqual({ kind: 'sender', value: 'a@shop.example' })
  // As a condition of a rule these would stand for a domain.
  expect(messageKeyOf(mail({ sender_address: 'shop.example' }))).toBeUndefined()
  expect(messageKeyOf(mail({ sender_address: '@shop.example' }))).toBeUndefined()
})

test('a remembered choice names what it replaces, a single one changes nothing that is saved', () => {
  const done = {
    preference: { id: 'p', folder: 'Old', enabled: true },
    arrival_rule: { id: 'r', folder: 'Old', automatic: true },
  } as Message['done']
  const saved = { folder: 'New', override: true, remember: true }
  expect(finishChoice(mail({ done }), 'New', false, 'arrival')).toEqual({ ...saved, remember: false })
  expect(finishChoice(mail({ done }), 'New', true, 'finish')).toEqual({
    ...saved,
    timing: 'finish',
    replaces: 'r',
  })
  expect(finishChoice(mail({ done }), 'New', true, 'arrival')).toEqual({
    ...saved,
    timing: 'arrival',
    replaces: 'p',
  })
  expect(finishChoice(mail({}), 'New', true, 'finish')).toEqual({ ...saved, timing: 'finish' })
})

test('the link of an entry tells both kinds apart', () => {
  expect(savedEntryQuery({ kind: 'rule', id: '1' })).toEqual({ rule: '1' })
  expect(savedEntryQuery({ kind: 'done_folder', id: '1' })).toEqual({ folder: '1' })
})
