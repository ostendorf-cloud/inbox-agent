// SPDX-License-Identifier: Elastic-2.0
import { expect, test } from 'vitest'
import { suggestFolder } from '../app/utils/done'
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
