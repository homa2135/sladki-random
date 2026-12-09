import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { serve } from '../apps/server/index.ts'
import { packet } from '../shared/party.ts'
const server = serve({ host: '127.0.0.1', port: 0, origins: [] })
await once(server.server, 'listening')
const url = 'ws://127.0.0.1:' + server.server.address().port + '/party'
async function client() {
  const ws = new WebSocket(url),
    queue = []
  let room = '',
    member = ''
  ws.on('message', (buf) => {
    const m = JSON.parse(buf)
    queue.push(m)
    if (m.type === 'session.ok') {
      room = m.room
      member = m.member
    }
  })
  await once(ws, 'open')
  return {
    send(type, data = {}) {
      ws.send(JSON.stringify(packet(type, room, member, data)))
    },
    async next(type, fn = () => true) {
      const deadline = Date.now() + 15000
      while (Date.now() < deadline) {
        const i = queue.findIndex((m) => m.type === type && fn(m.data))
        if (i >= 0) return queue.splice(i, 1)[0]
        await new Promise((r) => setTimeout(r, 25))
      }
      throw Error('Missing ' + type)
    },
    get room() {
      return room
    },
    get id() {
      return member
    },
  }
}
let exe
try {
  const owner = await client(),
    guest = await client(),
    testReceiver = await client()
  owner.send('party.create', { nickname: 'Desktop', name: 'Windows smoke' })
  await owner.next('session.ok')
  guest.send('party.join', { nickname: 'Protocol fixture', code: owner.room })
  await guest.next('session.ok')
  guest.send('client.code')
  testReceiver.send('client.claim', { code: (await guest.next('client.code')).data.code })
  guest.send('client.confirm', { request: (await guest.next('client.confirmation')).data.request })
  await testReceiver.next('session.ok')
  guest.send('challenge.consent', { enabled: true })
  await testReceiver.next('party.state', (r) => r.members.find((p) => p.id === guest.id).consent)
  testReceiver.send('client.arm', { enabled: true, minInterval: 5 })
  owner.send('client.code')
  const pairing = (await owner.next('client.code')).data.code
  exe = spawn('./portable/SweetClient.exe', ['--network-smoke', url, pairing])
  const finished = once(exe, 'exit')
  owner.send('client.confirm', { request: (await owner.next('client.confirmation')).data.request })
  const outbound = await testReceiver.next('debuff.received')
  testReceiver.send('debuff.status', { event: outbound.data.event, status: 'received' })
  testReceiver.send('debuff.status', { event: outbound.data.event, status: 'completed' })
  guest.send('debuff.send', { target: owner.id, effect: 'charge' })
  await guest.next('party.state', (r) => r.history.some((h) => h.to === owner.id && h.status === 'completed'))
  assert.equal((await finished)[0], 0)
  console.log(
    'Windows app paired, armed locally, sent a hotkey action, rendered and acknowledged a remote charge, disabled effects and unpaired.',
  )
} catch (e) {
  console.error(await readFile('network-smoke-error.txt', 'utf8').catch(() => ''))
  throw e
} finally {
  exe?.kill()
  server.close()
}
