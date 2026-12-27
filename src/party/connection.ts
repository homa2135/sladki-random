import { useEffect, useRef, useState } from 'react'
import { heroes, items, validateBuild } from '../model'
import { envelope, roomState, packet, type Command, type Params, type Room } from '../../shared/party'
type Session = { room: string; member: string; token: string }
export function endpoint(value: string) {
  const u = new URL(value)
  if (
    u.protocol !== 'wss:' &&
    !(u.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
  )
    throw Error('Для публичного сервера нужен адрес wss://.')
  if (u.username || u.password || u.hash || u.search) throw Error('Введите адрес сервера без параметров.')
  return u.href
}
export function invite() {
  const [path, query] = location.hash.slice(1).split('?')
  return { code: path?.split('/')[1] || '', server: new URLSearchParams(query).get('server') || '' }
}
function remembered(url: string, code: string): Session | null {
  try {
    const value = JSON.parse(sessionStorage.getItem('sweet-party-session') || 'null')
    return value?.url === url && (!code || code === value.room) ? value : null
  } catch {
    return null
  }
}
export function useParty() {
  const invitation = invite()
  const [url, setUrl] = useState(
    () =>
      invitation.server ||
      localStorage.getItem('sweet-party-url') ||
      import.meta.env.VITE_PARTY_URL ||
      (['localhost', '127.0.0.1'].includes(location.hostname) ? 'ws://127.0.0.1:8787/party' : ''),
  )
  const [room, setRoom] = useState<Room | null>(null),
    [me, setMe] = useState('')
  const [status, setStatus] = useState(''),
    [error, setError] = useState('')
  const [pair, setPair] = useState<{ code: string; expires: number } | null>(null),
    [confirm, setConfirm] = useState('')
  const [offset, setOffset] = useState(0)
  const socket = useRef<WebSocket | null>(null),
    auth = useRef<Session | null>(null)
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    tries = useRef(0)
  const activeUrl = useRef(''),
    next = useRef<object | null>(null)
  const handshake = useRef<number | undefined>(undefined)
  function stop() {
    clearTimeout(handshake.current)
    clearTimeout(retry.current)
    const s = socket.current
    socket.current = null
    if (s) {
      s.onclose = null
      s.onopen = null
      s.onmessage = null
      s.close()
    }
  }
  function forget() {
    auth.current = null
    sessionStorage.removeItem('sweet-party-session')
    setMe('')
    setRoom(null)
    setPair(null)
    setConfirm('')
    setStatus('')
  }
  function open(address: string) {
    stop()
    setError('')
    setStatus(auth.current ? 'Восстанавливаем связь…' : 'Подключение…')
    const s = new WebSocket(address)
    socket.current = s
    handshake.current = window.setTimeout(() => {
      if (socket.current === s) s.close()
    },10000)
    s.onopen = () => {
      if (socket.current !== s) return
      if (auth.current) {
        const a = auth.current
        s.send(JSON.stringify(packet('session.resume', a.room, a.member, { token: a.token })))
      } else if (next.current) {
        s.send(JSON.stringify(next.current))
        next.current = null
      }
    }
    s.onmessage = (event) => {
      if (socket.current !== s) return
      try {
        const m = envelope.parse(JSON.parse(event.data))
        if (m.type === 'session.ok') {
          clearTimeout(handshake.current)
          const token = typeof m.data.token === 'string' ? m.data.token : auth.current?.token
          if (!token) throw Error()
          auth.current = { room: m.room, member: m.member, token }
          sessionStorage.setItem('sweet-party-session', JSON.stringify({ ...auth.current, url: address }))
          localStorage.setItem('sweet-party-url', address)
          setMe(m.member)
          setStatus('На связи')
          tries.current = 0
        } else if (
          m.type === 'party.state' &&
          m.room === auth.current?.room &&
          m.member === auth.current.member
        ) {
          const room = roomState.parse(m.data)
          if (
            room.code !== m.room ||
            !room.members.some((p) => p.id === m.member) ||
            !room.members.some((p) => p.id === room.host) ||
            room.members.some(
              (p) =>
                (p.hero && !heroes.some((h) => h.id === p.hero)) ||
                (p.build.length &&
                  !validateBuild(p.build.map((id) => items.find((item) => item.id === id)!))),
            )
          )
            throw Error()
          setOffset(m.at - Date.now())
          setRoom(room)
        } else if (m.type === 'error') {
          setError(String(m.data.message))
          if (!auth.current) {
            stop()
            setStatus('')
          }
        } else if (m.type === 'session.ended') {
          stop()
          forget()
          setError(String(m.data.reason))
        } else if (m.type === 'client.code') {
          setPair(m.data as { code: string; expires: number })
          setConfirm('')
        } else if (m.type === 'client.confirmation') {
          setConfirm(String(m.data.request))
        }
      } catch {
        stop()
        forget()
        setError('Некорректный ответ сервера. Проверьте адрес и версию сервера.')
      }
    }
    s.onclose = (ev) => {
      if (socket.current !== s) return
      setPair(null)
      setConfirm('')
      if (ev.code === 4003) {
        forget()
        setError('Эта сессия открыта в другом окне.')
        return
      }
      if (auth.current) {
        setStatus('Связь потеряна · переподключение')
        retry.current = setTimeout(
          () => open(address),
          Math.min(15000, 600 * 2 ** Math.min(5, tries.current++)),
        )
      } else {
        setStatus('')
        setError('Сервер недоступен. Проверьте адрес и соединение.')
      }
    }
  }
  useEffect(() => {
    try {
      const address = endpoint(url)
      const a = remembered(address, invitation.code)
      if (a) {
        activeUrl.current = address
        auth.current = a
        open(address)
      }
    } catch {
      /* Address can be entered when joining. */
    }
    return stop
  }, [])
  function enter(type: 'party.create' | 'party.join', data: Params<'party.create'> | Params<'party.join'>) {
    try {
      const address = endpoint(url)
      next.current = packet(type, '', '', data)
      activeUrl.current = address
      open(address)
    } catch {
      setError('Введите адрес WSS-сервера пати.')
    }
  }
  function send<K extends Command>(type: K, data: Params<K>) {
    if (!auth.current || socket.current?.readyState !== WebSocket.OPEN) {
      setError('Дождитесь подключения к серверу.')
      return
    }
    const a = auth.current
    setError('')
    socket.current.send(JSON.stringify(packet(type, a.room, a.member, data)))
  }
  return {
    url,
    setUrl,
    room,
    me,
    status,
    error,
    setError,
    pair,
    confirm,
    setConfirm,
    offset,
    enter,
    send,
    address: activeUrl.current,
  }
}
export type PartyConnection = ReturnType<typeof useParty>
