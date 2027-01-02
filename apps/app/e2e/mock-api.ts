// SPDX-License-Identifier: Elastic-2.0

// A small stand-in for the Inbox Agent API, for the browser tests. It answers the calls of the web
// app and keeps the changes in memory. It is not a server.
// `POST /__mock/reset` puts the data back, `POST /__mock/empty` removes the mailboxes and messages,
// `POST /__mock/sign-in-failed` breaks the mailbox, `POST /__mock/no-move` takes away moving,
// `POST /__mock/arrive` reports a new message, `POST /__mock/no-trash` takes away the trash,
// `POST /__mock/push` turns notifications on, `POST /__mock/other-browser` adds another browser,
// `POST /__mock/no-model` takes the model away and `POST /__mock/second-mailbox` adds a mailbox.
// A cleanup stays running until it is stopped. `POST /__mock/github` adds two lists with proposals of
// a rule, `POST /__mock/suggest` adds a suggested rule and `POST /__mock/two-mailboxes` adds a
// mailbox and a rule for each of the two, and `POST /__mock/example?locale=de-DE` loads the invented
// day of the screenshots. `POST /__mock/filed` adds mail that a rule moved by itself,
// `POST /__mock/held` adds a held rule and `POST /__mock/begun` a run that stopped in its first
// batch. `POST /__mock/legacy` adds a folder that was remembered before it was a visible rule,
// `POST /__mock/many-folders` adds more of them than one page holds,
// `POST /__mock/example-rules?locale=de-DE` the invented rules of the screenshots, and
// `POST /__mock/rename-folder` renames Travel at the server. `GET /__mock/calls` lists the changing requests.
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import {
  addExampleRules,
  addFiled,
  addGitHubLists,
  addBegunRun,
  addMatchingRules,
  addMovingRule,
  addSecondMailbox,
  id,
  longList,
  mailboxId,
  seed,
  summaryNotFailed,
  senders,
  suggestion,
  today,
  type State,
  type StoredMessage,
} from './data.ts'
import { exampleDay } from './example-day.ts'
import { accounts, changeAccounts, cookies, resetAccounts, sessionCookie, trusted } from './mock-accounts.ts'

const port = Number(process.env.E2E_API_PORT ?? 8791)
const self = `http://127.0.0.1:${port}`

let personal:
  | {
      name: string
      protocol: string
      endpoint: string
      provider: string
      id: string
      hasKey: boolean
      eligible: boolean
      country: string
    }
  | undefined
let state: State = seed()
let counter = 50_000
let calls: { method: string; path: string; body: unknown }[] = []
const streams = new Set<ServerResponse>()

function publish(event: 'messages' | 'mailboxes' | 'cleanup') {
  for (const stream of streams) stream.write(`event: ${event}\ndata: {}\n\n`)
}

function send(response: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) {
    response.writeHead(status).end()
    return
  }
  const type = status >= 400 ? 'application/problem+json' : 'application/json'
  response.writeHead(status, { 'Content-Type': type }).end(JSON.stringify(body))
}

const problem = (response: ServerResponse, status: number, code: string) =>
  send(response, status, { title: code, status, code })

async function read(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = ''
  for await (const chunk of request) text += chunk
  return text ? JSON.parse(text) : {}
}

type DoneFolder = State['doneFolders'][number]
type Rule = State['rules'][number]

const keyOf = (m: StoredMessage) =>
  m.list_id
    ? { key_kind: 'list' as const, key_value: m.list_id.toLowerCase() }
    : { key_kind: 'sender' as const, key_value: m.sender_address.toLowerCase() }
const sameKey = (a: ReturnType<typeof keyOf>, b: ReturnType<typeof keyOf>) =>
  a.key_kind === b.key_kind && a.key_value === b.key_value
const ruleKey = (rule: Rule) =>
  rule.list_id
    ? { key_kind: 'list' as const, key_value: rule.list_id.toLowerCase() }
    : { key_kind: 'sender' as const, key_value: (rule.sender ?? '').toLowerCase() }

/** The rule that moves new mail of this key in this mailbox. */
const ruleFor = (mailbox: string, key: ReturnType<typeof keyOf>) =>
  state.rules.find(
    (rule) => rule.action === 'move' && rule.mailbox_id === mailbox && sameKey(ruleKey(rule), key),
  )
const folderFor = (mailbox: string, key: ReturnType<typeof keyOf>) =>
  state.doneFolders.find((entry) => entry.mailbox_id === mailbox && sameKey(entry, key))

/** Done with what is saved for the mail, the way the server answers it. */
function done(m: StoredMessage): StoredMessage['done'] {
  if (!m.done) return undefined
  const saved = folderFor(m.mailbox_id, keyOf(m))
  const rule = ruleFor(m.mailbox_id, keyOf(m))
  const first = rule
    ? { folder: rule.target_folder!, source: 'rule' as const }
    : saved?.enabled && m.done.source !== 'rule'
      ? { folder: saved.folder, source: saved.key_kind }
      : {}
  return {
    ...m.done,
    ...first,
    ...(saved ? { preference: { id: saved.id, folder: saved.folder, enabled: saved.enabled } } : {}),
    ...(rule
      ? { arrival_rule: { id: rule.id, folder: rule.target_folder!, automatic: rule.automatic } }
      : {}),
  }
}

const view = ({ group: _group, reply_to: _replyTo, ...message }: StoredMessage) => ({
  ...message,
  done: done(message as StoredMessage),
})

function saveFolder(mailbox_id: string, key: ReturnType<typeof keyOf>, folder: string) {
  const entry: DoneFolder = folderFor(mailbox_id, key) ?? {
    id: id(counter++),
    mailbox_id,
    ...key,
    folder,
    enabled: true,
  }
  Object.assign(entry, { folder, enabled: true })
  state.doneFolders = [entry, ...state.doneFolders.filter((other) => other !== entry)]
  return { kind: 'done_folder', id: entry.id }
}

function saveRule(mailbox_id: string, key: ReturnType<typeof keyOf>, folder: string, automatic: boolean) {
  const rule: Rule = ruleFor(mailbox_id, key) ?? {
    id: id(counter++),
    mailbox_id,
    ...(key.key_kind === 'list' ? { list_id: key.key_value } : { sender: key.key_value }),
    category: 'info',
    action: 'move',
    automatic,
  }
  Object.assign(rule, { target_folder: folder, automatic })
  state.rules = [rule, ...state.rules.filter((other) => other !== rule)]
  return { kind: 'rule', id: rule.id }
}

function forget(entryId: unknown) {
  state.doneFolders = state.doneFolders.filter((entry) => entry.id !== entryId)
  state.rules = state.rules.filter((rule) => rule.id !== entryId)
}

const usable = (folder: string) => state.folders.includes(folder) && folder !== 'Trash'

function ofDay(date: string) {
  return date === today() ? state.messages.filter((m) => m.in_inbox || !m.action?.is_done_action) : []
}

/** What the rules did by themselves, one entry per rule. */
function automaticOf(messages: StoredMessage[]) {
  const done = messages.filter((message) => message.action?.automatic)
  return [...new Set(done.map((message) => message.rule_id))].map((rule_id) => {
    const own = done.filter((message) => message.rule_id === rule_id)
    return {
      rule_id,
      done: own.length,
      failed: 0,
      undoable: own.filter((message) => !message.action!.undo_state).length,
    }
  })
}

function day(date: string) {
  const messages = ofDay(date)
  const count = (group: string) => messages.filter((message) => message.group === group).length
  const grouped = messages.filter((message) => message.state === 'grouped')
  const lists = [...new Set(grouped.flatMap((message) => message.list_id ?? []))]
    .map((list_id) => {
      const all = grouped.filter((message) => message.list_id === list_id)
      return {
        list_id,
        count: all.length,
        unread: all.filter((message) => !message.seen).length,
        in_inbox: all.filter((message) => message.in_inbox).length,
        open_proposals: all.filter((message) => message.action?.state === 'proposed').length,
      }
    })
    .sort((a, b) => b.count - a.count)
  return {
    date,
    counts: {
      needs_you: count('needs_you'),
      info: count('info'),
      newsletter: count('newsletter'),
      automated: count('automated'),
      not_summarized: count('not_summarized'),
    },
    lists,
    mailboxes: state.mailboxes,
    automatic: automaticOf(messages),
    finished: state.messages
      .filter((m) => m.action?.is_done_action && !m.in_inbox)
      .map((m) => ({ id: m.action!.id, subject: m.subject, folder: m.action!.target_folder })),
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', self)
  const path = url.pathname
  const method = request.method ?? 'GET'

  if (path === '/health') return send(response, 200, {})
  if (path === '/__mock/calls') return send(response, 200, calls)
  if (path.startsWith('/__mock/')) {
    const action = path.slice('/__mock/'.length)
    if (action === 'accounts') changeAccounts(await read(request))
    if (action === 'reset') {
      resetAccounts()
      personal = undefined
      state = seed()
      calls = []
    }
    if (action === 'summary-ready' || action === 'summary-failed') {
      const message = state.messages.find((m) => m.subject === 'Hard to read')!
      message.state = action === 'summary-ready' ? 'summarized' : 'failed'
      if (message.state === 'summarized') message.summary = 'Confirm your workshop seat.'
      publish('messages')
    }
    if (action === 'switch-account') {
      state.me = { ...state.me, id: id(3), name: 'Sam Example', email: 'sam@example.com' }
      state.messages = []
    }
    if (action === 'disconnect') {
      for (const stream of streams) stream.end()
    }
    if (action === 'empty') state = { ...state, mailboxes: [], messages: [] }
    if (action === 'sign-in-failed') {
      state.mailboxes[0]!.state = 'sign_in_failed'
      state.mailboxes[0]!.error_code = 'sign_in_failed'
    }
    if (action === 'no-move') state.mailboxes[0]!.move_supported = false
    if (action === 'no-trash') state.noTrash = true
    if (action === 'second-mailbox') {
      state.mailboxes.push({ ...state.mailboxes[0]!, id: id(counter++), name: 'Work' })
    }
    if (action === 'smtp') state.me.smtp_enabled = true
    if (action === 'no-model') state.me.model_configured = false
    // Any 65 bytes do: the browser of a test reaches no push service.
    if (action === 'push') state.me.push_public_key = Buffer.alloc(65, 4).toString('base64url')
    if (action === 'other-browser') {
      state.browsers.push({
        id: id(counter++),
        label: 'Safari, iPhone',
        fingerprint: '0'.repeat(64),
        created_at: '2026-12-01T08:00:00Z',
      })
    }
    if (action === 'done') {
      for (const m of state.messages) {
        if (m.subject === 'Invoice 42') m.rule_id = id(70_999)
        m.done = {
          folder: m.subject === 'Invoice 42' ? 'Invoices' : 'Archive',
          archive_folder: 'Archive',
          source: m.subject === 'Invoice 42' ? 'rule' : 'archive',
          available: true,
          move_supported: true,
          warning: m.subject === 'Invoice 42',
          // Not the rule of the mail: that one is the first to match and names no folder.
          ...(m.subject === 'Invoice 42' ? { other_rule: { id: id(70_998), folder: 'Invoices' } } : {}),
        }
      }
    }
    if (action === 'change-list-folder') {
      for (const m of state.messages) {
        if (m.list_id === longList && m.done) m.done.folder = 'Travel'
      }
    }
    if (action === 'change-folder') {
      const changed = state.messages.find((m) => m.subject === 'Invoice 42')!.done!
      changed.folder = changed.other_rule!.folder = 'Travel'
    }
    if (action === 'matching-rules') addMatchingRules(state)
    if (action === 'github') addGitHubLists(state)
    if (action === 'example') {
      state = exampleDay(url.searchParams.get('locale') === 'de-DE' ? 'de-DE' : 'en-US')
    }
    if (action === 'filed') addFiled(state)
    if (action === 'held') addMovingRule(state, { automatic: true, held_count: 1200 })
    if (action === 'begun') addBegunRun(state)
    if (action === 'legacy') {
      state.doneFolders.push({
        id: id(71_001),
        mailbox_id: mailboxId,
        key_kind: 'sender',
        key_value: 'jamie@example.com',
        folder: 'Travel',
        enabled: true,
      })
    }
    if (action === 'many-folders') {
      state.doneFolders.unshift(
        ...Array.from({ length: 60 }, (_, index) => ({
          id: id(counter++),
          mailbox_id: mailboxId,
          key_kind: 'sender' as const,
          key_value: `person${index}@example.org`,
          folder: 'Archive',
          enabled: true,
        })),
      )
    }
    if (action === 'example-rules') {
      addExampleRules(state, url.searchParams.get('locale') === 'de-DE' ? 'de-DE' : 'en-US')
    }
    if (action === 'rename-folder') {
      state.folders = state.folders.map((name) => (name === 'Travel' ? 'Trips' : name))
    }
    if (action === 'two-mailboxes') addSecondMailbox(state)
    if (action === 'suggest') state.suggestions = [suggestion(state)]
    if (action === 'arrive') {
      const first = state.messages[0]!
      const arrived: StoredMessage = {
        ...first,
        id: id(counter++),
        subject: 'Just arrived',
        in_inbox: true,
        action: undefined,
        rule_id: undefined,
        ...(first.done
          ? {
              done: {
                ...first.done,
                folder: 'Archive',
                source: 'archive',
                warning: false,
                other_rule: undefined,
              },
            }
          : {}),
      }
      const rule = ruleFor(arrived.mailbox_id, keyOf(arrived))
      if (rule?.automatic) {
        arrived.in_inbox = false
        arrived.rule_id = rule.id
        arrived.action = {
          id: id(counter++),
          kind: 'move',
          target_folder: rule.target_folder,
          proposed_by: 'rule',
          state: 'done',
          automatic: true,
        }
      }
      state.messages.unshift(arrived)
      publish('messages')
    }
    return send(response, 204)
  }

  if (path.startsWith('/auth/') && method !== 'GET') calls.push({ method, path, body: null })
  if (path.startsWith('/auth/')) return accounts(request, response, path.slice('/auth'.length), state.me)
  if (cookies(request).get(sessionCookie) !== '1') return problem(response, 401, 'unauthenticated')
  if (method !== 'GET' && !trusted(request)) return problem(response, 403, 'forbidden')

  const body = method === 'POST' || method === 'PUT' || method === 'PATCH' ? await read(request) : {}
  if (path.startsWith('/v1/me/model')) {
    const operator = {
      id: 'shared',
      protocol: 'openai',
      endpoint: 'http://localhost/v1',
      name: 'Shared',
      provider: 'Example Provider',
      country: 'DE',
      eligible: true,
      hasKey: false,
    }
    if (path.endsWith('/approval')) state.me.model_configured = method === 'PUT'
    else if (path.endsWith('/model') && method !== 'GET') {
      state.me.model_configured = false
      personal =
        method === 'DELETE'
          ? undefined
          : {
              id: 'personal',
              protocol: String(body.protocol),
              endpoint: String(body.endpoint),
              name: String(body.name),
              provider: new URL(String(body.endpoint)).host,
              country: '',
              hasKey: true,
              eligible: true,
            }
    }
    return send(response, 200, {
      enabled: state.me.model_configured,
      allowOwn: true,
      exhausted: false,
      operator,
      own: personal,
      effective: personal?.id ?? operator.id,
      diagnostic: path.endsWith('/test') ? 'success' : undefined,
    })
  }
  if (method !== 'GET') calls.push({ method, path, body })

  if (path === '/v1/events') {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    response.write(': connected\n\n')
    streams.add(response)
    request.on('close', () => streams.delete(response))
    return
  }
  if (path === '/v1/me/export') {
    response.setHeader('Content-Disposition', 'attachment; filename="inbox-agent-account.json"')
    return send(response, 200, { id: state.me.id, email: state.me.email })
  }
  if (path === '/v1/me') {
    if (method === 'PATCH') state.me = { ...state.me, ...body }
    return send(response, 200, state.me)
  }

  const [, , resource, item, action] = path.split('/')

  if (resource === 'rule-suggestions') {
    if (!item) return send(response, 200, { items: state.suggestions })
    state.suggestions = state.suggestions.filter((entry) => entry.id !== item)
    return send(response, 204)
  }

  if (resource === 'push-subscriptions') {
    if (method === 'GET') return send(response, 200, { items: state.browsers })
    if (method === 'DELETE') {
      state.browsers = state.browsers.filter((browser) => browser.id !== item)
      return send(response, 204)
    }
    const browser = {
      id: id(counter++),
      label: String(body.label),
      fingerprint: createHash('sha256').update(String(body.endpoint)).digest('hex'),
      created_at: new Date().toISOString(),
    }
    state.browsers.push(browser)
    return send(response, 201, browser)
  }

  if (resource === 'done-folders') {
    if (!item) {
      const limit = Number(url.searchParams.get('limit') ?? 50)
      const offset = Number(url.searchParams.get('cursor') ?? 0)
      return send(response, 200, {
        items: state.doneFolders.slice(offset, offset + limit),
        ...(offset + limit < state.doneFolders.length ? { next_cursor: String(offset + limit) } : {}),
      })
    }
    const entry = state.doneFolders.find((other) => other.id === item)
    if (!entry) return problem(response, 404, 'not_found')
    if (method === 'DELETE') {
      forget(item)
      return send(response, 204)
    }
    if (method === 'GET') return send(response, 200, entry)
    const folder = String(body.folder ?? entry.folder)
    if (body.enabled !== false && !usable(folder)) return problem(response, 409, 'folder_unavailable')
    if (action === 'convert') {
      const rule = ruleFor(entry.mailbox_id, entry)
      if (rule && body.replaces !== rule.id && (rule.target_folder !== folder || !rule.automatic)) {
        return send(response, 409, {
          title: 'Exists',
          status: 409,
          code: 'saved_entry_exists',
          saved: { kind: 'rule', id: rule.id },
        })
      }
      forget(item)
      return send(response, 200, saveRule(entry.mailbox_id, entry, folder, entry.enabled))
    }
    Object.assign(entry, body)
    return send(response, 200, entry)
  }

  if (resource === 'rules') {
    if (item === 'preview') {
      const word = String(body.subject ?? body.sender ?? '').toLowerCase()
      const matches = state.messages.filter((message) =>
        `${message.subject} ${message.sender_address}`.toLowerCase().includes(word),
      )
      return send(response, 200, {
        matches: matches.length,
        decided_earlier: state.rules.length && body.place === 'last' ? 1 : 0,
        sample: matches.slice(0, 5).map(view),
      })
    }
    if (!item) {
      if (method === 'GET') return send(response, 200, { items: state.rules })
      const { place, ...fields } = body
      const rule = { ...(fields as State['rules'][number]), id: id(counter++), automatic: false }
      if (place === 'first') state.rules.unshift(rule)
      else state.rules.push(rule)
      // The server suggests nothing that a rule decides already.
      state.suggestions = state.suggestions.filter((entry) => entry.rule.sender !== rule.sender)
      return send(response, 201, rule)
    }
    const index = state.rules.findIndex((rule) => rule.id === item)
    if (index < 0) return problem(response, 404, 'not_found')
    const found = state.rules[index]!
    if (action === 'preview') {
      const items = state.messages.filter((message) => message.sender_address === found.sender)
      return send(response, 200, { matches: items.length, items: items.map(view) })
    }
    if (action === 'convert') {
      const folder = String(body.folder ?? found.target_folder)
      if (!usable(folder)) return problem(response, 409, 'folder_unavailable')
      const key = ruleKey(found)
      const entry = folderFor(found.mailbox_id!, key)
      if (entry && body.replaces !== entry.id && (entry.folder !== folder || !entry.enabled)) {
        return send(response, 409, {
          title: 'Exists',
          status: 409,
          code: 'saved_entry_exists',
          saved: { kind: 'done_folder', id: entry.id },
        })
      }
      forget(item)
      return send(response, 200, saveFolder(found.mailbox_id!, key, folder))
    }
    if (action === 'switch-on' || action === 'switch-off' || action === 'continue') {
      found.automatic = action === 'switch-on' || (action === 'continue' && found.automatic)
      delete found.held_count
      return send(response, 200, found)
    }
    if (action === 'runs') {
      const run = {
        id: id(counter++),
        rule_id: found.id,
        mailbox_id: body.mailbox_id as string,
        kind: 'move' as const,
        target_folder: found.target_folder,
        also_mark_read: false,
        state: 'counting' as const,
        read_count: 0,
        inbox_count: 40,
        total_count: 0,
        processed_count: 0,
        skipped_count: 0,
        undone_count: 0,
        lost_count: 0,
        undoable_count: 0,
        created_at: new Date().toISOString(),
      }
      state.runs = [run]
      setTimeout(() => {
        Object.assign(run, { state: 'preview', read_count: 40, total_count: 3 })
        publish('cleanup')
      }, 300)
      return send(response, 201, run)
    }
    if (action === 'move') {
      const [moved] = state.rules.splice(index, 1)
      state.rules.splice(body.index as number, 0, moved!)
      return send(response, 200, { items: state.rules })
    }
    if (method === 'DELETE') {
      state.rules.splice(index, 1)
      return send(response, 204)
    }
    state.rules[index] = { ...(body as State['rules'][number]), id: item, automatic: false }
    return send(response, 200, state.rules[index])
  }

  if (resource === 'rule-runs') {
    if (!item) return send(response, 200, { items: state.runs })
    const run = state.runs.find((entry) => entry.id === item)
    if (!run) return problem(response, 404, 'not_found')
    if (action === 'sample') {
      return send(response, 200, {
        items: [
          {
            sender_name: 'Jamie',
            sender_address: 'jamie@example.com',
            subject: 'An old invoice',
            received_at: '2026-01-05T08:00:00Z',
          },
        ],
      })
    }
    if (action === 'confirm') {
      Object.assign(run, { state: 'done', processed_count: run.total_count, undoable_count: run.total_count })
    }
    if (action === 'stop') state.runs = []
    if (action === 'undo')
      Object.assign(run, { undo_state: 'done', undone_count: run.undoable_count, undoable_count: 0 })
    publish('cleanup')
    return send(response, 200, run)
  }

  if (resource === 'days') return send(response, 200, day(item!))

  if (resource === 'messages' && !item) {
    const limit = Number(url.searchParams.get('limit') ?? 50)
    const offset = Number(url.searchParams.get('cursor') ?? 0)
    const category = url.searchParams.get('category')
    const list = url.searchParams.get('list_id')
    const by = url.searchParams.get('automatic_by')
    const all = ofDay(url.searchParams.get('date') ?? '').filter(
      (message) =>
        (!by || (message.action?.automatic === true && message.rule_id === by)) &&
        (!category || (message.group === category && message.state !== 'grouped')) &&
        (!list || (message.list_id === list && message.state === 'grouped')),
    )
    return send(response, 200, {
      items: all.slice(offset, offset + limit).map(view),
      ...(offset + limit < all.length ? { next_cursor: String(offset + limit) } : {}),
    })
  }

  if (resource === 'messages') {
    const message = state.messages.find((m) => m.id === item)
    if (!message) return problem(response, 404, 'not_found')
    if (action === 'retry-summary') {
      if (message.state !== 'failed') return send(response, 409, summaryNotFailed)
      message.state = 'pending'
      return send(response, 202)
    }
    if (action === 'content') {
      if (message.subject === 'Your parcel arrived') return problem(response, 409, 'message_gone')
      return send(response, 200, {
        text: 'Hello,\n<script>alert(1)</script> see https://evil.example.com',
        truncated: true,
      })
    }
    if (action === 'reply-proposals') {
      const note = (body.note as string | undefined) ?? ''
      return send(response, 200, {
        text: `Hello,\n\nThursday suits me. ${note}`.trim(),
        recipient_name: message.sender_name,
        recipient_address: message.reply_to ?? message.sender_address,
        recipient_differs: message.reply_to !== undefined,
        subject: `Re: ${message.subject}`,
      })
    }
    if (action === 'drafts') return send(response, 201, { folder: 'Drafts' })
    if (action === 'actions') {
      const created = { id: id(counter++), proposed_by: 'person', state: 'confirmed', ...body }
      message.action = created as StoredMessage['action']
      publish('messages')
      return send(response, 201, created)
    }
    return send(response, 200, view(message))
  }

  if (resource === 'actions') {
    if (!item) {
      const ids = body.message_ids as string[]
      if (ids.length > 100) return problem(response, 400, 'invalid_request')
      const items = ids.map((messageId, index) => {
        const message = state.messages.find((m) => m.id === messageId)
        if (!message) return { id: messageId, result: 'not_found' }
        if (Array.isArray(body.done)) {
          const choice = body.done[index] as {
            folder: string
            override?: boolean
            remember?: boolean
            timing?: string
            replaces?: string
          }
          if (!choice.override && done(message)?.folder !== choice.folder) {
            return { id: messageId, result: 'destination_changed', done: done(message) }
          }
          if (choice.override && !usable(choice.folder)) {
            return { id: messageId, result: 'folder_unavailable', done: done(message) }
          }
          let saved
          if (choice.remember) {
            if (choice.replaces) forget(choice.replaces)
            const save = choice.timing === 'arrival' ? saveRule : saveFolder
            saved = save(message.mailbox_id, keyOf(message), choice.folder, true)
          }
          message.in_inbox = false
          message.action = {
            id: id(counter++),
            kind: 'move',
            target_folder: choice.folder,
            proposed_by: 'person',
            state: 'done',
            is_done_action: true,
          }
          return { id: messageId, result: 'confirmed', action_id: message.action.id, saved }
        }
        message.action = {
          id: id(counter++),
          kind: body.kind as 'archive',
          proposed_by: 'person',
          state: 'confirmed',
        }
        return { id: messageId, result: 'confirmed' }
      })
      publish('messages')
      return send(response, 200, { items })
    }
    const ids = body.ids as string[]
    if (ids.length > 100) return problem(response, 400, 'invalid_request')
    if (item === 'undo') {
      const items = ids.map((actionId) => {
        const found = state.messages.find((m) => m.action?.id === actionId)?.action
        if (found?.is_done_action) {
          state.messages.find((m) => m.action === found)!.in_inbox = true
          found.undo_state = 'done'
          return { id: actionId, result: 'undo_requested' }
        }
        if (!found?.automatic || found.undo_state) return { id: actionId, result: 'not_open' }
        found.undo_state = 'done'
        return { id: actionId, result: 'undo_requested' }
      })
      publish('messages')
      return send(response, 200, { items })
    }
    const next = item === 'confirm' ? 'confirmed' : 'dismissed'
    const items = ids.map((actionId) => {
      const found = state.messages.find((m) => m.action?.id === actionId)?.action
      if (found?.state !== 'proposed') return { id: actionId, result: 'not_open' }
      found.state = next
      return { id: actionId, result: next }
    })
    publish('messages')
    return send(response, 200, { items })
  }

  if (resource === 'senders') {
    return send(response, 200, {
      web_url: 'https://shop.example.com/unsubscribe?reader=1',
      mail_url: 'mailto:leave@shop.example.com?subject=unsubscribe',
    })
  }

  if (resource === 'cleanups') {
    const cleanup = state.cleanups.find((c) => c.id === item)
    if (!cleanup) return problem(response, 404, 'not_found')
    if (action === 'confirm' && cleanup.state === 'preview') {
      cleanup.state = 'running'
      cleanup.processed_count = 100
    }
    if (action === 'stop' && cleanup.state === 'running') cleanup.state = 'stopped'
    publish('cleanup')
    return send(response, 200, cleanup)
  }

  if (resource === 'mailboxes') {
    if (!item) {
      if (method === 'GET') return send(response, 200, { items: state.mailboxes })
      if (body.password === 'wrong') return problem(response, 422, 'sign_in_failed')
      const { password: _password, ...fields } = body
      const mailbox = {
        ...(fields as unknown as State['mailboxes'][number]),
        id: state.mailboxes.length ? id(counter++) : mailboxId,
        state: 'active' as const,
        proposal_folders: [],
        move_supported: true,
      }
      state.mailboxes.push(mailbox)
      publish('mailboxes')
      return send(response, 201, mailbox)
    }
    const mailbox = state.mailboxes.find((m) => m.id === item)
    if (!mailbox) return problem(response, 404, 'not_found')
    if (action === 'sync') return send(response, 202)
    // Only the first mailbox has an inbox that was scanned.
    const first = mailbox.id === mailboxId
    if (action === 'scan') {
      if (path.endsWith('/stop')) {
        delete state.scan.current
        publish('cleanup')
        return send(response, 204)
      }
      if (method === 'GET') return send(response, 200, first ? state.scan : {})
      // The mock reads the inbox at once: the finished scan is there with the next read.
      const scan = { read_count: 150, total_count: 150, started_at: new Date().toISOString() }
      state.scan = { finished: { ...scan, state: 'done', finished_at: scan.started_at } }
      state.senders = senders()
      publish('cleanup')
      return send(response, 202, state.scan.finished)
    }
    if (action === 'archive-sorts' && method === 'GET') return send(response, 200, [])
    if (action === 'services' && path.endsWith('/preview')) {
      return send(response, 200, {
        supported: true,
        items: ['Example Research', 'Example Travel'].map((name, index) => ({
          id: id(900 + index),
          settings: { kind: 'service', name },
          count: 5 - index,
          senders: [`updates@${name.split(' ')[1]!.toLowerCase()}.example.org`],
          folder: 'Archive/' + name,
          create: index === 0,
        })),
      })
    }
    if (action === 'senders' && Array.isArray(body)) {
      for (const entry of body as { id: string; folder: string }[]) {
        const sender = state.senders.find((s) => s.id === entry.id)
        if (!sender) continue
        sender.done_folder = entry.folder
        saveFolder(
          mailbox.id,
          { key_kind: 'sender', key_value: sender.sender_address.toLowerCase() },
          entry.folder,
        )
      }
      return send(response, 204)
    }
    if (action === 'senders') return send(response, 200, { items: first ? state.senders : [] })
    if (action === 'cleanups') {
      if (method === 'GET') {
        const items = first ? state.cleanups.filter((c) => c.state !== 'preview') : []
        return send(response, 200, { items })
      }
      const sender = state.senders.find((s) => s.id === body.sender_id)
      const created = {
        id: id(counter++),
        kind: body.kind as 'delete',
        state: 'preview' as const,
        ...(body.kind === 'delete' ? { target_folder: 'Trash' } : {}),
        ...(sender ? { sender_address: sender.sender_address } : {}),
        ...(body.older_than ? { older_than: body.older_than as string } : {}),
        total_count: sender?.total ?? 150,
        processed_count: 0,
        skipped_count: 0,
        created_at: new Date().toISOString(),
      }
      state.cleanups.unshift(created)
      return send(response, 201, {
        ...created,
        sample: [
          {
            sender_name: 'Weekly News',
            sender_address: 'news@shop.example.com',
            subject: '<b>Issue</b> 52',
            received_at: '2026-12-20T08:00:00Z',
          },
        ],
      })
    }
    if (action === 'folders' && method === 'POST') {
      const name = body.parent ? `${body.parent}/${body.name}` : String(body.name)
      state.folders.push(name)
      return send(response, 201, { name, archive: false, trash: false, drafts: false })
    }
    if (action === 'folders') {
      return send(response, 200, {
        items: state.folders
          .filter((name) => !(state.noTrash && name === 'Trash'))
          .map((name) => ({
            name,
            separator: '/',
            archive: name === 'Archive',
            trash: name === 'Trash',
            drafts: name === 'Drafts',
          })),
        move_supported: mailbox.move_supported,
      })
    }
    if (method === 'DELETE') {
      state.mailboxes = state.mailboxes.filter((m) => m !== mailbox)
      return send(response, 204)
    }
    if (method === 'PATCH') {
      const { password, ...changes } = body
      Object.assign(mailbox, changes)
      if (password) {
        mailbox.state = 'active'
        delete mailbox.error_code
      }
    }
    return send(response, 200, mailbox)
  }

  return problem(response, 404, 'not_found')
}).listen(port, '127.0.0.1', () => {
  console.log(`Mock API on ${self}`)
})
