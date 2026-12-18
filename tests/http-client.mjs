import { commandPacket, packet, version } from '../shared/party.ts'

/** At-least-once HTTP test client with the same cursor and dedupe rules as production clients. */
export class HttpClient {
  id = crypto.randomUUID()
  queue = []
  handled = new Set()
  auth = null
  cursor = 0
  revision = 0
  stopped = false
  polling = false
  controller = undefined

  constructor(url) { this.url = url }

  make(type, data, scope) {
    const room = scope?.room ?? this.auth?.room ?? ''
    const member = scope?.member ?? this.auth?.member ?? ''
    return commandPacket(type, room, member, data, this.id, this.cursor, this.revision, this.auth?.token)
  }

  process(reply) {
    this.cursor = Math.max(this.cursor, reply.cursor)
    for (const message of reply.messages) {
      if (this.handled.has(message.id)) continue
      this.handled.add(message.id)
      this.queue.push(message)
      if (message.type === 'session.ok') {
        const token = typeof message.data.token === 'string' ? message.data.token : this.auth?.token
        if (token) this.auth = { room: message.room, member: message.member, token }
      } else if (message.type === 'party.state') {
        this.revision = message.data.revision
      } else if (message.type === 'session.ended') {
        this.auth = null
        this.stopped = true
        this.controller?.abort()
      }
    }
  }

  async send(request) {
    const response = await fetch(this.url + '/command', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
    })
    const body = await response.json()
    if (!response.ok) {
      this.queue.push(packet('error', request.command.room, request.command.member,
        { message: body.error?.message || 'HTTP ' + response.status }))
      return response.status
    }
    this.process(body)
    if (this.auth || request.command.type === 'client.claim') this.ensurePoll()
    return response.status
  }

  command(type, data, scope) { return this.send(this.make(type, data, scope)) }

  ensurePoll() {
    if (this.polling || this.stopped) return
    this.polling = true
    void (async () => {
      while (!this.stopped) {
        this.controller = new AbortController()
        const auth = this.auth
        try {
          const response = await fetch(this.url + '/poll', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              v: version, client: this.id, cursor: this.cursor, revision: this.revision,
              room: auth?.room || '', member: auth?.member || '', token: auth?.token, at: Date.now(),
            }),
            signal: this.controller.signal,
          })
          const body = await response.json()
          if (!response.ok) {
            this.queue.push(packet('error', auth?.room || '', auth?.member || '',
              { message: body.error?.message || 'HTTP ' + response.status }))
            if (response.status === 401 || response.status === 403) break
            await new Promise((resolve) => setTimeout(resolve, 50))
          } else this.process(body)
        } catch {
          if (this.stopped) break
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
      }
      this.polling = false
    })()
  }

  async wait(type, accept = () => true) {
    for (let index = 0; index < 400; index++) {
      const found = this.queue.findIndex((message) => message.type === type && accept(message))
      if (found >= 0) return this.queue.splice(found, 1)[0]
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw Error('Timeout waiting for ' + type + '; queue: ' +
      this.queue.map((message) => message.type + ':' + String(message.data.message || '')).join(','))
  }

  async state(accept = () => true) {
    const message = await this.wait('party.state', (candidate) => accept(candidate.data))
    return message.data
  }

  async close() {
    this.stopped = true
    this.controller?.abort()
    for (let index = 0; this.polling && index < 100; index++)
      await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
