// SPDX-License-Identifier: Elastic-2.0

// Gives the web app and the API of Compose one address, as the reverse proxy of an installation does.
import { createServer, request } from 'node:http'

createServer((incoming, outgoing) => {
  const path = incoming.url.split('?')[0]
  const hostname = path.startsWith('/v1/') || path.startsWith('/auth/') ? 'api' : 'web'
  const upstream = request(
    { hostname, port: 8080, method: incoming.method, path: incoming.url, headers: incoming.headers },
    (answer) => {
      outgoing.writeHead(answer.statusCode, answer.headers)
      answer.pipe(outgoing)
    },
  )
  upstream.on('error', () => {
    if (outgoing.headersSent) outgoing.destroy()
    else outgoing.writeHead(502).end()
  })
  // The event stream ends with the browser.
  outgoing.on('close', () => upstream.destroy())
  incoming.pipe(upstream)
}).listen(3000)

process.on('SIGTERM', () => process.exit(0))
