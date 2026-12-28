// SPDX-License-Identifier: Elastic-2.0

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { writeEnglishRedirects } from '../build/english-redirects.ts'

for (const base of ['', '/', '/manual', '/docs/manual/']) {
  test(`English aliases under "${base}" point only to generated pages`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'docs-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    for (const route of ['', 'guide', 'guide/en-US/topic', 'de-DE/guide', 'en-US/old']) {
      await mkdir(join(dir, route), { recursive: true })
      await writeFile(join(dir, route, 'index.html'), 'original')
      if (route.includes('/')) await writeFile(join(dir, route, '_payload.json'), '{}')
    }
    await writeFile(join(dir, '404.html'), 'missing')
    await writeFile(join(dir, 'sitemap.xml'), '<urlset/>')
    await writeEnglishRedirects(dir, base)
    const aliases = join(dir, 'en-US')
    for (const route of ['', 'guide/en-US/topic']) {
      const html = await readFile(join(aliases, route, 'index.html'), 'utf8')
      const target = base.replace(/\/$/, '') + '/' + route
      assert.ok(html.includes(`location.replace("${target}"+location.search+location.hash)`))
      assert.ok(html.includes(`content="0; url=${target}"`))
      assert.doesNotMatch(html, /alternate|canonical/)
    }
    assert.deepEqual((await readdir(aliases)).sort(), ['guide', 'index.html', 'old'])
    assert.deepEqual(await readdir(join(aliases, 'guide')), ['en-US'])
    assert.equal(await readFile(join(dir, 'sitemap.xml'), 'utf8'), '<urlset/>')
    assert.equal(await readFile(join(dir, 'de-DE/guide/index.html'), 'utf8'), 'original')
  })
}

test('no alias for a missing root or a payload without HTML', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'docs-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, '_payload.json'), '{}')
  await writeEnglishRedirects(dir, '/')
  assert.deepEqual(await readdir(dir), ['_payload.json'])
})
