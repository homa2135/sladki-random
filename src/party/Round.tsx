import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  attributes,
  displayItem,
  gold,
  heroes,
  itemPools,
  items,
  roles,
  slotLabels,
  totalCost,
  areItemsCompatible,
} from '../model'
import type { Member, Round } from '../../shared/party'
import { Art } from '../components/Art'

const DRUM_FRAMES = 36
type DrumStyle = CSSProperties & { '--drum-y'?: string; '--drum-opacity'?: string }

function drumStyle(active: boolean, phase: number): DrumStyle | undefined {
  if (!active) return undefined
  const remaining = 1 - phase
  return {
    '--drum-y': `${(-18 * remaining).toFixed(2)}%`,
    '--drum-opacity': (1 - .45 * remaining).toFixed(3),
  }
}

export function useRoundTime(round: Round | null, offset: number, samplesPerSecond = 30) {
  const [clock, setClock] = useState(() => ({ id: round?.id, at: Date.now() }))
  const [landingId, setLandingId] = useState('')
  const landed = useRef('')
  const currentTime = clock.id === round?.id ? clock.at : Date.now()
  const progress = round ? Math.max(0, Math.min(1, (currentTime + offset - round.start) / round.duration)) : 1
  const active = !!round && progress < 1
  const track = DRUM_FRAMES * (1 - (1 - progress) ** 2)
  const frame = Math.floor(track)
  const phase = active ? track - frame : 0
  const previous = useRef({ id: round?.id, active })

  useEffect(() => {
    if (!round) {
      setClock({ id: undefined, at: Date.now() })
      return
    }
    const id = round.id
    const end = round.start + round.duration
    const step = 1000 / Math.max(1, samplesPerSecond)
    let lastTick = -1
    let raf = 0
    const update = () => {
      const now = Date.now() + offset
      if (now >= end) {
        setClock({ id, at: end - offset })
        return
      }
      // Quantise from the server timestamp, not from a local animation delay.
      // Clients with the same settings therefore sample the same drum phase.
      const tick = Math.max(0, Math.floor((now - round.start) / step))
      if (tick !== lastTick) {
        lastTick = tick
        setClock({ id, at: round.start + tick * step - offset })
      }
      raf = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(raf)
  }, [round?.id, round?.start, round?.duration, offset, samplesPerSecond])

  useEffect(() => {
    const before = previous.current
    if (samplesPerSecond >= 30 && round && !active && before.id === round.id && before.active &&
      landed.current !== round.id) {
      landed.current = round.id
      setLandingId(round.id)
    }
    previous.current = { id: round?.id, active }
  }, [round?.id, active, samplesPerSecond])

  const finishLanding = useCallback(() => setLandingId(''), [])
  return {
    active,
    frame,
    phase,
    progress,
    landing: !!round && landingId === round.id,
    finishLanding,
  }
}

export function HeroGrid({
  round,
  players,
  frame,
  active,
  phase,
  landing,
}: {
  round: Round
  players: Member[]
  frame: number
  active: boolean
  phase: number
  landing: boolean
}) {
  const highlighted = players.map((p, i) =>
    active ? heroes[(round.seed + (i + 1) * 29 + frame * (17 + i * 2)) % heroes.length].id : p.hero,
  )
  return (
    <div
      className={'party-grid' + (active ? ' rolling' : '') + (landing ? ' result-landed' : '')}
      style={drumStyle(active, phase)}
      aria-label="Совместный выбор героев"
      aria-busy={active}
    >
      {heroes.map((hero) => (
        <div
          key={hero.id}
          className={
            highlighted.indexOf(hero.id) === 0
              ? 'track-one'
              : highlighted.includes(hero.id)
                ? 'track-two'
                : ''
          }
          title={hero.name}
        >
          <Art src={hero.image} />
        </div>
      ))}
    </div>
  )
}

export function PlayerCard({
  p,
  index,
  host,
  me,
  round,
  frame,
  progress,
  phase,
  landing,
  onLanded,
}: {
  p: Member
  index: number
  host: boolean
  me: boolean
  round: Round | null
  frame: number
  progress: number
  phase: number
  landing: boolean
  onLanded: () => void
}) {
  const rolling = !!(round && progress < 1 && round.targets.includes(p.id))
  const moving = (kind: string) => rolling && (round!.kind === kind || round!.kind === 'all')
  const seed = (round?.seed || 0) + index * 31
  const winner = heroes.find((h) => h.id === p.hero)
  const hero = moving('hero') ? heroes[(seed + frame * 17) % heroes.length] : winner
  const role = moving('role') ? roles[(seed + frame) % 5] : roles.find((r) => r.id === p.role)
  const build = p.build.map((id) => items.find((i) => i.id === id)!).filter(Boolean)
  return (
    <article
      className={'party-player player-' + index + (landing ? ' result-landed' : '')}
      data-member={p.id}
      data-hero={p.hero}
      data-role={p.role}
      data-build={p.build.join(',')}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === 'result-drop') onLanded()
      }}
    >
      <header>
        <span className="player-line" />
        <div>
          <h3>{p.nickname}</h3>
          <small>{[me ? 'Вы' : '', host ? 'Создатель' : ''].filter(Boolean).join(' · ') || 'Участник'}</small>
        </div>
        <b className={p.ready ? 'is-ready' : ''}>
          {!p.web && !p.client ? 'Не в сети' : p.ready ? 'Готов' : 'В комнате'}
        </b>
      </header>
      {hero && (
        <div
          className={'party-hero' + (moving('hero') ? ' rolling' : '')}
          style={drumStyle(moving('hero'), phase)}
        >
          <Art key={moving('hero') ? 'rolling' : 'end'} className="rolling-art" src={hero.portrait || hero.image} eager />
          <div>
            <small>{attributes[hero.attribute].name}</small>
            <h3>{hero.name}</h3>
          </div>
        </div>
      )}
      <div
        className={'party-role ' + (moving('role') ? 'rolling' : '')}
        style={drumStyle(moving('role'), phase)}
      >
        <small>Позиция</small>
        <strong>{role ? '0' + role.id + ' · ' + role.name : 'Ещё не выбрана'}</strong>
      </div>
      <div className="party-inventory">
        {slotLabels.map((s, i) => {
          const spinning = moving('build') && progress < 0.75 + i * 0.05
          const pool = spinning
            ? itemPools[i].filter((item) => build.every((b, j) => i === j || areItemsCompatible(item, b)))
            : []
          const item = spinning && pool.length ? pool[(seed + frame + i * 7) % pool.length] : build[i]
          return (
            <div
              key={i}
              className={spinning ? 'rolling' : ''}
              style={drumStyle(spinning, phase)}
              title={item ? displayItem(item) + ' · ' + gold(item.cost) : s}
            >
              {item ? (
                <div className="rolling-art" key={spinning ? 'rolling' : 'end'}>
                  <Art src={item.image} />
                </div>
              ) : (
                <span>{s}</span>
              )}
              {item && <small>{displayItem(item)}</small>}
            </div>
          )
        })}
      </div>
      <footer>
        <span>
          {p.client ? 'Клиент подключён' : 'Клиент офлайн'} ·{' '}
          {p.armed && p.consent ? 'Испытания активны' : 'Испытания выключены'}
        </span>
        {build.length === 6 && <b>{gold(totalCost(build))} ◈</b>}
      </footer>
    </article>
  )
}
