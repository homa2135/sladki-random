import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { serve } from '../apps/server/index.ts'
import { Store } from '../apps/server/rooms.ts'
import { packet, type Room } from '../shared/party.ts'
import { items, validateBuild } from '../src/model.ts'

async function connect(url: string) {
  const ws = new WebSocket(url)
  const queue: any[] = []
  let room = '',
    member = '',
    token = ''
  ws.on('message', (buf) => {
    const msg = JSON.parse(buf.toString())
    queue.push(msg)
    if (msg.type === 'session.ok') {
      room = msg.room
      member = msg.member
      token = msg.data.token || token
    }
  })
  await once(ws, 'open')
  async function wait(type: string, accept: (msg: any) => boolean = () => true) {
    for (let i = 0; i < 200; i++) {
      const n = queue.findIndex((m) => m.type === type && accept(m))
      if (n >= 0) {
        const msg = queue[n]
        if (type === 'party.state')
          for (let j = n; j >= 0; j--) {
            if (queue[j].type === type) queue.splice(j, 1)
          }
        else queue.splice(n, 1)
        return msg
      }
      await new Promise((r) => setTimeout(r, 5))
    }
    throw Error('Timeout waiting for ' + type)
  }
  function send(type: string, data: object = {}, scope = { room, member }) {
    const m = packet(type, scope.room, scope.member, data)
    ws.send(JSON.stringify(m))
    return m
  }
  return {
    ws,
    send,
    wait,
    auth: () => ({ room, member, token }),
    state: async (f: (r: Room) => boolean = () => true) =>
      (await wait('party.state', (m) => f(m.data))).data as Room,
  }
}
test('real WebSocket room, scoped pairing, consent, receipt, replay, revocation and durable cooldown', async (t) => {
  const path = join(mkdtempSync(join(tmpdir(), 'sweet-party-')), 'store.json')
  const s = serve({ host: '127.0.0.1', port: 0, origins: [], path })
  await once(s.server, 'listening')
  const address = s.server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'ws://127.0.0.1:' + address.port + '/party'
  t.after(() => s.close())
  const a = await connect(url),
    b = await connect(url),
    desk = await connect(url),
    foreign = await connect(url)
  a.send('party.create', { nickname: 'Один', name: 'Комната' })
  await a.wait('session.ok')
  const first = a.auth()
  b.send('party.join', { nickname: 'Два', code: first.room })
  await b.wait('session.ok')
  const second = b.auth()
  b.send('party.close')
  await b.wait('error')
  foreign.send('party.create', { nickname: 'Три', name: 'Другая' })
  await foreign.wait('session.ok')
  foreign.send('party.rename', { nickname: 'Посторонний' }, first)
  await foreign.wait('error')
  a.send('party.ready', { enabled: true })
  b.send('party.ready', { enabled: true })
  await a.state((r) => r.members.every((p) => p.ready) && r.members.length === 2)
  a.send('random.start', { kind: 'all', scope: 'party' })
  const result = await b.state((r) => r.round?.kind === 'all')
  assert.notEqual(result.members[0].hero, result.members[1].hero)
  assert.notEqual(result.members[0].role, result.members[1].role)
  for (const p of result.members)
    assert.ok(validateBuild(p.build.map((id) => items.find((i) => i.id === id)!)))
  b.send('client.code')
  const pairing = (await b.wait('client.code')).data
  desk.send('client.claim', { code: pairing.code })
  await desk.wait('client.pending')
  const confirmation = await b.wait('client.confirmation')
  const rogue = await connect(url)
  rogue.send('client.claim', { code: pairing.code })
  await rogue.wait('error')
  a.send('client.confirm', { request: confirmation.data.request })
  await a.wait('error')
  b.send('client.confirm', { request: confirmation.data.request })
  await desk.wait('session.ok')
  await a.state((r) => r.members[1].client)
  desk.send('party.close')
  await desk.wait('error')
  a.send('challenge.consent', { enabled: true })
  await a.state((r) => r.members[0].consent)
  const payload = { target: second.member, effect: 'charge' }
  a.send('debuff.send', payload)
  await a.wait('error')
  b.send('challenge.consent', { enabled: true })
  await desk.state((r) => r.members[1].consent)
  desk.send('client.arm', { enabled: true, minInterval: 10 })
  await a.state((r) => r.members[1].armed)
  const sent = a.send('debuff.send', payload),
    event = (await desk.wait('debuff.received')).data
  a.ws.send(JSON.stringify(sent))
  await a.wait('error', (m) => /уже обработано/.test(m.data.message))
  a.send('debuff.send', payload)
  await a.wait('error', (m) => /перезарядке/.test(m.data.message))
  desk.send('debuff.status', { event: event.event, status: 'received' })
  await a.state((r) => r.history[0]?.status === 'received')
  desk.send('debuff.status', { event: event.event, status: 'completed' })
  const done = await a.state((r) => r.history[0]?.status === 'completed')
  assert.ok(done.members[0].nextSend > Date.now() + 80000)
  assert.equal(done.history.length, 1)
  const restored = new Store(path).entries.get(first.room)!
  assert.equal(restored.state.members[0].nextSend, done.members[0].nextSend)
  assert.equal(restored.state.members[1].armed, false)
  const webClosed = once(b.ws, 'close')
  b.ws.close()
  await webClosed
  const alive = await a.state((r) => !r.members[1].web && r.members[1].client)
  assert.equal(alive.members[1].armed, true)
  const resumed = await connect(url)
  resumed.send('session.resume', { token: second.token }, second)
  await resumed.wait('session.ok')
  const snapshot = await resumed.state()
  assert.equal(snapshot.history[0].id, event.event)
  resumed.send('client.unpair')
  await desk.wait('session.ended')
  await a.state((r) => !r.members[1].client)
  a.send('party.reset')
  await resumed.state((r) => !!r.reset && !!r.members[0].hero)
  resumed.send('party.confirm')
  await a.state((r) => !r.reset && !r.members[0].hero)
  a.send('party.transfer', { target: second.member })
  await resumed.state((r) => r.host === second.member)
  a.send('party.leave')
  await resumed.state((r) => r.members.length === 1)
  resumed.send('party.close')
  await resumed.wait('session.ended')
  assert.ok(!s.store.entries.has(first.room))
})

test('room rejects unknown and full codes, removes kicked member and transfers ownership on exit',async t=>{
  const server=serve({host:'127.0.0.1',port:0,origins:[]})
  await once(server.server,'listening')
  t.after(()=>server.close())
  const address=server.server.address()
  assert.ok(address && typeof address!=='string')
  const url='ws://127.0.0.1:'+address.port+'/party'
  const [a,b,c]=await Promise.all([connect(url),connect(url),connect(url)])
  c.send('party.join',{nickname:'Три',code:'AAAAAA'})
  await c.wait('error')
  a.send('party.create',{nickname:'Один',name:'Друзья'})
  await a.wait('session.ok')
  const code=a.auth().room
  b.send('party.join',{nickname:'Два',code})
  await b.wait('session.ok')
  c.send('party.join',{nickname:'Три',code})
  await c.wait('error')
  a.send('party.kick',{target:b.auth().member})
  await b.wait('session.ended')
  c.send('party.join',{nickname:'Три',code})
  await c.wait('session.ok')
  a.send('party.leave')
  await c.state(r=>r.host===c.auth().member && r.members.length===1)
  c.send('party.close')
  await c.wait('session.ended')
})
