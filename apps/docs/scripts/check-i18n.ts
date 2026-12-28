// SPDX-License-Identifier: Elastic-2.0

// docs-i18n: both languages have the same pages, the front matter is complete and a translation
// keeps the structure of its source. Run it from apps/docs: node scripts/check-i18n.ts
import { readFile, readdir } from 'node:fs/promises'
import { checkCopy, flatten } from '../../app/scripts/i18n-check-lib.ts'
import { fileURLToPath } from 'node:url'
import { checkDocs } from './i18n-check-lib.ts'

const docsDir = fileURLToPath(new URL('../../../docs', import.meta.url))
const problems = checkDocs(docsDir)

const locales = new URL('../i18n/locales/', import.meta.url)
for (const file of await readdir(locales)) {
  if (!file.endsWith('.json')) continue
  const messages = flatten(JSON.parse(await readFile(new URL(file, locales), 'utf8')))
  for (const finding of checkCopy({ name: file.slice(0, -5), messages })) {
    problems.push(`${finding.where}: ${finding.detail}`)
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`docs-i18n: ${problem}`)
  process.exit(1)
}
console.log('docs-i18n: both languages have the same pages and the front matter is complete')
