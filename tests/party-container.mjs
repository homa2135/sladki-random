import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { HttpClient } from './http-client.mjs'

const [phase = 'exercise', url = 'http://127.0.0.1:8787/api/party', statePath = '/tmp/party-container.json'] = process.argv.slice(2)
const allowedOrigin = process.env.PARTY_TEST_ORIGIN || 'http://localhost:3000'
const clients = []
const client = () => {
  const value = new HttpClient(url)
  clients.push(value)
  return value
}

try {
  if (phase === 'exercise') {
    const owner = client(), guest = client()
    assert.equal(await owner.command('party.create', { nickname: 'Container A', name: 'Container room' }), 200)
    await owner.wait('session.ok')
    assert.equal(await guest.command('party.join', { nickname: 'Container B', code: owner.auth.room }), 200)
    await guest.wait('session.ok')
    await owner.command('party.ready', { enabled: true })
    await guest.command('party.ready', { enabled: true })
    await owner.state((room) => room.members.length === 2 && room.members.every((member) => member.ready))
    await owner.command('random.start', { kind: 'all', scope: 'party' })
    const state = await guest.state((room) => room.round?.kind === 'all')
    assert.equal(state.members.length, 2)
    await writeFile(statePath, JSON.stringify({ auth: owner.auth, round: state.round.id }))

    for (const origin of [allowedOrigin, 'https://evil.example']) {
      const response = await fetch(url + '/command', {
        method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}',
      })
      const allowed = origin === allowedOrigin
      assert.equal(response.status, allowed ? 400 : 403)
      assert.equal(response.headers.get('access-control-allow-origin'), allowed ? origin : null)
    }
    console.log('Container room, synchronized round and CORS checks passed')
  } else if (phase === 'resume') {
    const saved = JSON.parse(await readFile(statePath, 'utf8'))
    const owner = client()
    owner.auth = saved.auth
    assert.equal(await owner.command('session.resume', { token: saved.auth.token }, saved.auth), 200)
    await owner.wait('session.ok')
    const state = await owner.state()
    assert.equal(state.round.id, saved.round)
    assert.equal(state.members.length, 2)
    assert.equal(await owner.command('party.close'), 200)
    console.log('Container restart preserved the room and resume token')
  } else {
    throw new Error(`Unknown phase: ${phase}`)
  }
} finally {
  await Promise.all(clients.map((value) => value.close()))
}
