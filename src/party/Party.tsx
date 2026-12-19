import { useEffect, useState } from 'react'
import { asset, heroes, items, roles, displayItem, gold, totalCost } from '../model'
import { copyText } from '../clipboard'
import { useParty, invite, type PartyConnection } from './connection'
import { HeroGrid, PlayerCard, useRoundTime } from './Round'
import { debuffs, type Kind, type Room } from '../../shared/party'
import type { Settings } from '../preferences'
import './party.css'

const release = 'https://github.com/homa2135/sladki-random/releases'
const clientBuilds = 'https://github.com/homa2135/sladki-random/actions/workflows/sweet-client.yml'
function summary(room: Room) {
  return [
    room.name,
    ...room.members.map((p) => {
      const build = p.build.map((id) => items.find((i) => i.id === id)!).filter(Boolean)
      return [
        p.nickname,
        heroes.find((h) => h.id === p.hero)?.name,
        roles.find((r) => r.id === p.role)?.name,
        build.map(displayItem).join(', '),
        gold(totalCost(build)) + ' золота',
      ]
        .filter(Boolean)
        .join(' · ')
    }),
  ].join('\n')
}
function ClientPanel({ c }: { c: PartyConnection }) {
  const { room: r, me, send } = c
  const p = r?.members.find((p) => p.id === me),
    friend = r?.members.find((p) => p.id !== me)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const time = now + c.offset,
    gap = Math.ceil((Math.max(p?.nextSend || 0, friend?.nextReceive || 0) - time) / 1000)
  const reason = !p
    ? 'Войдите в пати'
    : !p.consent
      ? 'Подтвердите участие'
      : !friend?.client
        ? 'Клиент друга офлайн'
        : !friend.consent || !friend.armed
          ? 'Друг не включил получение'
          : gap > 0
            ? 'Перезарядка · ' + gap + ' с'
            : ''
  return (
    <section className="challenge-panel">
      <div className="charge-art">
        <img alt="" src={asset('assets/party-charge.webp')} />
      </div>
      <div>
        <small>Sweet Debuffs</small>
        <h2>{debuffs.charge.name}</h2>
        <p>{debuffs.charge.description} Игрок сам решает, нажать ли S.</p>
        {p && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={p.consent}
                onChange={(e) => send('challenge.consent', { enabled: e.target.checked })}
              />
              Активировать испытания
            </label>
            <button
              disabled={!!reason}
              onClick={() => friend && send('debuff.send', { target: friend.id, effect: 'charge' })}
            >
              {reason || 'Отправить Баратрума'}
            </button>
            <p>Получение включается отдельно в Sweet Client.</p>
          </>
        )}
        <h3>Скачать Sweet Client</h3>
        <p>
          Windows 10/11 x64. Для HTTP protocol 2.1 нужен архив 2.1; старые архивы 2.0 несовместимы.
          Если релиз ещё не опубликован, успешный CI Run содержит проверенную сборку.
          Демосцена работает без Dota 2.
        </p>
        <div className="client-downloads">
          <a className="party-link" href={release}>Релизы Windows</a>
          <a className="party-link" href={clientBuilds}>CI-сборки Windows</a>
        </div>
        {p && (
          <div className="pair-controls">
            <button onClick={() => send('client.code', {})}>Подключить Sweet Client</button>
            {p.client && <button onClick={() => send('client.unpair', {})}>Отвязать клиент</button>}
            {c.pair && c.pair.expires > time && (
              <p>
                Введите в клиенте <strong>{c.pair.code}</strong> · {Math.ceil((c.pair.expires - time) / 1000)}{' '}
                с<br />
                Сервер: {c.address}
              </p>
            )}
            {c.confirm && (
              <button
                onClick={() => {
                  send('client.confirm', { request: c.confirm })
                  c.setConfirm('')
                }}
              >
                Подтвердить устройство
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
export function Party({ mode, navigate, reduced, effects }: {
  mode: string
  navigate: (mode: string) => void
  reduced: boolean
  effects: Settings['effects']
}) {
  const c = useParty(),
    { room: r, send } = c
  const [nickname, setNick] = useState(() => localStorage.getItem('sweet-nickname') || ''),
    [name, setName] = useState('Моя пати')
  const [code, setCode] = useState(() => invite().code.toUpperCase()),
    [hint, setHint] = useState('')
  const [serverOpen, setServerOpen] = useState(!c.url || !!invite().server)
  const [tab, setTab] = useState<'create' | 'join'>(invite().code ? 'join' : 'create')
  const [editNick, setEditNick] = useState('')
  const [settings, setSettings] = useState(false)
  const m = r?.members.find((p) => p.id === c.me),
    host = r?.host === c.me
  const samples = reduced || effects === 'off' ? 4 : effects === 'low' ? 15 : 30
  const animation = useRoundTime(r?.round || null, c.offset, samples)
  const completed =
    !!r &&
    r.members.length === 2 &&
    r.members.every((p) => p.hero && p.role && p.build.length === 6) &&
    !animation.active
  const ready = !!r && r.members.length === 2 && r.members.every((p) => p.ready && p.web)
  const connected = c.status === 'На связи'
  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => setHint(''), 3500)
    return () => clearTimeout(t)
  }, [hint])
  useEffect(() => {
    if (m) setEditNick(m.nickname)
  }, [m?.nickname])
  useEffect(() => {
    if (!r) setSettings(false)
  }, [r])
  async function copy(value: string) {
    try {
      await copyText(value)
      setHint('Скопировано')
    } catch {
      c.setError('Браузер заблокировал буфер обмена.')
    }
  }
  function link() {
    const u = new URL(location.href)
    u.hash = 'party/' + r!.code + '?' + new URLSearchParams({ server: c.address })
    return u.href
  }
  function save() {
    const url = URL.createObjectURL(new Blob([summary(r!)], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'sweet-party-' + r!.code + '.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  const roll = (kind: Kind, scope: 'self' | 'party') => send('random.start', { kind, scope })
  return (
    <div className="party-space">
      <div className="party-title">
        <div>
          <small>{mode === 'challenges' ? 'Sweet Client' : 'Sweet Party'}</small>
          <h1>
            {mode === 'challenges'
              ? 'Испытания'
              : completed
                ? 'Пати готово к матчу'
                : r
                  ? r.name
                  : 'Собрать пати'}
          </h1>
          <p>
            {mode === 'challenges'
              ? 'Локальные испытания во время матча'
              : completed
                ? 'Судьба решила за вас обоих'
                : r
                  ? 'Подготовка к совместному матчу'
                  : 'Пригласите друга и вместе разыграйте героев, позиции и сборки.'}
          </p>
        </div>
        {r && <span className="room-code">{r.code}</span>}
      </div>
      {(c.error || hint) && (
        <p role="status" className="party-alert">
          {c.error || hint}
        </p>
      )}
      {mode === 'challenges' ? (
        <>
          <ClientPanel c={c} />
          {!r && <button onClick={() => navigate('party')}>Перейти в пати</button>}
        </>
      ) : !r ? (
        <section className="party-entry">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              localStorage.setItem('sweet-nickname', nickname.trim())
              if (tab === 'create') c.enter('party.create', { name, nickname })
              else c.enter('party.join', { code, nickname })
            }}
          >
            <div className="party-tabs">
              <button type="button" aria-pressed={tab === 'create'} onClick={() => setTab('create')}>
                Новая комната
              </button>
              <button type="button" aria-pressed={tab === 'join'} onClick={() => setTab('join')}>
                По приглашению
              </button>
            </div>
            <label>
              Ваш ник
              <input required maxLength={32} value={nickname} onChange={(e) => setNick(e.target.value)} />
            </label>
            {tab === 'create' ? (
              <label>
                Название пати
                <input required maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            ) : (
              <label>
                Код комнаты
                <input
                  required
                  maxLength={6}
                  pattern="[A-Z2-9]{6}"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </label>
            )}
            <details open={serverOpen} onToggle={(e) => setServerOpen(e.currentTarget.open)}>
              <summary>Сервер пати</summary>
              <label>
                Адрес HTTP-сервера
                <input
                  placeholder="https://party.example.org/api/party"
                  value={c.url}
                  onChange={(e) => c.setUrl(e.target.value)}
                />
              </label>
              <p>
                Используйте HTTP(S)-адрес организатора комнаты. Старые приглашения с /party или ws:// переносятся автоматически.{' '}
                <a href="https://github.com/homa2135/sladki-random/blob/main/docs/party.md">
                  Как запустить свой сервер
                </a>
              </p>
            </details>
            <button className="primary" disabled={!!c.status}>
              {c.status || (tab === 'create' ? 'Создать пати' : 'Войти в пати')}
            </button>
          </form>
          <div className="entry-art">
            <img src={asset('assets/party-lobby.webp')} alt="Axe и Drow Ranger на пути к крепости" />
          </div>
        </section>
      ) : (
        m && (
          <>
            <div className="party-toolbar">
              <span className="party-online">
                {c.status} · {r.members.length}/2
              </span>
              <button onClick={() => copy(link())}>Скопировать приглашение</button>
              <button disabled={!connected} onClick={() => send('party.ready', { enabled: !m.ready })}>
                {m.ready ? 'Снять готовность' : 'Я готов'}
              </button>
              <button onClick={() => setSettings(!settings)} aria-expanded={settings}>
                Управление
              </button>
            </div>
            {settings && (
              <section className="party-settings">
                <label>
                  Мой ник
                  <input maxLength={32} value={editNick} onChange={(e) => setEditNick(e.target.value)} />
                </label>
                <button onClick={() => send('party.rename', { nickname: editNick })}>Сохранить ник</button>
                {host && (
                  <>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={r.uniqueHeroes}
                        onChange={(e) =>
                          send('party.settings', {
                            uniqueHeroes: e.target.checked,
                            uniqueRoles: r.uniqueRoles,
                            cooldown: r.cooldown,
                          })
                        }
                      />
                      Разные герои
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={r.uniqueRoles}
                        onChange={(e) =>
                          send('party.settings', {
                            uniqueHeroes: r.uniqueHeroes,
                            uniqueRoles: e.target.checked,
                            cooldown: r.cooldown,
                          })
                        }
                      />
                      Разные позиции
                    </label>
                    <label>
                      Перезарядка
                      <select
                        value={r.cooldown}
                        onChange={(e) =>
                          send('party.settings', {
                            uniqueHeroes: r.uniqueHeroes,
                            uniqueRoles: r.uniqueRoles,
                            cooldown: +e.target.value,
                          })
                        }
                      >
                        {[15, 30, 60, 90, 120, 300, 600].map((n) => (
                          <option key={n} value={n}>
                            {n} с
                          </option>
                        ))}
                      </select>
                    </label>
                    {r.members
                      .filter((p) => p !== m)
                      .map((p) => (
                        <div key={p.id}>
                          <button onClick={() => send('party.transfer', { target: p.id })}>
                            Передать лидерство · {p.nickname}
                          </button>
                          <button
                            onClick={() =>
                              window.confirm('Удалить участника ' + p.nickname + '?') &&
                              send('party.kick', { target: p.id })
                            }
                          >
                            Удалить участника
                          </button>
                        </div>
                      ))}
                    <button onClick={() => send('party.reset', {})}>Запросить сброс</button>
                    <button
                      onClick={() => window.confirm('Закрыть комнату для всех?') && send('party.close', {})}
                    >
                      Закрыть комнату
                    </button>
                  </>
                )}
                <button onClick={() => send('party.leave', {})}>Выйти из пати</button>
              </section>
            )}
            {r.reset && (
              <p>
                Запрошен сброс результатов.{' '}
                {r.reset.includes(m.id) ? (
                  'Ожидаем подтверждения.'
                ) : (
                  <button onClick={() => send('party.confirm', {})}>Подтвердить сброс</button>
                )}
              </p>
            )}
            <div className="party-team">
              {r.members.map((p, i) => (
                <PlayerCard
                  key={p.id}
                  p={p}
                  index={i}
                  host={p.id === r.host}
                  me={p.id === m.id}
                  round={r.round}
                  frame={animation.frame}
                  progress={animation.progress}
                  phase={animation.phase}
                  landing={animation.landing && !!r.round?.targets.includes(p.id)}
                  onLanded={animation.finishLanding}
                />
              ))}
              {r.members.length < 2 && (
                <div className="party-seat">
                  Ожидаем друга
                  <br />
                  <small>Код приглашения · {r.code}</small>
                </div>
              )}
            </div>
            {r.round && (r.round.kind === 'hero' || r.round.kind === 'all') && (
              <HeroGrid
                round={r.round}
                players={r.members.filter((p) => r.round!.targets.includes(p.id))}
                frame={animation.frame}
                active={animation.active}
                phase={animation.phase}
                landing={animation.landing}
              />
            )}
            <div className="party-toolbar">
              {host &&
                (['hero', 'role', 'build', 'all'] as const).map((k, i) => (
                  <button
                    className={i === 0 ? 'primary' : ''}
                    key={k}
                    disabled={!ready || !connected || animation.active}
                    onClick={() => roll(k, 'party')}
                  >
                    {['Зарандомить героев', 'Зарандомить позиции', 'Зарандомить билды', 'Перероллить всё'][i]}
                  </button>
                ))}
              {!host && !completed && <p>Совместный выбор запускает создатель пати.</p>}
            </div>
            {m.hero || m.role || m.build.length > 0 ? (
              <div className="party-toolbar">
                {(['hero', 'role', 'build'] as const).map((k, i) => (
                  <button
                    key={k}
                    disabled={!ready || !connected || animation.active}
                    onClick={() => roll(k, 'self')}
                  >
                    {['Перероллить своего героя', 'Перероллить свою роль', 'Перероллить свой билд'][i]}
                  </button>
                ))}
              </div>
            ) : null}
            {completed && (
              <div className="party-toolbar">
                <button onClick={() => copy(summary(r))}>Скопировать результаты пати</button>
                <button onClick={save}>Сохранить общий результат</button>
              </div>
            )}
            <button onClick={() => navigate('challenges')}>Перейти к испытаниям</button>
          </>
        )
      )}
      {r && r.history.length > 0 && (
        <section className="party-log">
          <h2>История испытаний</h2>
          {[...r.history].reverse().map((h) => (
            <p key={h.id}>
              <time>{new Date(h.at).toLocaleTimeString('ru-RU')}</time> {h.sender} → {h.recipient} · Баратрум
              ·{' '}
              {h.receivedAt && (
                <span>доставка в {new Date(h.receivedAt).toLocaleTimeString('ru-RU')} · </span>
              )}{' '}
              {
                {
                  accepted: 'Отправлено',
                  received: 'Доставлено',
                  completed: 'Анимация завершена',
                  rejected: h.reason || 'Отклонено',
                }[h.status]
              }
            </p>
          ))}
        </section>
      )}
    </div>
  )
}
