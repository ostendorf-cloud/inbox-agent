// SPDX-License-Identifier: Elastic-2.0

// Serves the build of the image for the browser tests, like static-server: it writes addresses into
// the files in place of the placeholders of build/landing/build.env, and it sends a
// Content-Security-Policy that allows inline scripts and style elements only by their hash.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const port = Number(process.env.E2E_LANDING_PORT)
const root = fileURLToPath(
  new URL(process.env.E2E_RELEASE ? '../.tmp/footer/.output/public' : '../.output/public', import.meta.url),
)

// A second server of the suite runs without the app and the legal addresses, as a container does
// that has none set.
const bare = process.env.E2E_LANDING_BARE === '1'

// A third one has the operator, but no number of days for the database copies.
const noCopies = process.env.E2E_LANDING_NO_COPIES === '1'

// The longer placeholder first: it holds the shorter one.
const settings: [string, string][] = [
  ['https://__ss_origin__.invalid/__ss_base__', 'https://inbox-agent.de'],
  ['https://__ss_docs_url__.invalid', 'https://docs.example.com'],
  ['https://__ss_repository_url__.invalid', 'https://git.example.com/inbox-agent'],
  ['https://__ss_app_url__.invalid', bare ? '' : 'https://app.example.com'],
  ['https://__ss_imprint_url__.invalid', bare ? '' : 'https://example.com/imprint'],
  ['https://__ss_privacy_url__.invalid', bare || noCopies ? '' : 'https://example.com/privacy'],
  ['/__ss_base__', ''],
]

// The operator, the privacy values and the model provider of the legal pages, all invented. The
// bare server has none.
const variant = process.env.E2E_PROVIDER
const localized = variant !== 'LEGACY' && variant !== 'NO_COUNTRY'
const values: Record<string, string> = {
  operator_name: 'Example Operator',
  operator_street: 'Example Street 1',
  operator_postal_code: '12345',
  operator_city: 'Example City',
  operator_email: 'legal@example.com',
  operator_country: 'Exampleland',
  operator_phone: '+49 30 000000',
  operator_representative: 'Example Representative',
  operator_register: 'Example Register 1',
  operator_vat_id: 'DE000000000',
  operator_content_responsible: 'Example Editor',
  operator_data_protection: 'privacy@example.com',
  privacy_self_hosting: 'on',
  privacy_hetzner_hosting: 'on',
  privacy_cloudflare: 'on',
  privacy_hetzner_mail: 'on',
  privacy_hetzner_database_backup_days: noCopies ? '' : '31',
  model_provider_name: variant === 'NO_PROVIDER' ? '' : 'Example Model Provider',
  model_provider_country: variant === 'LEGACY' ? 'Germany or Finland' : '',
  model_provider_country_de_de: localized ? 'Deutschland oder Finnland' : '',
  model_provider_country_en_us: localized ? 'Germany or Finland' : '',
}
const fill = (text: string) =>
  text.replace(/https:\/\/__ss_([a-z_]+?)__\.invalid/g, (_, name: string) =>
    bare || (variant === 'NO_OPERATOR' && name.startsWith('operator_')) ? '' : (values[name] ?? ''),
  )

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
}

async function find(pathname: string): Promise<string | null> {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '')
  for (const candidate of [join(root, clean), join(root, clean, 'index.html')]) {
    if (!candidate.startsWith(root)) continue
    try {
      if ((await stat(candidate)).isFile()) return candidate
    } catch {
      // Try the next candidate.
    }
  }
  return null
}

function policy(html: string): string {
  const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
  const scripts = [...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter((match) => !match[1]!.includes('application/'))
    .map((match) => hash(match[2]!))
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => hash(match[1]!))
  return [
    "default-src 'self'",
    `script-src 'self' ${scripts.join(' ')}`,
    `style-src 'self' ${styles.join(' ')}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** As static-server does: an element whose variables are all empty leaves the page, with what it holds. */
function withoutEmpty(html: string): string {
  for (;;) {
    const start = /<([a-z]+)\b[^>]*\sdata-ss-(?:any|operator)="\s*"[^>]*>/.exec(html)
    if (!start) return html
    let depth = 0
    let end = html.length
    for (const tag of html.slice(start.index).matchAll(new RegExp(`<(/?)${start[1]}\\b[^>]*>`, 'g'))) {
      depth += tag[1] ? -1 : 1
      if (depth === 0) {
        end = start.index + tag.index + tag[0].length
        break
      }
    }
    html = html.slice(0, start.index) + html.slice(end)
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
  // The image requires a repository URL. Exercise the component fallback in Nuxt's
  // client-only entry so no prerendered repository links survive the empty setting.
  const noRepository = url.searchParams.has('noRepository')
  const file = await find(noRepository ? '/200.html' : url.pathname)
  const path = file ?? join(root, '404.html')
  let content: Buffer | string = await readFile(path)
  if (['.html', '.js', '.css', '.json', '.txt', '.xml'].includes(extname(path))) {
    if (noRepository) content = content.toString().replaceAll('https://__ss_repository_url__.invalid', '')
    content = fill(settings.reduce((text, [from, to]) => text.replaceAll(from, to), content.toString()))
    content = withoutEmpty(content)
  }
  response.writeHead(file ? 200 : 404, {
    'Content-Type': types[extname(path)] ?? 'application/octet-stream',
    ...(extname(path) === '.html' ? { 'Content-Security-Policy': policy(content.toString()) } : {}),
  })
  response.end(content)
}).listen(port, '127.0.0.1', () => {
  console.log(`Landing page on http://127.0.0.1:${port}`)
})
