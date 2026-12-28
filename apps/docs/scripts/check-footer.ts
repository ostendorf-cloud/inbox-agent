// SPDX-License-Identifier: Elastic-2.0

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const release = Boolean(process.env.E2E_RELEASE)
const root = release ? '.tmp/footer/.output/public' : '.output/public'
const pages = ['getting-started/run-inbox-agent']
if (release) pages.push('footer')

for (const prefix of ['', 'de-DE/']) {
  for (const page of pages) {
    const path = `${root}/${prefix}${page}/index.html`
    const html = await readFile(path, 'utf8')
    const footers = html.match(/<footer\b[^>]*>.*?<\/footer>/gs) ?? []
    assert.equal(footers.length, 1, path)
    const footer = footers[0]!
    assert.match(footer, /duxt<\/span>.*?v\d+\.\d+\.\d+/s)
    assert.ok(footer.includes(`href="/__ss_base__/${prefix.replace('/', '')}"`))
    const links = [...footer.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>.*?<\/a>/gs)]
    const notes = links.filter(([, href]) => href?.includes('/releases/tag/'))
    if (release) {
      assert.equal(notes.length, 1)
      assert.equal(notes[0]![1], 'https://github.com/ostendorf-cloud/inbox-agent/releases/tag/v1.2.3')
      assert.match(notes[0]![0], />v1\.2\.3<\/span>/)
      assert.ok(
        notes[0]![0].includes(prefix ? 'Versionshinweise für Inbox-Agent' : 'Release notes for Inbox-Agent'),
      )
    } else {
      assert.equal(notes.length, 0)
      const local = prefix ? 'Lokaler Build' : 'Local build'
      assert.equal(footer.split(`aria-hidden="true">${local}</span>`).length, 2)
      assert.ok(links.every(([anchor]) => !anchor.includes(local)))
    }
    for (const key of ['imprint', 'privacy']) {
      const url = `https://__ss_${key}_url__.invalid`
      const legal = links.filter(([, href]) => href === url)
      assert.equal(legal.length, 1)
      assert.ok(legal[0]![0].includes(`data-ss-any="${url}"`))
    }
  }
}
