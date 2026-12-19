import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { heroes, items, validateBuild } from '../model'
import {
  commandPacket, envelope, pollRequest, roomState, token as tokenSchema, version,
  type Command, type Packet, type Params, type Room,
} from '../../shared/party'

type Session = { room: string; member: string; token: string }
type StoredSession = Session & { url: string }
type Reply = { at: number; cursor: number; revision: number; messages: Packet[] }
const replySchema = z.strictObject({
  v: z.literal(version),
  at: z.number().int(),
  cursor: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  messages: z.array(envelope),
})

class RequestError extends Error {
  readonly status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

/** Accept root HTTP(S) URLs and migrate old /party or ws:// invitations without using WebSocket. */
export function endpoint(value: string) {
  const migrated = value.trim().replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:')
  const url = new URL(migrated, location.origin)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    throw Error('Для публичного сервера нужен HTTPS-адрес.')
  if (url.username || url.password || url.hash || url.search) throw Error('Введите адрес сервера без параметров.')
  let path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/party') && !path.endsWith('/api/party')) path = path.slice(0, -6) + '/api/party'
  if (!path) path = '/api/party'
  if (!path.endsWith('/api/party')) throw Error('Адрес должен оканчиваться на /api/party.')
  url.pathname = path
  return url.href
}

export function invite() {
  const [path, query] = location.hash.slice(1).split('?')
  return { code: path?.split('/')[1] || '', server: new URLSearchParams(query).get('server') || '' }
}

function storedSession(): StoredSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem('sweet-party-session') || 'null') as StoredSession | null
    if (!value || typeof value.url !== 'string' || !tokenSchema.safeParse(value.token).success ||
      !/^[A-Z2-9]{6}$/.test(value.room) || !z.uuid().safeParse(value.member).success) return null
    return value
  } catch {
    return null
  }
}

function remembered(url: string, code: string): StoredSession | null {
  const value = storedSession()
  if (!value || (code && code !== value.room)) return null
  try {
    return endpoint(value.url) === url ? value : null
  } catch {
    return null
  }
}

function clientId() {
  try {
    const saved = sessionStorage.getItem('sweet-party-client')
    if (saved && z.uuid().safeParse(saved).success) return saved
    const created = crypto.randomUUID()
    sessionStorage.setItem('sweet-party-client', created)
    return created
  } catch {
    return crypto.randomUUID()
  }
}

export function useParty() {
  const invitation = invite()
  const [url, setUrl] = useState(() =>
    invitation.server || localStorage.getItem('sweet-party-url') || import.meta.env.VITE_PARTY_URL ||
    (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(location.hostname) ? '/api/party' : ''),
  )
  const [room, setRoom] = useState<Room | null>(null)
  const [me, setMe] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [pair, setPair] = useState<{ code: string; expires: number } | null>(null)
  const [confirm, setConfirm] = useState('')
  const [offset, setOffset] = useState(0)

  const auth = useRef<Session | null>(null)
  const activeUrl = useRef('')
  const identity = useRef(clientId())
  const cursor = useRef(0)
  const revision = useRef(0)
  const generation = useRef(0)
  const running = useRef(false)
  const entering = useRef(false)
  const controllers = useRef(new Set<AbortController>())
  const handled = useRef(new Set<string>())
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const retryResolve = useRef<(() => void) | null>(null)

  function stop() {
    generation.current++
    running.current = false
    if (retryTimer.current) clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    retryResolve.current?.()
    retryResolve.current = null
    controllers.current.forEach((controller) => controller.abort())
    controllers.current.clear()
  }

  function forget() {
    auth.current = null
    cursor.current = 0
    revision.current = 0
    handled.current.clear()
    try { sessionStorage.removeItem('sweet-party-session') } catch { /* Storage is optional. */ }
    setMe('')
    setRoom(null)
    setPair(null)
    setConfirm('')
    setStatus('')
  }

  function pause(milliseconds: number) {
    return new Promise<void>((resolve) => {
      retryResolve.current = resolve
      retryTimer.current = setTimeout(() => {
        retryTimer.current = undefined
        retryResolve.current = null
        resolve()
      }, milliseconds)
    })
  }

  async function request(address: string, path: string, payload: object, gen: number, timeout: number): Promise<Reply> {
    const controller = new AbortController()
    controllers.current.add(controller)
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const response = await fetch(address + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => null) as { error?: { message?: string } } | null
      if (!response.ok) throw new RequestError(data?.error?.message || 'Сервер недоступен.', response.status)
      return replySchema.parse(data)
    } finally {
      clearTimeout(timer)
      controllers.current.delete(controller)
    }
  }

  function processMessage(message: Packet, address: string, gen: number) {
    if (generation.current !== gen) return
    if (handled.current.has(message.id)) return
    handled.current.add(message.id)
    if (handled.current.size > 256) handled.current.delete(handled.current.values().next().value!)
    const data = message.data
    if (message.type === 'session.ok') {
      const credential = typeof data.token === 'string' ? data.token : auth.current?.token
      if (!credential || !tokenSchema.safeParse(credential).success || !/^[A-Z2-9]{6}$/.test(message.room) ||
        !z.uuid().safeParse(message.member).success) throw Error('Некорректная сессия.')
      auth.current = { room: message.room, member: message.member, token: credential }
      try {
        sessionStorage.setItem('sweet-party-session', JSON.stringify({ ...auth.current, url: address }))
        localStorage.setItem('sweet-party-url', address)
      } catch { /* The in-memory session still works. */ }
      setMe(message.member)
      setStatus('На связи')
    } else if (message.type === 'party.state') {
      if (!auth.current || message.room !== auth.current.room || message.member !== auth.current.member) return
      const next = roomState.parse(data)
      if (next.code !== message.room || !next.members.some((person) => person.id === message.member) ||
        !next.members.some((person) => person.id === next.host) || next.members.some((person) =>
          (person.hero && !heroes.some((hero) => hero.id === person.hero)) ||
          (person.build.length && !validateBuild(person.build.map((id) => items.find((item) => item.id === id)!)))
        )) throw Error('Некорректное состояние комнаты.')
      revision.current = next.revision
      setOffset(message.at - Date.now())
      setRoom(next)
    } else if (message.type === 'error') {
      setError(String(data.message || 'Ошибка сервера.'))
    } else if (message.type === 'session.ended') {
      stop()
      forget()
      setError(String(data.reason || 'Сессия завершена.'))
    } else if (message.type === 'client.code') {
      if (typeof data.code !== 'string' || typeof data.expires !== 'number') throw Error('Некорректный код привязки.')
      setPair({ code: data.code, expires: data.expires })
      setConfirm('')
    } else if (message.type === 'client.confirmation') {
      setConfirm(String(data.request))
    }
  }

  function processReply(reply: Reply, address: string, gen: number) {
    if (generation.current !== gen) return
    cursor.current = Math.max(cursor.current, reply.cursor)
    setOffset(reply.at - Date.now())
    reply.messages.forEach((message) => processMessage(message, address, gen))
  }

  async function run(address: string, gen: number) {
    if (running.current || generation.current !== gen) return
    running.current = true
    let failures = 0
    try {
      while (generation.current === gen && auth.current) {
        const session = auth.current
        try {
          const payload = pollRequest.parse({
            v: version, client: identity.current, cursor: cursor.current, revision: revision.current,
            room: session.room, member: session.member, token: session.token, at: Date.now(),
          })
          const reply = await request(address, '/poll', payload, gen, 25_000)
          if (generation.current !== gen) break
          processReply(reply, address, gen)
          failures = 0
          if (auth.current) setStatus('На связи')
        } catch (cause) {
          if (generation.current !== gen) break
          const statusCode = cause instanceof RequestError ? cause.status : 0
          const malformed = cause instanceof z.ZodError
          const invalidMessage = cause instanceof Error && !(cause instanceof TypeError) &&
            !(cause instanceof DOMException) && !(cause instanceof RequestError)
          if (malformed || invalidMessage || [401, 403, 404, 405, 410, 415].includes(statusCode)) {
            stop()
            forget()
            setError(malformed ? 'Некорректный ответ сервера. Проверьте адрес и версию.'
              : cause instanceof Error ? cause.message : 'Сессия истекла.')
            break
          }
          failures++
          setStatus('Связь потеряна · переподключение')
          await pause(Math.min(15_000, 500 * 2 ** Math.min(5, failures - 1)))
        }
      }
    } catch (cause) {
      if (generation.current === gen) {
        stop()
        forget()
        setError(cause instanceof Error ? cause.message : 'Некорректный ответ сервера.')
      }
    } finally {
      if (generation.current === gen) running.current = false
    }
  }

  function start(address: string) {
    stop()
    const gen = generation.current
    activeUrl.current = address
    setError('')
    setStatus(auth.current ? 'Восстанавливаем связь…' : 'Подключение…')
    void run(address, gen)
  }

  useEffect(() => {
    try {
      const address = endpoint(url)
      const saved = remembered(address, invitation.code)
      if (saved) {
        auth.current = saved
        start(address)
      }
    } catch {
      // An incomplete address can be edited in the join form.
    }
    return stop
  }, [])

  async function enter(type: 'party.create' | 'party.join', data: Params<'party.create'> | Params<'party.join'>) {
    let address: string
    try { address = endpoint(url) } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Введите HTTP(S)-адрес сервера пати.')
      return
    }
    if (entering.current) return
    entering.current = true
    let gen = generation.current
    try {
      const previous = storedSession()
      const target = type === 'party.join' ? (data as Params<'party.join'>).code : ''
      const previousAddress = previous ? endpoint(previous.url) : ''
      // Opening another invitation remounts the hook. Leave the old room with
      // its own credential first; merely aborting a poll would leave a ghost.
      if (previous && (previous.room !== target || previousAddress !== address)) {
        setStatus('Завершаем предыдущую сессию…')
        const leave = commandPacket('party.leave', previous.room, previous.member, {},
          identity.current, 0, 0, previous.token)
        await request(previousAddress, '/command', leave, gen, 5_000)
      }
      stop()
      gen = generation.current
      activeUrl.current = address
      auth.current = null
      cursor.current = 0
      revision.current = 0
      handled.current.clear()
      setError('')
      setStatus('Подключение…')
      const command = type === 'party.create'
        ? commandPacket('party.create', '', '', data as Params<'party.create'>, identity.current, 0, 0)
        : commandPacket('party.join', '', '', data as Params<'party.join'>, identity.current, 0, 0)
      let reply: Reply | undefined
      let failures = 0
      while (generation.current === gen && !reply) {
        try {
          reply = await request(address, '/command', command, gen, 10_000)
        } catch (cause) {
          if (generation.current !== gen) return
          const status = cause instanceof RequestError ? cause.status : 0
          const retryable = !(cause instanceof z.ZodError) &&
            (status === 0 || status === 408 || status === 429 || status >= 500)
          if (!retryable || failures >= 4) throw cause
          failures++
          setStatus(`Связь потеряна · повтор ${failures}/4`)
          await pause(Math.min(2_000, 250 * 2 ** (failures - 1)))
        }
      }
      // The packet is created once: a retry has the same ID and cannot reroll twice.
      if (generation.current !== gen || !reply) return
      processReply(reply, address, gen)
      if (auth.current) void run(address, gen)
      else throw Error('Сервер не создал сессию.')
    } catch (cause) {
      if (generation.current !== gen) return
      stop()
      forget()
      setError(cause instanceof Error ? cause.message : 'Не удалось войти в пати.')
    } finally {
      entering.current = false
    }
  }

  async function send<K extends Command>(type: K, data: Params<K>) {
    const session = auth.current
    const address = activeUrl.current
    const gen = generation.current
    if (!session || !address) {
      setError('Дождитесь подключения к серверу.')
      return
    }
    setError('')
    try {
      const command = commandPacket(type, session.room, session.member, data, identity.current,
        cursor.current, revision.current, session.token)
      const reply = await request(address, '/command', command, gen, 10_000)
      if (generation.current === gen) processReply(reply, address, gen)
    } catch (cause) {
      if (generation.current !== gen) return
      const statusCode = cause instanceof RequestError ? cause.status : 0
      if (statusCode === 401 || statusCode === 403 || statusCode === 410) {
        stop()
        forget()
      }
      setError(cause instanceof Error ? cause.message : 'Не удалось отправить команду.')
    }
  }

  return {
    url, setUrl, room, me, status, error, setError, pair, confirm, setConfirm, offset,
    enter, send, address: activeUrl.current,
  }
}
export type PartyConnection = ReturnType<typeof useParty>
