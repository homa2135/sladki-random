import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../apps/server/index.ts'
import { Store } from '../apps/server/rooms.ts'
import { HttpClient } from './http-client.mjs'
import { items, validateBuild } from '../src/model.ts'
import { commandPacket, type Packet } from '../shared/party.ts'

test('HTTP long-poll room, idempotency, scoped pairing, consent, receipts, reconnect and durable cooldown', async (t) => {
  const path = join(mkdtempSync(join(tmpdir(), 'sweet-party-')), 'store.json')
  const server = serve({ host: '127.0.0.1', port: 0, origins: [], path, pollMs: 250, onlineMs: 700 })
  await once(server.server, 'listening')
  const address = server.server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port + '/api/party'
  const clients: HttpClient[] = []
  const connect = () => {
    const client = new HttpClient(url)
    clients.push(client)
    return client
  }
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()))
    server.close()
    server.server.closeAllConnections()
  })

  const a = connect(), b = connect(), desk = connect(), foreign = connect()
  await a.command('party.create', { nickname: 'Один', name: 'Комната' })
  await a.wait('session.ok')
  const first = a.auth!
  await b.command('party.join', { nickname: 'Два', code: first.room })
  await b.wait('session.ok')
  const second = b.auth!
  await b.command('party.close')
  await b.wait('error')
  await foreign.command('party.create', { nickname: 'Три', name: 'Другая' })
  await foreign.wait('session.ok')
  await foreign.command('party.rename', { nickname: 'Посторонний' }, first)
  await foreign.wait('error')
  await a.command('party.ready', { enabled: true })
  await b.command('party.ready', { enabled: true })
  await a.state((room) => room.members.every((person) => person.ready) && room.members.length === 2)
  await a.command('random.start', { kind: 'all', scope: 'party' })
  const result = await b.state((room) => room.round?.kind === 'all')
  assert.notEqual(result.members[0].hero, result.members[1].hero)
  assert.notEqual(result.members[0].role, result.members[1].role)
  for (const person of result.members)
    assert.ok(validateBuild(person.build.map((id) => items.find((item) => item.id === id)!)))

  await b.command('client.code')
  const pairing = (await b.wait('client.code')).data
  await desk.command('client.claim', { code: String(pairing.code) })
  await desk.wait('client.pending')
  const confirmation = await b.wait('client.confirmation')
  const rogue = connect()
  await rogue.command('client.claim', { code: String(pairing.code) })
  await rogue.wait('error')
  await a.command('client.confirm', { request: String(confirmation.data.request) })
  await a.wait('error')
  await b.command('client.confirm', { request: String(confirmation.data.request) })
  await desk.wait('session.ok')
  await a.state((room) => room.members[1]?.client)
  await desk.command('party.close')
  await desk.wait('error')
  await a.command('challenge.consent', { enabled: true })
  await a.state((room) => room.members[0].consent)
  const payload = { target: second.member, effect: 'charge' } as const
  await a.command('debuff.send', payload)
  await a.wait('error')
  await b.command('challenge.consent', { enabled: true })
  await desk.state((room) => room.members[1]?.consent)
  await desk.command('client.arm', { enabled: true, minInterval: 10 })
  await a.state((room) => room.members[1]?.armed)
  const sent = a.make('debuff.send', payload)
  await a.send(sent)
  const event = (await desk.wait('debuff.received')).data
  assert.equal(await a.send(sent), 200, 'same request ID is an idempotent retry')
  assert.equal(server.store.entries.get(first.room)!.state.history.length, 1)
  await a.command('debuff.send', payload)
  await a.wait('error', (message) => /перезарядке/.test(String(message.data.message)))
  await desk.command('debuff.status', { event: String(event.event), status: 'received' })
  await a.state((room) => room.history[0]?.status === 'received')
  await desk.command('debuff.status', { event: String(event.event), status: 'completed' })
  const done = await a.state((room) => room.history[0]?.status === 'completed')
  assert.ok(done.members[0].nextSend > Date.now() + 80_000)
  assert.equal(done.history.length, 1)
  server.store.flush()
  const restored = new Store(path).entries.get(first.room)!
  assert.equal(restored.state.members[0].nextSend, done.members[0].nextSend)
  assert.equal(restored.state.members[1].armed, false)

  await b.close() // Only the browser disappears; the paired desktop remains online and armed.
  const alive = await a.state((room) => !room.members[1]?.web && room.members[1]?.client)
  assert.equal(alive.members[1].armed, true)
  const resumed = connect()
  await resumed.command('session.resume', { token: second.token }, second)
  await resumed.wait('session.ok')
  const snapshot = await resumed.state()
  assert.equal(snapshot.history[0].id, event.event)
  await resumed.command('client.unpair')
  await desk.wait('session.ended')
  await a.state((room) => !room.members[1]?.client)
  await a.command('party.reset')
  await resumed.state((room) => !!room.reset && !!room.members[0].hero)
  await resumed.command('party.confirm')
  await a.state((room) => !room.reset && !room.members[0].hero)
  await a.command('party.transfer', { target: second.member })
  await resumed.state((room) => room.host === second.member)
  await a.command('party.leave')
  await resumed.state((room) => room.members.length === 1)
  await resumed.command('party.close')
  await resumed.wait('session.ended')
  assert.ok(!server.store.entries.has(first.room))
})

test('room state and both sessions survive a real backend restart', async (t) => {
  const path = join(mkdtempSync(join(tmpdir(), 'sweet-party-restart-')), 'store.json')
  let server = serve({ host: '127.0.0.1', port: 0, origins: [], path, pollMs: 100, onlineMs: 700 })
  await once(server.server, 'listening')
  let url = 'http://127.0.0.1:' + (server.server.address() as { port: number }).port + '/api/party'
  const clients: HttpClient[] = []
  const track = (client: HttpClient) => { clients.push(client); return client }
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()))
    server.close()
    server.server.closeAllConnections()
  })

  const a = track(new HttpClient(url)), b = track(new HttpClient(url))
  await a.command('party.create', { nickname: 'До перезапуска', name: 'Сохранённая комната' })
  await a.wait('session.ok')
  await b.command('party.join', { nickname: 'Второй', code: a.auth!.room })
  await b.wait('session.ok')
  await a.command('party.ready', { enabled: true })
  await b.command('party.ready', { enabled: true })
  await a.state((room) => room.members.length === 2 && room.members.every((person) => person.ready))
  await a.command('random.start', { kind: 'all', scope: 'party' })
  const before = await b.state((room) => room.round?.kind === 'all')
  const savedA = { ...a.auth!, id: a.id }, savedB = { ...b.auth!, id: b.id }
  await Promise.all([a.close(), b.close()])
  server.close()
  server.server.closeAllConnections()

  server = serve({ host: '127.0.0.1', port: 0, origins: [], path, pollMs: 100, onlineMs: 700 })
  await once(server.server, 'listening')
  url = 'http://127.0.0.1:' + (server.server.address() as { port: number }).port + '/api/party'
  for (const saved of [savedA, savedB]) {
    const resumed = track(new HttpClient(url))
    resumed.id = saved.id
    resumed.auth = { room: saved.room, member: saved.member, token: saved.token }
    await resumed.command('session.resume', { token: saved.token }, saved)
    await resumed.wait('session.ok')
    const after = await resumed.state()
    assert.equal(after.code, before.code)
    assert.equal(after.round?.id, before.round?.id)
    assert.deepEqual(after.members.map((person) => [person.id, person.hero, person.role, person.build]),
      before.members.map((person) => [person.id, person.hero, person.role, person.build]))
  }
})

test('host controls migrate even while the former host desktop stays online', async () => {
  const server = serve({ host: '127.0.0.1', port: 0, origins: [], pollMs: 20, onlineMs: 100, hostMigrationMs: 150 })
  await once(server.server, 'listening')
  const url = 'http://127.0.0.1:' + (server.server.address() as { port: number }).port + '/api/party'
  const clients: HttpClient[] = []
  const connect = () => {
    const client = new HttpClient(url)
    clients.push(client)
    return client
  }
  try {
    const host = connect(), guest = connect(), desk = connect()
    await host.command('party.create', { nickname: 'Host', name: 'Migration' })
    await host.wait('session.ok')
    await guest.command('party.join', { nickname: 'Guest', code: host.auth.room })
    await guest.wait('session.ok')
    await host.command('client.code', {})
    const pairing = (await host.wait('client.code')).data
    await desk.command('client.claim', { code: String(pairing.code) })
    await desk.wait('client.pending')
    const confirmation = await host.wait('client.confirmation')
    await host.command('client.confirm', { request: String(confirmation.data.request) })
    await desk.wait('session.ok')
    await desk.state((room) => room.members.find((person) => person.id === host.auth.member)?.client)
    const formerHost = host.auth.member
    await host.close() // Network loss, not party.leave; the paired desktop remains.
    const migrated = await guest.state((room) => room.host === guest.auth.member)
    const previous = migrated.members.find((person) => person.id === formerHost)
    assert.equal(previous.web, false)
    assert.equal(previous.client, true)
    assert.equal(await guest.command('party.close'), 200)
    await desk.wait('session.ended')
  } finally {
    await Promise.all(clients.map((client) => client.close()))
    server.close()
    server.server.closeAllConnections()
  }
})

test('cached replies require the same command and a credential after claim', async () => {
  const server = serve({ host: '127.0.0.1', port: 0, origins: [], pollMs: 20 })
  await once(server.server, 'listening')
  try {
    const port = (server.server.address() as { port: number }).port
    const post = (path: string, payload: object) => fetch(`http://127.0.0.1:${port}/api/party${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    })
    const client = crypto.randomUUID()
    const create = commandPacket('party.create', '', '', { name: 'Replay', nickname: 'Owner' }, client, 0, 0)
    let response = await post('/command', create)
    assert.equal(response.status, 200)
    const created = await response.json()
    const session = created.messages.find((message: Packet) => message.type === 'session.ok')
    assert.ok(session)
    const credential = String(session.data.token)

    // Before the credential is used, an exact retry can recover a lost response.
    response = await post('/command', create)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), created)

    const ready = commandPacket('party.ready', session.room, session.member, { enabled: false },
      client, created.cursor, created.revision, credential)
    response = await post('/command', ready)
    assert.equal(response.status, 200)
    const readyReply = await response.json()

    response = await post('/command', create)
    assert.equal(response.status, 401, 'client ID alone cannot reopen a used credential')
    response = await post('/command', { ...create, token: credential })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), created)

    const withoutToken = Object.fromEntries(Object.entries(ready).filter(([key]) => key !== 'token'))
    response = await post('/command', withoutToken)
    assert.equal(response.status, 401, 'cached room events require a token')
    response = await post('/command', {
      ...ready, command: { ...ready.command, data: { enabled: true } },
    })
    assert.equal(response.status, 409, 'the same ID cannot change the command body')

    response = await post('/poll', {
      v: 2, client, cursor: readyReply.cursor, revision: 0,
      room: session.room, member: session.member, token: credential, at: Date.now(),
    })
    assert.equal(response.status, 200)
    const polled = await response.json()
    const state = polled.messages.find((message: Packet) => message.type === 'party.state')?.data
    assert.equal(state.members[0].ready, false)
  } finally {
    server.close()
    server.server.closeAllConnections()
  }
})

test('trusted proxy addresses and CORS origins are explicit and validated', async () => {
  for (const trustProxy of [false, true]) {
    const server = serve({ host: '127.0.0.1', port: 0, origins: ['https://allowed.example'], trustProxy, pollMs: 20 })
    await once(server.server, 'listening')
    try {
      const port = (server.server.address() as { port: number }).port
      const id = crypto.randomUUID()
      const command = commandPacket('party.create', '', '', { name: 'Proxy IP', nickname: 'IP' }, id, 0, 0)
      const response = await fetch(`http://127.0.0.1:${port}/api/party/command`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.10, 203.0.113.7' },
        body: JSON.stringify(command),
      })
      assert.equal(response.status, 200)
      assert.equal(server.peers.get(id)?.ip, trustProxy ? '203.0.113.7' : '127.0.0.1')
      if (trustProxy) {
        const invalid = await fetch(`http://127.0.0.1:${port}/api/party/command`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': 'not-an-ip' }, body: '{}',
        })
        assert.equal(invalid.status, 400)
        assert.match((await invalid.json()).error.message, /X-Forwarded-For/)
        const forbidden = await fetch(`http://127.0.0.1:${port}/api/party/command`, {
          method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}',
        })
        assert.equal(forbidden.status, 403)
        assert.equal(forbidden.headers.get('access-control-allow-origin'), null)
        const allowed = await fetch(`http://127.0.0.1:${port}/api/party/command`, {
          method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://allowed.example' }, body: '{}',
        })
        assert.equal(allowed.status, 400)
        assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example')
      }
    } finally {
      server.close()
      server.server.closeAllConnections()
    }
  }
})
