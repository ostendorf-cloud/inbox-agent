// SPDX-License-Identifier: Elastic-2.0

// The part of the mock API that stands in for accounts-go below /auth. It keeps one account in
// memory. `POST /__mock/accounts` with a JSON body changes how it behaves: `provider` is the next
// answer of the provider (ok, refused, failed), `totp` turns the second factor on, `stale` asks for a
// proof even right after a sign-in and `passkeys` offers passkeys.
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export const sessionCookie = 'mock_session'
export const csrfCookie = 'inbox_agent_csrf'
export const code = '123456'
const challengeValue = 'c'.repeat(43)
const provider = { id: 'openid', display_name: 'Example ID', kind: 'keycloak' }

interface Person {
  smtp_enabled: boolean
  id: string
  email: string
  name: string
  picture_version?: string
}
interface Attempt {
  id: string
  kind: 'login' | 'link' | 'credential' | 'deletion'
  operation?: string
}

function fresh() {
  return {
    reset: false,
    provider: 'ok' as 'ok' | 'refused' | 'failed',
    verified: false,
    pending: false,
    verification: false,
    totp: false,
    stale: false,
    passkeys: false,
    password: '',
    picture: undefined as Buffer | undefined,
    pictureType: '',
    keys: [] as { id: string; name: string; scope: string; created_at: string; updated_at: string }[],
    registered: [] as { id: string; created_at: string }[],
    identities: [{ subject: 'alex', email: 'alex@example.com' }],
    attempt: undefined as Attempt | undefined,
  }
}
let state = fresh()

export function resetAccounts() {
  state = fresh()
}
export function changeAccounts(change: Partial<ReturnType<typeof fresh>>) {
  Object.assign(state, change)
}

export function cookies(request: IncomingMessage): Map<string, string> {
  return new Map(
    (request.headers.cookie ?? '').split('; ').map((pair) => {
      const at = pair.indexOf('=')
      return [pair.slice(0, at), pair.slice(at + 1)]
    }),
  )
}

/** Whether a changing request of a session carries the token of its cookie. */
export function trusted(request: IncomingMessage): boolean {
  const token = cookies(request).get(csrfCookie)
  return Boolean(token) && request.headers['x-csrf-token'] === token
}

const expires = () => new Date(Date.now() + 240_000).toISOString()

export async function accounts(request: IncomingMessage, response: ServerResponse, path: string, me: Person) {
  const method = request.method ?? 'GET'
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks)
  const body = (
    request.headers['content-type']?.includes('json') && raw.length ? JSON.parse(raw.toString()) : {}
  ) as Record<string, string>
  const send = (status: number, value?: unknown) => {
    response.writeHead(status, {
      'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
      'Cache-Control': 'no-store',
    })
    response.end(value === undefined ? undefined : JSON.stringify(value))
  }
  const refuse = (status: number, name: string) => send(status, { code: name, status, detail: name })
  const signIn = () =>
    response.setHeader('Set-Cookie', [
      `${sessionCookie}=1; Path=/; HttpOnly; SameSite=Lax`,
      `${csrfCookie}=token; Path=/; SameSite=Lax`,
    ])
  const signOut = () =>
    response.setHeader('Set-Cookie', [
      `${sessionCookie}=; Path=/; Max-Age=0`,
      `${csrfCookie}=; Path=/; Max-Age=0`,
    ])
  const finishSignIn = () => {
    if (state.totp) return send(202, { kind: 'login', challenge: challengeValue, expires_at: expires() })
    signIn()
    return send(200, { id: me.id, email: me.email })
  }
  const profile = () =>
    send(200, {
      account_id: me.id,
      email: me.email,
      display_name: me.name || null,
      picture_version: me.picture_version ?? null,
    })
  const begin = (kind: Attempt['kind']) => {
    state.attempt = { id: '0195' + randomUUID().slice(4, 14) + '7' + randomUUID().slice(15), kind }
    if (kind === 'credential') state.attempt.operation = body.operation
    return send(200, {
      authorization_url: 'https://id.example.com/authorize?state=x',
      attempt_id: state.attempt.id,
    })
  }
  const signedIn = cookies(request).get(sessionCookie) === '1'
  const route = `${method} ${path}`

  switch (route) {
    case 'POST /v1/email-confirmations/confirm':
      if (!state.verification || body.token !== 'v'.repeat(43)) return refuse(400, 'invalid')
      state.verification = false
      state.verified = true
      return send(204)
    case 'POST /v1/account-deletions/preview':
    case 'POST /v1/account-deletions/confirm':
      if (!state.pending || body.token !== 'd'.repeat(43)) return refuse(400, 'invalid')
      if (path.endsWith('/preview')) return send(200, { email: me.email, expires_at: expires() })
      state.pending = false
      signOut()
      return send(202, { status: 'accepted' })
    case 'GET /v1/sign-in-methods':
      return send(200, {
        password: true,
        signup: false,
        signup_mode: 'closed',
        passkey: state.passkeys,
        password_reset: state.reset,
        email_sign_in: false,
        providers: [provider],
      })
    case 'POST /v1/sessions/oidc/start':
      return begin('login')
    case 'POST /v1/sessions':
      if (!state.password || body.password !== state.password) return refuse(401, 'unauthorized')
      return finishSignIn()
    case 'POST /v1/sessions/complete':
      if (body.challenge !== challengeValue || body.totp_code !== code) return refuse(401, 'unauthorized')
      signIn()
      return send(200, { id: me.id, email: me.email })
    case 'POST /v1/sessions/passkeys/begin':
      return send(200, {
        publicKey: { challenge: challengeValue, rpId: 'localhost', userVerification: 'required' },
      })
    case 'POST /v1/sessions/passkeys/finish':
      if (!state.registered.some((key) => key.id === body.id)) return refuse(401, 'unauthorized')
      signIn()
      return send(200, { id: me.id, email: me.email })
    case 'POST /v1/oidc/results': {
      const attempt = state.attempt
      state.attempt = undefined
      if (!attempt || attempt.id !== body.attempt_id) return refuse(410, 'oidc_stale')
      if (state.provider === 'refused') return refuse(403, 'oidc_refused')
      if (state.provider === 'failed') return refuse(502, 'oidc_failed')
      if (attempt.kind === 'login') return finishSignIn()
      if (!signedIn || !trusted(request)) return refuse(410, 'oidc_stale')
      if (attempt.kind === 'link') {
        state.identities.push({ subject: 'second', email: 'second@example.com' })
        return send(204)
      }
      return send(202, {
        kind: attempt.kind,
        operation: attempt.operation,
        challenge: challengeValue,
        expires_at: expires(),
      })
    }
  }

  if (!signedIn) return refuse(401, 'unauthorized')
  if (method !== 'GET' && !trusted(request)) return refuse(403, 'forbidden')
  // What a sensitive change needs: a proof, and the second factor beside it.
  const proven = () => {
    const proof =
      body.challenge === challengeValue || Boolean(state.password && body.current_password === state.password)
    if (!proof && (state.stale || path.endsWith('/deletion'))) {
      refuse(403, 'fresh_authentication_required')
      return false
    }
    if (proof && state.totp && body.totp_code !== code) {
      refuse(401, 'unauthorized')
      return false
    }
    return true
  }

  switch (route) {
    case 'GET /v1/sessions/current':
      return send(200, { id: me.id, email: me.email })
    case 'DELETE /v1/sessions/current':
      signOut()
      return send(204)
    case 'GET /v1/accounts/current/profile':
      return profile()
    case 'PUT /v1/accounts/current/profile':
      me.name = body.display_name ?? ''
      return profile()
    case 'PUT /v1/accounts/current/profile/picture':
      state.picture = raw
      state.pictureType = request.headers['content-type'] ?? ''
      me.picture_version = randomUUID()
      return profile()
    case 'DELETE /v1/accounts/current/profile/picture':
      delete me.picture_version
      return profile()
    case 'GET /v1/accounts/current/sign-in-methods':
      return send(200, {
        password_set: Boolean(state.password),
        totp_enabled: state.totp,
        recovery_codes_remaining: state.totp ? 10 : 0,
        identities: {
          items: state.identities.map((identity) => ({
            ...identity,
            provider,
            linked_at: '2026-12-01T08:00:00Z',
            removable: state.identities.length > 1 || Boolean(state.password),
          })),
          next_cursor: '',
        },
      })
    case 'GET /v1/accounts/current/passkeys':
      return send(200, { items: state.registered, next_cursor: '' })
    case 'GET /v1/accounts/current/api-keys':
      return send(200, { items: state.keys, next_cursor: '' })
    case 'POST /v1/accounts/current/oidc/start':
      return proven() ? begin('link') : undefined
    case 'POST /v1/accounts/current/credential-changes/oidc/start':
      return begin('credential')
    case 'POST /v1/accounts/current/deletion/oidc/start':
      return begin('deletion')
    case 'POST /v1/accounts/current/oidc/unlink':
      if (!proven()) return
      state.identities = state.identities.filter((identity) => identity.subject !== body.subject)
      return send(204)
    case 'POST /v1/accounts/current/password':
      if (!proven()) return
      state.password = body.new_password!
      signOut()
      return send(204)
    case 'POST /v1/accounts/current/totp-enrollments':
      if (!proven()) return
      return send(201, {
        provisioning_uri: 'otpauth://totp/Inbox%20Agent:alex?secret=ABCDEFGH&issuer=Inbox%20Agent',
        expires_at: expires(),
      })
    case 'POST /v1/accounts/current/totp-enrollments/confirm':
      if (body.totp_code !== code) return refuse(401, 'unauthorized')
      state.totp = true
      return send(200, { recovery_codes: Array.from({ length: 10 }, (_, i) => `abcde-23456-789ab-cdef${i}`) })
    case 'POST /v1/accounts/current/totp/disable':
      if (!proven()) return
      state.totp = false
      return send(204)
    case 'POST /v1/accounts/current/passkeys/registration/begin':
      if (!proven()) return
      return send(200, {
        publicKey: {
          rp: { id: 'localhost', name: 'Inbox Agent' },
          user: { id: 'YWxleA', name: me.email, displayName: me.email },
          challenge: challengeValue,
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        },
      })
    case 'POST /v1/accounts/current/passkeys/registration/finish':
      state.registered.push({ id: body.id!, created_at: '2026-12-01T08:00:00Z' })
      return send(201, state.registered.at(-1))
    case 'POST /v1/accounts/current/api-keys': {
      if (!['read', 'write'].includes(body.scope ?? '')) return refuse(400, 'invalid')
      if (!proven()) return
      const at = '2026-12-01T08:00:00Z'
      const key = { id: randomUUID(), name: body.name!, scope: body.scope!, created_at: at, updated_at: at }
      state.keys.push(key)
      return send(201, { key, secret: 'ia_' + 'k'.repeat(43) })
    }
    case 'GET /v1/accounts/current/deletion':
      return send(200, {
        pending: state.pending,
        email_confirmation_required: me.smtp_enabled && state.verified,
      })
    case 'POST /v1/accounts/current/email-confirmation':
      state.verification = true
      return send(202)
    case 'DELETE /v1/accounts/current/deletion':
      state.pending = false
      return send(204)
    case 'POST /v1/accounts/current/deletion':
      if (!proven()) return
      if (me.smtp_enabled) {
        if (!state.verified) return refuse(409, 'deletion_refused')
        state.pending = true
        return send(202, { status: 'confirmation_pending' })
      }
      signOut()
      return send(202, { status: 'accepted' })
  }
  if (method === 'DELETE' && path.startsWith('/v1/accounts/current/api-keys/')) {
    state.keys = state.keys.filter((key) => !path.endsWith(key.id))
    return send(204)
  }
  if (method === 'GET' && state.picture && path.endsWith(`/pictures/${me.picture_version}`)) {
    response.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(state.picture)
    return
  }
  return refuse(404, 'missing')
}
