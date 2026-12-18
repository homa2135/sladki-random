import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { serve } from '../apps/server/index.ts'
import { HttpClient } from './http-client.mjs'

const server = serve({ host: '127.0.0.1', port: 0, origins: [], pollMs: 250 })
await once(server.server, 'listening')
const url = 'http://127.0.0.1:' + server.server.address().port + '/api/party'
const clients = []
const client = () => {
  const value = new HttpClient(url)
  clients.push(value)
  return value
}
let exe
try {
  const owner = client(), guest = client(), testReceiver = client()
  await owner.command('party.create', { nickname: 'Desktop', name: 'Windows smoke' })
  await owner.wait('session.ok')
  await guest.command('party.join', { nickname: 'Protocol fixture', code: owner.auth.room })
  await guest.wait('session.ok')
  await guest.command('client.code', {})
  const pairing = (await guest.wait('client.code')).data
  await testReceiver.command('client.claim', { code: pairing.code })
  await testReceiver.wait('client.pending')
  const confirmation = await guest.wait('client.confirmation')
  await guest.command('client.confirm', { request: confirmation.data.request })
  await testReceiver.wait('session.ok')
  await guest.command('challenge.consent', { enabled: true })
  await testReceiver.state((room) => room.members.find((p) => p.id === guest.auth.member)?.consent)
  await testReceiver.command('client.arm', { enabled: true, minInterval: 5 })
  await owner.command('client.code', {})
  const ownerPairing = (await owner.wait('client.code')).data.code
  exe = spawn('./portable/SweetClient.exe', ['--network-smoke', url, ownerPairing])
  const finished = once(exe, 'exit')
  const ownerConfirmation = await owner.wait('client.confirmation')
  await owner.command('client.confirm', { request: ownerConfirmation.data.request })
  const outbound = await testReceiver.wait('debuff.received')
  await testReceiver.command('debuff.status', { event: outbound.data.event, status: 'received' })
  await testReceiver.command('debuff.status', { event: outbound.data.event, status: 'completed' })
  await guest.command('debuff.send', { target: owner.auth.member, effect: 'charge' })
  await guest.state((room) => room.history.some((h) => h.to === owner.auth.member && h.status === 'completed'))
  assert.equal((await finished)[0], 0)
  console.log('Windows app paired over HTTP, armed locally, sent and acknowledged a remote charge, then unpaired.')
} catch (error) {
  console.error(await readFile('network-smoke-error.txt', 'utf8').catch(() => ''))
  throw error
} finally {
  exe?.kill()
  await Promise.all(clients.map((value) => value.close()))
  server.close()
  server.server.closeAllConnections()
}
