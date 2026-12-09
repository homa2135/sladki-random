import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'
import { packet, parseCommand, type Delivery, type Member } from '../../shared/party.ts'
import { Store, type Entry, secret, digest, member, newRoom, code, startRound } from './rooms.ts'

type Peer = {
  ws: WebSocket
  ip: string
  entry?: Entry
  who?: Member
  kind?: 'web' | 'desk'
  alive: boolean
  since: number
  count: number
}
type Pair = { entry: Entry; who: Member; expires: number; claimant?: Peer; request: string }
export function serve(opts: { port: number; host: string; path?: string; origins: string[] }) {
  const store = new Store(opts.path)
  const peers = new Set<Peer>(),
    pairs = new Map<string, Pair>()
  const seen = new Map<string, number>(),
    limits = new Map<string, { n: number; until: number }>()
  const offline = new Map<string, number>()
  for (const entry of store.entries.values())
    for (const m of entry.state.members) offline.set(m.id, Date.now())
  const wsServer = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false })
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404, {
      'Content-Type': 'text/plain',
      'Cache-Control': 'no-store',
    })
    res.end(req.url === '/health' ? 'Sweet Party 2.0\n' : 'Not found')
  })
  function limit(key: string, max: number) {
    const now = Date.now(),
      hit = limits.get(key)
    if (!hit || hit.until <= now) {
      limits.set(key, { n: 1, until: now + 60_000 })
      return true
    }
    return ++hit.n <= max
  }
  server.on('upgrade', (req, socket, head) => {
    const ip = req.socket.remoteAddress || ''
    if (
      req.url != '/party' ||
      peers.size >= 512 ||
      !limit('open:' + ip, 120) ||
      (req.headers.origin && !opts.origins.includes(req.headers.origin))
    ) {
      socket.destroy()
      return
    }
    wsServer.handleUpgrade(req, socket, head, (ws) => wsServer.emit('connection', ws, req))
  })
  function send(p: Peer, type: string, data: object = {}) {
    if (p.ws.readyState === WebSocket.OPEN)
      p.ws.send(JSON.stringify(packet(type, p.entry?.state.code || '', p.who?.id || '', data)))
  }
  function broadcast(e: Entry) {
    for (const p of peers) if (p.entry === e) send(p, 'party.state', e.state)
  }
  function bind(p: Peer, e: Entry, m: Member, kind: 'web' | 'desk', credential?: string) {
    for (const old of peers)
      if (old !== p && old.entry === e && old.who === m && old.kind === kind) {
        old.entry = undefined
        old.ws.close(4003, 'replaced')
      }
    Object.assign(p, { entry: e, who: m, kind })
    if (kind === 'web') m.web = true
    else {
      m.client = true
      m.armed = false
    }
    offline.delete(m.id)
    send(p, 'session.ok', { ...(credential ? { token: credential } : {}) })
  }
  function cancelPairs(m: Member) {
    for (const [key, pair] of pairs)
      if (pair.who === m) {
        if (pair.claimant) send(pair.claimant, 'error', { message: 'Привязка отменена.' })
        pairs.delete(key)
      }
  }
  function endPeer(p: Peer, reason: string) {
    send(p, 'session.ended', { reason })
    p.entry = undefined
    p.ws.close(4001, 'ended')
  }
  function interrupt(e: Entry, m: Member, reason: string) {
    for (const h of e.state.history)
      if (h.to === m.id && (h.status === 'accepted' || h.status === 'received')) {
        Object.assign(h, { status: 'rejected', reason, updated: Date.now() })
      }
  }
  function remove(e: Entry, m: Member) {
    cancelPairs(m)
    interrupt(e, m, 'Участник вышел')
    for (const peer of peers)
      if (peer.entry === e && peer.who === m) endPeer(peer, 'Участие в комнате завершено.')
    const r = e.state
    r.members = r.members.filter((p) => p !== m)
    delete e.credentials[m.id]
    offline.delete(m.id)
    r.reset = null
    r.round = null
    if (!r.members.length) store.entries.delete(r.code)
    else if (r.host === m.id) r.host = r.members[0].id
  }
  function changed(e: Entry) {
    e.touched = Date.now()
    store.save()
    broadcast(e)
  }
  function dispatch(p: Peer, cmd: ReturnType<typeof parseCommand>) {
    const now = Date.now()
    const replayKey = (p.who?.id || p.ip) + ':' + cmd.id
    if (seen.has(replayKey)) throw Error('Событие уже обработано.')
    seen.set(replayKey, now)
    if (!p.entry) {
      if (!limit('auth:' + p.ip, 100) || (cmd.room && cmd.type !== 'session.resume'))
        throw Error('Проверьте параметры подключения.')
      if (cmd.type === 'client.claim') {
        const pair = pairs.get(cmd.data.code)
        if (!pair || pair.expires < now || pair.claimant || !pair.who.web)
          throw Error('Код недействителен. Запросите новый на сайте.')
        pair.claimant = p
        send(p, 'client.pending', { request: pair.request })
        for (const a of peers)
          if (a.entry === pair.entry && a.who === pair.who && a.kind === 'web')
            send(a, 'client.confirmation', { request: pair.request })
        return
      }
      if (cmd.type === 'session.resume') {
        const e = store.entries.get(cmd.room),
          c = e?.credentials[cmd.member],
          m = e?.state.members.find((m) => m.id === cmd.member)
        const hash = digest(cmd.data.token)
        if (!e || !c || !m || (c.web !== hash && c.desk !== hash)) {
          endPeer(p, 'Сессия истекла. Подключитесь снова.')
          return
        }
        bind(p, e, m, c.web === hash ? 'web' : 'desk')
        changed(e)
        return
      }
      if (cmd.type !== 'party.create' && cmd.type !== 'party.join') throw Error('Сначала войдите в комнату.')
      const m = member(cmd.data.nickname),
        t = secret()
      let e: Entry
      if (cmd.type === 'party.create') {
        if (store.entries.size >= 1000 || !limit('create:' + p.ip, 12))
          throw Error('Достигнут лимит новых комнат.')
        let key = code(6)
        while (store.entries.has(key)) key = code(6)
        e = { state: newRoom(key, cmd.data.name, m), credentials: {}, touched: now }
        store.entries.set(key, e)
      } else {
        const found = store.entries.get(cmd.data.code)
        if (!found || found.state.members.length >= 2) throw Error('Комната закрыта или все места заняты.')
        e = found
        e.state.members.push(m)
        e.state.reset = null
      }
      e.credentials[m.id] = { web: digest(t), desk: '' }
      bind(p, e, m, 'web', t)
      changed(e)
      return
    }
    const e = p.entry,
      r = e.state,
      m = p.who!
    if (cmd.room !== r.code || cmd.member !== m.id || !e.credentials[m.id])
      throw Error('Действие вне своей комнаты.')
    const desktop = p.kind === 'desk'
    if (
      desktop &&
      !['debuff.send', 'debuff.status', 'client.arm', 'client.unpair', 'challenge.consent'].includes(cmd.type)
    )
      throw Error('Недоступно клиенту.')
    if (
      ['party.close', 'party.settings', 'party.kick', 'party.transfer', 'party.reset'].includes(cmd.type) &&
      m.id !== r.host
    )
      throw Error('Требуются права создателя.')
    switch (cmd.type) {
      case 'party.leave':
        remove(e, m)
        break
      case 'party.close':
        for (const a of [...r.members]) remove(e, a)
        break
      case 'party.rename':
        m.nickname = cmd.data.nickname
        break
      case 'party.ready':
        m.ready = cmd.data.enabled
        break
      case 'party.settings':
        if (r.round && now < r.round.start + r.round.duration)
          throw Error('Настройки можно изменить после остановки рулеток.')
        Object.assign(r, cmd.data)
        break
      case 'party.kick':
      case 'party.transfer': {
        const target = r.members.find((u) => u.id === cmd.data.target && u !== m)
        if (!target) throw Error('Участник недоступен.')
        if (cmd.type === 'party.kick') remove(e, target)
        else r.host = target.id
        break
      }
      case 'party.reset':
        r.reset = [m.id]
        break
      case 'party.confirm':
        if (!r.reset) throw Error('Нет запроса на сброс.')
        if (!r.reset.includes(m.id)) r.reset.push(m.id)
        break
      case 'random.start':
        startRound(r, m, cmd.data.kind, cmd.data.scope)
        break
      case 'client.code': {
        cancelPairs(m)
        let key = code(10)
        while (pairs.has(key)) key = code(10)
        pairs.set(key, { entry: e, who: m, expires: now + 120000, request: randomUUID() })
        send(p, 'client.code', { code: key, expires: now + 120000 })
        return
      }
      case 'client.confirm': {
        const match = [...pairs].find(
          ([, v]) => v.entry === e && v.who === m && v.request === cmd.data.request,
        )
        if (
          !match ||
          match[1].expires < now ||
          !match[1].claimant ||
          match[1].claimant.entry ||
          match[1].claimant.ws.readyState !== WebSocket.OPEN
        )
          throw Error('Запрос привязки истёк.')
        pairs.delete(match[0])
        const t = secret()
        e.credentials[m.id].desk = digest(t)
        bind(match[1].claimant, e, m, 'desk', t)
        break
      }
      case 'client.unpair':
        cancelPairs(m)
        e.credentials[m.id].desk = ''
        m.client = false
        m.armed = false
        m.consent = false
        interrupt(e, m, 'Клиент отвязан')
        for (const a of peers)
          if (a.entry === e && a.who === m && a.kind === 'desk') endPeer(a, 'Клиент отвязан.')
        break
      case 'challenge.consent':
        m.consent = cmd.data.enabled
        if (!m.consent) {
          m.armed = false
          interrupt(e, m, 'Согласие отозвано')
        }
        break
      case 'client.arm':
        if (!desktop || (cmd.data.enabled && !m.consent)) throw Error('Для включения подтвердите участие.')
        m.armed = cmd.data.enabled
        m.minInterval = cmd.data.minInterval
        if (!m.armed) interrupt(e, m, 'Получение приостановлено')
        break
      case 'debuff.send': {
        const other = r.members.find((u) => u.id === cmd.data.target && u !== m)
        const target = [...peers].find(
          (c) => c.entry === e && c.who === other && c.kind === 'desk' && c.ws.readyState === WebSocket.OPEN,
        )
        if (!m.consent || !other?.consent || !other.armed || !other.client || !target)
          throw Error(
            'Получатель должен подключить клиент и разрешить эффект. Оба участника должны дать согласие.',
          )
        if (now < m.nextSend || now < other.nextReceive) throw Error('Испытание на перезарядке.')
        const h: Delivery = {
          id: randomUUID(),
          from: m.id,
          to: other.id,
          sender: m.nickname,
          recipient: other.nickname,
          effect: cmd.data.effect,
          at: now,
          updated: now,
          status: 'accepted',
          reason: '',
        }
        m.nextSend = now + r.cooldown * 1000
        other.nextReceive = now + other.minInterval * 1000
        r.history.push(h)
        if (r.history.length > 100) r.history.shift()
        send(target, 'debuff.received', {
          event: h.id,
          effect: h.effect,
          from: m.id,
          to: other.id,
          expires: now + 5000,
        })
        break
      }
      case 'debuff.status': {
        const h = r.history.find((h) => h.id === cmd.data.event && h.to === m.id)
        if (
          !desktop ||
          !h ||
          now - h.at > 12000 ||
          (h.status !== 'accepted' && h.status !== 'received') ||
          (cmd.data.status === 'completed' && h.status !== 'received')
        )
          throw Error('Недействительная квитанция.')
        h.status = cmd.data.status
        h.updated = now
        if (h.status === 'received') h.receivedAt = now
        if (h.status === 'rejected') h.reason = 'Клиент отклонил эффект'
        break
      }
      default:
        throw Error('Недопустимое действие.')
    }
    if (r.reset && r.members.every((u) => r.reset!.includes(u.id))) {
      r.members.forEach((u) => Object.assign(u, { hero: 0, role: 0, build: [] }))
      r.round = null
      r.reset = null
    }
    changed(e)
  }
  wsServer.on('connection', (ws, req) => {
    const p: Peer = { ws, ip: req.socket.remoteAddress || '', alive: true, since: Date.now(), count: 0 }
    peers.add(p)
    ws.on('error', () => ws.terminate())
    ws.on('pong', () => {
      p.alive = true
    })
    ws.on('message', (buf, binary) => {
      if (Date.now() - p.since > 10000) {
        p.count = 0
        p.since = Date.now()
      }
      if (binary || ++p.count > 80) {
        ws.close(1008, 'rate')
        return
      }
      try {
        dispatch(p, parseCommand(buf.toString()))
      } catch (err) {
        send(p, 'error', {
          message: err instanceof Error && err.name === 'Error' ? err.message : 'Проверьте формат запроса.',
        })
      }
    })
    ws.on('close', () => {
      peers.delete(p)
      if (!p.entry || !p.who) return
      const m = p.who
      if (p.kind === 'desk') {
        m.client = false
        m.armed = false
        interrupt(p.entry, m, 'Клиент отключился')
      } else {
        m.web = false
        cancelPairs(m)
      }
      if (!m.web && !m.client) offline.set(m.id, Date.now())
      changed(p.entry)
    })
  })
  const timer = setInterval(() => {
    const now = Date.now()
    for (const p of peers) {
      if (!p.alive) {
        p.ws.terminate()
        continue
      }
      p.alive = false
      p.ws.ping()
    }
    for (const [key, pair] of pairs)
      if (pair.expires < now || (pair.claimant && !peers.has(pair.claimant))) {
        if (pair.claimant && peers.has(pair.claimant))
          send(pair.claimant, 'error', { message: 'Время привязки истекло. Запросите новый код.' })
        pairs.delete(key)
      }
    for (const [key, t] of seen) if (now - t > 120000) seen.delete(key)
    for (const [key, hit] of limits) if (hit.until < now) limits.delete(key)
    for (const [key, e] of store.entries) {
      const r = e.state,
        next = r.members.find((u) => u.web)
      let dirty = false
      if (
        next &&
        next.id !== r.host &&
        !r.members.some((u) => u.id === r.host && (u.web || u.client)) &&
        now - (offline.get(r.host) ?? e.touched) > 30000
      ) {
        r.host = next.id
        dirty = true
      }
      for (const h of r.history)
        if ((h.status === 'accepted' || h.status === 'received') && now - h.at > 12000) {
          h.status = 'rejected'
          h.reason = 'Истёк срок подтверждения'
          h.updated = now
          dirty = true
        }
      if (!r.members.some((u) => u.web || u.client) && now - e.touched > 86400000) {
        store.entries.delete(key)
        store.save()
      } else if (dirty) changed(e)
    }
  }, 15000)
  server.on('close', () => {
    clearInterval(timer)
    wsServer.close()
  })
  server.listen(opts.port, opts.host)
  return {
    server,
    peers,
    store,
    close() {
      clearInterval(timer)
      for (const p of peers) p.ws.terminate()
      server.close()
    },
  }
}
if (import.meta.main) {
  const origins = (
    process.env.PARTY_ORIGINS || 'https://homa2135.github.io,http://localhost:3000,http://127.0.0.1:3000'
  )
    .split(',')
    .map((s) => s.trim())
  serve({
    port: Number(process.env.PORT || 8787),
    host: process.env.HOST || '127.0.0.1',
    path: process.env.PARTY_STORE || 'var/party.json',
    origins,
  })
}
