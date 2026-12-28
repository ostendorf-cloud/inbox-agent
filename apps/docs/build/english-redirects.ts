// SPDX-License-Identifier: Elastic-2.0

import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'

// Duxt 0.29.0 generates no aliases for the default language. Work from
// prerendered pages after sitemap generation so aliases never become pages.
export async function writeEnglishRedirects(publicDir: string, baseURL: string) {
  const files = new Set(await readdir(publicDir, { recursive: true }))
  const base = baseURL.replace(/\/+$/, '')
  for (const file of files) {
    const parts = file.split(sep)
    if (parts.pop() !== 'index.html' || parts[0] === 'de-DE' || parts[0] === 'en-US') continue
    // The root redirects. Other pages have a Nuxt payload, unlike folder redirects.
    if (parts.length && !files.has(join(...parts, '_payload.json'))) continue
    const target = base + '/' + parts.map(encodeURIComponent).join('/')
    const script = JSON.stringify(target).replaceAll('<', '\\u003c')
    const href = target.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
    const folder = join(publicDir, 'en-US', ...parts)
    await mkdir(folder, { recursive: true })
    // static-server hashes the script after substituting its base placeholder.
    await writeFile(
      join(folder, 'index.html'),
      `<!DOCTYPE html><html><head><script>location.replace(${script}+location.search+location.hash)</script><meta http-equiv="refresh" content="0; url=${href}"></head></html>`,
    )
  }
}
