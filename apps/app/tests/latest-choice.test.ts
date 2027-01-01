// SPDX-License-Identifier: Elastic-2.0

import { expect, test, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useLatestChoice } from '../app/composables/useLatestChoice'

function setup() {
  const saved = ref('a')
  const waiting: { value: string; answer: (ok: boolean) => void }[] = []
  const done = vi.fn()
  const field = useLatestChoice({
    saved,
    done,
    save: (value) =>
      new Promise<void>((resolve, reject) =>
        waiting.push({
          value,
          answer: (ok) => {
            if (!ok) return reject(new Error('refused'))
            saved.value = value
            resolve()
          },
        }),
      ),
  })
  return { ...field, saved, waiting, done }
}

test('choices during a request wait, and only the newest follows', async () => {
  const { choice, choose, waiting, saving, saved, done } = setup()
  const first = choose('b')
  void choose('c')
  void choose('d')
  expect(waiting.map(({ value }) => value)).toEqual(['b'])
  saved.value = 'elsewhere'
  await nextTick()
  expect(choice.value).toBe('d')
  waiting[0]!.answer(true)
  await vi.waitFor(() => expect(waiting).toHaveLength(2))
  expect(choice.value).toBe('d')
  waiting[1]!.answer(true)
  await first
  expect(waiting.map(({ value }) => value)).toEqual(['b', 'd'])
  expect([choice.value, saving.value]).toEqual(['d', false])
  expect(done).toHaveBeenCalledOnce()
})

test('a refused choice stays for another try', async () => {
  const { choice, choose, retry, waiting, failed, saved, done } = setup()
  const first = choose('b')
  waiting[0]!.answer(false)
  await first
  saved.value = 'elsewhere'
  await nextTick()
  expect([choice.value, failed.value]).toEqual(['b', true])
  const second = retry()
  expect(failed.value).toBe(false)
  waiting[1]!.answer(true)
  await second
  expect([choice.value, failed.value]).toEqual(['b', false])
  expect(done).toHaveBeenCalledOnce()
  saved.value = 'later'
  await nextTick()
  expect(choice.value).toBe('later')
})
