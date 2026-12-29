// SPDX-License-Identifier: Elastic-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient, toApiError } from '../../../packages/api-client/src/index'
import { codeMessageKey, errorMessageKey } from '../app/utils/errors'

describe('error texts', () => {
  it('has a text per problem code and a general one for an unknown code', () => {
    expect(codeMessageKey('message_gone')).toBe('errors.code.messageGone')
    expect(codeMessageKey('something_new')).toBe('errors.code.unknown')
    expect(codeMessageKey('toString')).toBe('errors.code.unknown')
    expect(errorMessageKey(toApiError(409, { title: 'Gone', status: 409, code: 'message_gone' }))).toBe(
      'errors.code.messageGone',
    )
    expect(errorMessageKey(toApiError(409, { title: 'No', status: 409, code: 'drafts_unknown' }))).toBe(
      'errors.code.draftsUnknown',
    )
    expect(errorMessageKey(toApiError(502, '<html>'))).toBe('errors.code.server')
    expect(errorMessageKey(new TypeError('offline'))).toBe('errors.network')
  })
})

describe('the client', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('stays on the origin of the page and throws the problem of a failed answer', async () => {
    let seen: Request | undefined
    let signedOut = false
    vi.stubGlobal('location', { origin: 'https://app.example.com' })
    const client = createApiClient({
      fetch: (async (request: Request) => {
        seen = request
        return Response.json({ title: 'No', status: 401, code: 'unauthenticated' }, { status: 401 })
      }) as typeof fetch,
      onUnauthenticated: () => (signedOut = true),
    })
    await expect(client.GET('/v1/me')).rejects.toMatchObject({ status: 401, code: 'unauthenticated' })
    expect(seen?.url).toBe('https://app.example.com/v1/me')
    expect(seen?.credentials).toBe('same-origin')
    expect(signedOut).toBe(true)
  })

  it('sends the token of the cookie with a change and not with a read', async () => {
    const tokens: (string | null)[] = []
    vi.stubGlobal('location', { origin: 'https://app.example.com' })
    vi.stubGlobal('document', { cookie: 'other=1; __Host-inbox_agent_csrf=a=b' })
    const client = createApiClient({
      csrfCookie: '__Host-inbox_agent_csrf',
      fetch: (async (request: Request) => {
        tokens.push(request.headers.get('X-CSRF-Token'))
        return Response.json({})
      }) as typeof fetch,
    })
    await client.GET('/v1/me')
    await client.PATCH('/v1/me', { body: { locale: 'de-DE' } })
    expect(tokens).toEqual([null, 'a=b'])
  })
})
