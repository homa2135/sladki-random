import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { isIP } from 'node:net'
import {
  commandRequest, pollRequest, packet, parseCommand, version,
  type CommandRequest, type Delivery, type Member, type Packet, type PollRequest,
} from '../../shared/party.ts'
import { Store, digest, member, newRoom, code, startRound, secret, type Entry } from './rooms.ts'

const API_PATH = '/api/party'
const ONLINE_MS = 45_000
const POLL_MS = 20_000
const MAX_BODY = 16_384
const MAX_REPLIES = 2_048
const CRITICAL = new Set([
  'party.create', 'party.join', 'party.leave', 'party.close', 'party.settings',
  'party.transfer', 'party.kick', 'party.reset', 'party.confirm', 'random.start',
  'client.confirm', 'client.unpair', 'challenge.consent', 'client.arm',
  'debuff.send', 'debuff.status',
])

type Queued = { seq: number; message: Packet }
type Peer = {
  id: string
  ip: string
  entry?: Entry
  who?: Member
  kind?: 'web' | 'desk'
  online: boolean
  seen: number
  seq: number
  events: Queued[]
  claim: boolean
  ended: boolean
}
type Pair = {
  entry: Entry
  who: Member
  expires: number
  claimant?: Peer
  request: string
  confirmed: boolean
}
type Waiter = {
  peer: Peer
  res: ServerResponse
  entry?: Entry
  room: string
  member: string
  credential?: string
  revision: number
  cursor: number
  timer?: ReturnType<typeof setTimeout>
  done: boolean
}
type Auth = { entry: Entry; who: Member; kind: 'web' | 'desk' }
type DispatchResult = { dirty?: Entry; durable?: boolean }
type ReplyBody = { v: number; at: number; cursor: number; revision: number; messages: Packet[] }
type CachedReply = { at: number; status: number; body: ReplyBody; fingerprint: string }

class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function serve(opts: {
  port: number
  host: string
  path?: string
  origins: string[]
  apiPath?: string
  pollMs?: number
  onlineMs?: number
  hostMigrationMs?: number
  trustProxy?: boolean
}) {
  const apiPath = opts.apiPath || API_PATH
  const pollMs = opts.pollMs ?? POLL_MS
  const onlineMs = opts.onlineMs ?? ONLINE_MS
  const hostMigrationMs = opts.hostMigrationMs ?? 30_000
  const store = new Store(opts.path)
  const peers = new Map<string, Peer>()
  const pairs = new Map<string, Pair>()
  const waiters = new Set<Waiter>()
  const replies = new Map<string, CachedReply>()
  const limits = new Map<string, { n: number; until: number }>()

  function limit(key: string, max: number) {
    const now = Date.now()
    const hit = limits.get(key)
    if (!hit || hit.until <= now) {
      limits.set(key, { n: 1, until: now + 60_000 })
      return true
    }
    return ++hit.n <= max
  }

  function commonHeaders(req: IncomingMessage) {
    const origin = req.headers.origin
    return {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Origin',
      ...(origin && opts.origins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    }
  }

  function json(req: IncomingMessage, res: ServerResponse, status: number, body: object) {
    if (res.writableEnded) return
    res.writeHead(status, { ...commonHeaders(req), 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(body))
  }

  function allowedOrigin(req: IncomingMessage) {
    const origin = req.headers.origin
    return !origin || opts.origins.includes(origin)
  }

  function clientIp(req: IncomingMessage) {
    const socket = req.socket.remoteAddress || ''
    if (!opts.trustProxy) return socket
    const header = req.headers['x-forwarded-for']
    const value = Array.isArray(header) ? header[0] : header
    // The nearest trusted proxy appends the actual peer last. Do not trust a
    // client-supplied leftmost address or arbitrary strings as rate-limit keys.
    const candidate = value?.split(',').map((part) => part.trim()).filter(Boolean).at(-1)
    if (!candidate) return socket
    if (!isIP(candidate)) throw new HttpError(400, 'Некорректный X-Forwarded-For.')
    return candidate
  }

  async function body(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > MAX_BODY) throw new HttpError(413, 'Слишком большой запрос.')
      chunks.push(buffer)
    }
    return Buffer.concat(chunks).toString('utf8')
  }

  function getPeer(id: string, ip: string): Peer {
    let peer = peers.get(id)
    if (!peer) {
      peer = { id, ip, online: false, seen: Date.now(), seq: 0, events: [], claim: false, ended: false }
      peers.set(id, peer)
    }
    peer.ip = ip
    // Do not refresh the heartbeat before authenticate() checks the previous one.
    // Otherwise a stale desktop could look online and retain its armed state.
    return peer
  }

  function isOnline(peer: Peer, entry: Entry, who: Member, kind: 'web' | 'desk') {
    return peer.entry === entry && peer.who === who && peer.kind === kind && peer.online &&
      Date.now() - peer.seen <= onlineMs
  }

  function wakePeer(peer: Peer) {
    for (const waiter of [...waiters]) if (waiter.peer === peer) finishWaiter(waiter)
  }

  function wakeEntry(entry: Entry) {
    for (const waiter of [...waiters])
      if (waiter.entry === entry || waiter.peer.entry === entry) finishWaiter(waiter)
  }

  function queue(peer: Peer, type: string, data: object = {}, room?: string, memberId?: string) {
    const message = packet(
      type,
      room ?? peer.entry?.state.code ?? '',
      memberId ?? peer.who?.id ?? '',
      data,
    )
    peer.events.push({ seq: ++peer.seq, message })
    // Commands are rate-limited; retain a bounded at-least-once outbox per HTTP client.
    if (peer.events.length > 256) peer.events.splice(0, peer.events.length - 256)
    wakePeer(peer)
  }

  function eventsSince(peer: Peer, cursor: number) {
    return peer.events.filter((event) => event.seq > cursor)
  }

  function interrupt(entry: Entry, who: Member, reason: string) {
    let changed = false
    for (const delivery of entry.state.history)
      if (delivery.to === who.id && (delivery.status === 'accepted' || delivery.status === 'received')) {
        Object.assign(delivery, { status: 'rejected', reason, updated: Date.now() })
        changed = true
      }
    return changed
  }

  function refreshPresence(entry: Entry, who: Member) {
    const before = `${who.web}:${who.client}:${who.armed}`
    who.web = [...peers.values()].some((peer) => isOnline(peer, entry, who, 'web'))
    who.client = [...peers.values()].some((peer) => isOnline(peer, entry, who, 'desk'))
    let deliveriesChanged = false
    if (!who.client && who.armed) {
      who.armed = false
      deliveriesChanged = interrupt(entry, who, 'Клиент отключился')
    }
    return before !== `${who.web}:${who.client}:${who.armed}` || deliveriesChanged
  }

  function changed(entry: Entry, immediate = false) {
    entry.state.revision++
    entry.touched = Date.now()
    store.save(immediate)
    wakeEntry(entry)
  }

  function authenticate(room: string, memberId: string, credential: string, peer: Peer): Auth {
    const entry = store.entries.get(room)
    const who = entry?.state.members.find((person) => person.id === memberId)
    const credentials = entry?.credentials[memberId]
    const hash = digest(credential)
    const kind = credentials?.web === hash ? 'web' : credentials?.desk && credentials.desk === hash ? 'desk' : null
    if (!entry || !who || !credentials || !kind)
      throw new HttpError(401, 'Сессия истекла. Войдите в комнату снова.')
    if (peer.ended) {
      peer.events = []
      peer.ended = false
    }
    const wasOnline = isOnline(peer, entry, who, kind)
    const previousEntry = peer.entry
    const previousWho = peer.who
    Object.assign(peer, { entry, who, kind, online: true, seen: Date.now() })
    if (previousEntry && previousWho && (previousEntry !== entry || previousWho !== who) && refreshPresence(previousEntry, previousWho))
      changed(previousEntry)
    if (kind === 'desk' && !wasOnline) who.armed = false
    if (refreshPresence(entry, who)) changed(entry)
    return { entry, who, kind }
  }

  function endPeer(peer: Peer, reason: string) {
    const room = peer.entry?.state.code
    const memberId = peer.who?.id
    queue(peer, 'session.ended', { reason }, room, memberId)
    peer.online = false
    peer.entry = undefined
    peer.who = undefined
    peer.kind = undefined
    peer.claim = false
    peer.ended = true
  }

  function cancelPairs(who: Member) {
    for (const [key, pair] of pairs)
      if (pair.who === who) {
        if (pair.claimant) queue(pair.claimant, 'error', { message: 'Привязка отменена.' })
        pairs.delete(key)
      }
  }

  function remove(entry: Entry, who: Member) {
    cancelPairs(who)
    interrupt(entry, who, 'Участник вышел')
    for (const peer of [...peers.values()])
      if (peer.entry === entry && peer.who === who) endPeer(peer, 'Участие в комнате завершено.')
    const room = entry.state
    room.members = room.members.filter((person) => person !== who)
    delete entry.credentials[who.id]
    room.reset = null
    room.round = null
    if (!room.members.length) store.entries.delete(room.code)
    else if (room.host === who.id) room.host = room.members[0].id
  }

  function dispatch(peer: Peer, cmd: ReturnType<typeof parseCommand>, credential?: string): DispatchResult {
    const now = Date.now()
    if (!peer.entry && cmd.type === 'client.claim') {
      if (!limit('claim:' + peer.ip, 30)) throw new HttpError(429, 'Слишком много попыток привязки.')
      const pair = pairs.get(cmd.data.code)
      if (!pair || pair.expires < now || pair.confirmed || (pair.claimant && pair.claimant !== peer) || !pair.who.web)
        throw new HttpError(400, 'Код недействителен. Запросите новый на сайте.')
      pair.claimant = peer
      peer.claim = true
      peer.online = true
      peer.seen = now
      queue(peer, 'client.pending', { request: pair.request }, pair.entry.state.code, pair.who.id)
      for (const other of peers.values())
        if (other.entry === pair.entry && other.who === pair.who && other.kind === 'web' && other.online)
          queue(other, 'client.confirmation', { request: pair.request })
      return {}
    }

    if (cmd.type === 'session.resume') {
      if (!credential) throw new HttpError(401, 'Нужен токен сессии.')
      const auth = authenticate(cmd.room, cmd.member, credential, peer)
      peer.claim = false
      queue(peer, 'session.ok', { token: credential })
      wakeEntry(auth.entry)
      return {}
    }

    if (cmd.type === 'party.create' || cmd.type === 'party.join') {
      if (peer.entry) throw new HttpError(400, 'Сначала выйдите из текущей комнаты.')
      if (!limit('auth:' + peer.ip, 100)) throw new HttpError(429, 'Слишком много запросов.')
      const person = member(cmd.data.nickname)
      const credentialValue = secret()
      let entry: Entry
      if (cmd.type === 'party.create') {
        if (store.entries.size >= 1000 || !limit('create:' + peer.ip, 12))
          throw new HttpError(429, 'Достигнут лимит новых комнат.')
        let key = code(6)
        while (store.entries.has(key)) key = code(6)
        entry = { state: newRoom(key, cmd.data.name, person), credentials: {}, touched: now }
        store.entries.set(key, entry)
      } else {
        const found = store.entries.get(cmd.data.code)
        if (!found || found.state.members.length >= 2) throw new HttpError(404, 'Комната закрыта или все места заняты.')
        entry = found
        entry.state.members.push(person)
        entry.state.reset = null
      }
      entry.credentials[person.id] = { web: digest(credentialValue), desk: '' }
      authenticate(entry.state.code, person.id, credentialValue, peer)
      queue(peer, 'session.ok', { token: credentialValue })
      // Until the credential is used, the same private client ID may recover a
      // lost create/join response. Authenticated replays require the token below.
      peer.claim = true
      return { dirty: entry, durable: true }
    }

    if (!peer.entry || !peer.who || !credential) throw new HttpError(401, 'Сначала войдите в комнату.')
    const entry = peer.entry
    const room = entry.state
    const who = peer.who
    if (cmd.room !== room.code || cmd.member !== who.id || !entry.credentials[who.id])
      throw new HttpError(403, 'Действие вне своей комнаты.')
    const desktop = peer.kind === 'desk'
    if (desktop && !['debuff.send', 'debuff.status', 'client.arm', 'client.unpair', 'challenge.consent'].includes(cmd.type))
      throw new HttpError(403, 'Недоступно клиенту.')
    if (['party.close', 'party.settings', 'party.kick', 'party.transfer', 'party.reset'].includes(cmd.type) && who.id !== room.host)
      throw new HttpError(403, 'Требуются права создателя.')

    switch (cmd.type) {
      case 'party.leave': remove(entry, who); break
      case 'party.close': for (const person of [...room.members]) remove(entry, person); break
      case 'party.rename': who.nickname = cmd.data.nickname; break
      case 'party.ready': who.ready = cmd.data.enabled; break
      case 'party.settings':
        if (room.round && now < room.round.start + room.round.duration)
          throw new HttpError(409, 'Настройки можно изменить после остановки рулеток.')
        Object.assign(room, cmd.data)
        break
      case 'party.kick':
      case 'party.transfer': {
        const target = room.members.find((person) => person.id === cmd.data.target && person !== who)
        if (!target) throw new HttpError(404, 'Участник недоступен.')
        if (cmd.type === 'party.kick') remove(entry, target)
        else room.host = target.id
        break
      }
      case 'party.reset': room.reset = [who.id]; break
      case 'party.confirm':
        if (!room.reset) throw new HttpError(409, 'Нет запроса на сброс.')
        if (!room.reset.includes(who.id)) room.reset.push(who.id)
        break
      case 'random.start': startRound(room, who, cmd.data.kind, cmd.data.scope); break
      case 'client.code': {
        cancelPairs(who)
        let key = code(10)
        while (pairs.has(key)) key = code(10)
        pairs.set(key, { entry, who, expires: now + 120_000, request: randomUUID(), confirmed: false })
        queue(peer, 'client.code', { code: key, expires: now + 120_000 })
        return {}
      }
      case 'client.confirm': {
        const match = [...pairs].find(([, pair]) => pair.entry === entry && pair.who === who && pair.request === cmd.data.request)
        const pair = match?.[1]
        if (!match || !pair || pair.expires < now || !pair.claimant || pair.confirmed || !pair.claimant.online)
          throw new HttpError(409, 'Запрос привязки истёк.')
        pairs.delete(match[0])
        const deskToken = secret()
        entry.credentials[who.id].desk = digest(deskToken)
        pair.confirmed = true
        pair.claimant.claim = true // Until the token is used, only pairing messages are visible.
        authenticate(entry.state.code, who.id, deskToken, pair.claimant)
        queue(pair.claimant, 'session.ok', { token: deskToken })
        break
      }
      case 'client.unpair':
        cancelPairs(who)
        entry.credentials[who.id].desk = ''
        who.client = false
        who.armed = false
        who.consent = false
        interrupt(entry, who, 'Клиент отвязан')
        for (const other of peers.values())
          if (other.entry === entry && other.who === who && other.kind === 'desk') endPeer(other, 'Клиент отвязан.')
        break
      case 'challenge.consent':
        who.consent = cmd.data.enabled
        if (!who.consent) {
          who.armed = false
          interrupt(entry, who, 'Согласие отозвано')
        }
        break
      case 'client.arm':
        if (!desktop || (cmd.data.enabled && !who.consent)) throw new HttpError(403, 'Для включения подтвердите участие.')
        who.armed = cmd.data.enabled
        who.minInterval = cmd.data.minInterval
        if (!who.armed) interrupt(entry, who, 'Получение приостановлено')
        break
      case 'debuff.send': {
        const other = room.members.find((person) => person.id === cmd.data.target && person !== who)
        const targets = [...peers.values()].filter((candidate) =>
          other && isOnline(candidate, entry, other, 'desk'))
        if (!who.consent || !other?.consent || !other.armed || !other.client || !targets.length)
          throw new HttpError(409, 'Получатель должен подключить клиент и разрешить эффект. Оба участника должны дать согласие.')
        if (now < who.nextSend || now < other.nextReceive) throw new HttpError(429, 'Испытание на перезарядке.')
        const delivery: Delivery = {
          id: randomUUID(), from: who.id, to: other.id, sender: who.nickname,
          recipient: other.nickname, effect: cmd.data.effect, at: now, updated: now,
          status: 'accepted', reason: '',
        }
        who.nextSend = now + room.cooldown * 1000
        other.nextReceive = now + other.minInterval * 1000
        room.history.push(delivery)
        if (room.history.length > 100) room.history.shift()
        for (const target of targets)
          queue(target, 'debuff.received', {
            event: delivery.id, effect: delivery.effect, from: who.id,
            to: other.id, expires: now + 5000,
          })
        break
      }
      case 'debuff.status': {
        const delivery = room.history.find((item) => item.id === cmd.data.event && item.to === who.id)
        if (!desktop || !delivery || now - delivery.at > 12_000 ||
          (delivery.status !== 'accepted' && delivery.status !== 'received') ||
          (cmd.data.status === 'completed' && delivery.status !== 'received'))
          throw new HttpError(409, 'Недействительная квитанция.')
        delivery.status = cmd.data.status
        delivery.updated = now
        if (delivery.status === 'received') delivery.receivedAt = now
        if (delivery.status === 'rejected') delivery.reason = 'Клиент отклонил эффект'
        break
      }
      default: throw new HttpError(400, 'Недопустимое действие.')
    }

    if (room.reset && room.members.every((person) => room.reset!.includes(person.id))) {
      room.members.forEach((person) => Object.assign(person, { hero: 0, role: 0, build: [] }))
      room.round = null
      room.reset = null
    }
    return { dirty: entry, durable: CRITICAL.has(cmd.type) }
  }

  function publicEvents(peer: Peer, cursor: number, authenticated: boolean) {
    const events = eventsSince(peer, cursor)
    if (authenticated) return events
    const allowed = new Set(['client.pending', 'session.ok', 'session.ended', 'error'])
    return events.filter((event) => allowed.has(event.message.type))
  }

  function finishWaiter(waiter: Waiter) {
    if (waiter.done) return
    waiter.done = true
    if (waiter.timer) clearTimeout(waiter.timer)
    waiters.delete(waiter)
    const { peer, res } = waiter
    const req = res.req
    try {
      let auth: Auth | undefined
      if (waiter.credential) {
        auth = authenticate(waiter.room, waiter.member, waiter.credential, peer)
        peer.claim = false
      } else if (peer.entry && !peer.claim) throw new HttpError(401, 'Нужен токен сессии.')
      const events = publicEvents(peer, waiter.cursor, !!auth)
      const messages = events.map((event) => event.message)
      if (auth && auth.entry.state.revision !== waiter.revision)
        messages.push(packet('party.state', auth.entry.state.code, auth.who.id, auth.entry.state))
      const cursor = events.reduce((value, event) => Math.max(value, event.seq), waiter.cursor)
      json(req, res, 200, {
        v: version, at: Date.now(), cursor,
        revision: auth?.entry.state.revision ?? waiter.revision,
        messages,
      })
    } catch (error) {
      const ended = publicEvents(peer, waiter.cursor, false).filter((event) => event.message.type === 'session.ended')
      if (ended.length) {
        json(req, res, 200, {
          v: version, at: Date.now(), cursor: ended.at(-1)!.seq,
          revision: waiter.revision, messages: ended.map((event) => event.message),
        })
      } else {
        const status = error instanceof HttpError ? error.status : 401
        json(req, res, status, { v: version, at: Date.now(), error: { message: error instanceof Error ? error.message : 'Сессия истекла.' } })
      }
    }
  }

  async function handleCommand(req: IncomingMessage, res: ServerResponse, ip: string) {
    if (!limit('command:' + ip, 180)) throw new HttpError(429, 'Слишком много команд. Повторите позже.')
    const input: CommandRequest = commandRequest.parse(JSON.parse(await body(req)))
    const peer = getPeer(input.client, ip)
    if (input.command.type === 'session.resume' && typeof input.command.data.token === 'string')
      input.token = input.command.data.token
    const replayKey = `${peer.id}:${input.command.id}`
    const fingerprint = JSON.stringify(input.command)
    const cached = replies.get(replayKey)
    if (cached) {
      if (cached.fingerprint !== fingerprint)
        throw new HttpError(409, 'Повтор команды с другими данными.')
      const type = input.command.type
      if (type === 'client.claim') {
        if (!peer.claim) throw new HttpError(401, 'Нужен токен сессии.')
      } else if (type === 'party.create' || type === 'party.join') {
        const session = cached.body.messages.find((message) => message.type === 'session.ok')
        if (!session) throw new HttpError(401, 'Нужен токен сессии.')
        if (input.token) {
          authenticate(session.room, session.member, input.token, peer)
          peer.claim = false
        } else if (!peer.claim || peer.entry?.state.code !== session.room || peer.who?.id !== session.member) {
          // A client ID alone must not reopen a credential after it was used.
          throw new HttpError(401, 'Нужен токен сессии.')
        }
      } else {
        // Cached room snapshots and events are just as sensitive as a live poll.
        if (!input.token) throw new HttpError(401, 'Нужен токен сессии.')
        authenticate(input.command.room, input.command.member, input.token, peer)
        peer.claim = false
      }
      // A retry may be the first request after a network interruption. Restore
      // presence without executing the command a second time.
      peer.seen = Date.now()
      json(req, res, cached.status, cached.body)
      return
    }
    const cmd = parseCommand(input.command)
    const publicCommand = ['party.create', 'party.join', 'client.claim', 'session.resume'].includes(cmd.type)
    if (cmd.type === 'session.resume') input.token = cmd.data.token
    if (!publicCommand && !input.token) throw new HttpError(401, 'Нужен токен сессии.')
    if (!publicCommand && cmd.type !== 'session.resume') {
      authenticate(cmd.room, cmd.member, input.token!, peer)
      peer.claim = false
    }
    const result = dispatch(peer, cmd, input.token)
    if (result.dirty) changed(result.dirty, result.durable)
    const events = publicEvents(peer, input.cursor, !!peer.entry)
    const messages = events.map((event) => event.message)
    if (peer.entry && peer.who && peer.entry.state.revision !== input.revision &&
      !messages.some((message) => message.type === 'party.state'))
      messages.push(packet('party.state', peer.entry.state.code, peer.who.id, peer.entry.state))
    const response = {
      v: version,
      at: Date.now(),
      cursor: events.reduce((value, event) => Math.max(value, event.seq), input.cursor),
      revision: peer.entry?.state.revision ?? input.revision,
      messages,
    }
    replies.set(replayKey, { at: Date.now(), status: 200, body: response, fingerprint })
    // Map preserves insertion order; bound replay memory independently of the time cleanup.
    if (replies.size > MAX_REPLIES) replies.delete(replies.keys().next().value!)
    json(req, res, 200, response)
  }

  async function handlePoll(req: IncomingMessage, res: ServerResponse, ip: string) {
    if (!limit('poll:' + ip, 240)) throw new HttpError(429, 'Слишком много подключений.')
    const input: PollRequest = pollRequest.parse(JSON.parse(await body(req)))
    if (Math.abs(Date.now() - input.at) > 60_000) throw new HttpError(400, 'Запрос устарел.')
    const peer = getPeer(input.client, ip)
    let auth: Auth | undefined
    if (input.token) {
      auth = authenticate(input.room, input.member, input.token, peer)
      peer.claim = false
    } else {
      if (!peer.claim) throw new HttpError(401, 'Нужен токен сессии.')
      peer.online = true
      peer.seen = Date.now()
    }
    const perIp = [...waiters].filter((waiter) => waiter.peer.ip === ip).length
    if (waiters.size >= 512 || perIp >= 12) throw new HttpError(429, 'Превышен лимит ожидающих подключений.')
    const waiter: Waiter = {
      peer, res, entry: auth?.entry, room: input.room, member: input.member,
      credential: input.token, revision: input.revision, cursor: input.cursor, done: false,
    }
    waiters.add(waiter)
    res.on('close', () => {
      if (!waiter.done) {
        waiter.done = true
        if (waiter.timer) clearTimeout(waiter.timer)
        waiters.delete(waiter)
      }
    })
    const immediate = publicEvents(peer, input.cursor, !!auth).length > 0 ||
      !!auth && auth.entry.state.revision !== input.revision
    if (immediate) finishWaiter(waiter)
    else waiter.timer = setTimeout(() => finishWaiter(waiter), pollMs)
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      const pathname = new URL(req.url || '/', 'http://party.local').pathname
      if (req.method === 'GET' && (pathname === '/health' || pathname === `${apiPath}/health`)) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(`Sweet Party 2.1 · HTTP ${version}\n`)
        return
      }
      if (pathname !== `${apiPath}/command` && pathname !== `${apiPath}/poll`) {
        json(req, res, 404, { error: { message: 'Not found' } })
        return
      }
      if (!allowedOrigin(req)) throw new HttpError(403, 'Origin не разрешён.')
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          ...commonHeaders(req), 'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600',
        })
        res.end()
        return
      }
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed')
      if (!req.headers['content-type']?.toLowerCase().startsWith('application/json'))
        throw new HttpError(415, 'Ожидается application/json.')
      const ip = clientIp(req)
      if (pathname === `${apiPath}/command`) await handleCommand(req, res, ip)
      else await handlePoll(req, res, ip)
    })().catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 400
      const message = error instanceof HttpError ? error.message
        : error instanceof SyntaxError ? 'Некорректный JSON.'
          : error instanceof Error && error.name === 'ZodError' ? 'Некорректный формат запроса.'
            : 'Проверьте формат запроса.'
      json(req, res, status, { v: version, at: Date.now(), error: { message } })
    })
  })

  const timer = setInterval(() => {
    const now = Date.now()
    for (const peer of [...peers.values()]) {
      if (peer.entry && peer.who && peer.online && now - peer.seen > onlineMs) {
        peer.online = false
        if (refreshPresence(peer.entry, peer.who)) changed(peer.entry)
      }
      if (!peer.online && now - peer.seen > 600_000 && ![...waiters].some((waiter) => waiter.peer === peer))
        peers.delete(peer.id)
    }
    for (const [key, pair] of pairs)
      if (pair.expires < now) {
        if (pair.claimant) queue(pair.claimant, 'error', { message: 'Время привязки истекло. Запросите новый код.' })
        pairs.delete(key)
      }
    for (const [key, reply] of replies) if (now - reply.at > 600_000) replies.delete(key)
    for (const [key, hit] of limits) if (hit.until < now) limits.delete(key)
    for (const [key, entry] of store.entries) {
      const room = entry.state
      const next = room.members.find((person) => person.web)
      let dirty = false
      // Administrative commands are web-only. A remaining desktop peer must not
      // prevent another online browser from inheriting an absent host's controls.
      if (next && next.id !== room.host && !room.members.some((person) => person.id === room.host && person.web) &&
        now - entry.touched > hostMigrationMs) {
        room.host = next.id
        dirty = true
      }
      for (const delivery of room.history)
        if ((delivery.status === 'accepted' || delivery.status === 'received') && now - delivery.at > 12_000) {
          delivery.status = 'rejected'
          delivery.reason = 'Истёк срок подтверждения'
          delivery.updated = now
          dirty = true
        }
      if (!room.members.some((person) => person.web || person.client) && now - entry.touched > 86_400_000) {
        store.entries.delete(key)
        store.save(true)
      } else if (dirty) changed(entry)
    }
  }, Math.min(10_000, Math.max(250, Math.floor(onlineMs / 2))))

  server.on('close', () => {
    clearInterval(timer)
    store.close()
  })
  server.listen(opts.port, opts.host)
  let closed = false
  return {
    server,
    peers,
    store,
    close() {
      if (closed) return
      closed = true
      clearInterval(timer)
      for (const waiter of [...waiters]) {
        waiter.done = true
        if (waiter.timer) clearTimeout(waiter.timer)
        json(waiter.res.req, waiter.res, 503, { error: { message: 'Сервер останавливается.' } })
      }
      waiters.clear()
      store.close()
      server.close()
    },
  }
}

const invokedDirectly = import.meta.main || !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  const origins = (process.env.PARTY_ORIGINS ||
    'https://homa2135.github.io,http://localhost:3000,http://127.0.0.1:3000')
    .split(',').map((value) => value.trim()).filter(Boolean)
  serve({
    port: Number(process.env.PORT || 8787),
    host: process.env.HOST || '127.0.0.1',
    path: process.env.PARTY_STORE || 'var/party.json',
    origins,
    trustProxy: /^(1|true)$/i.test(process.env.PARTY_TRUST_PROXY || ''),
  })
}
