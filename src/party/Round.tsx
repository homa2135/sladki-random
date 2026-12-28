import { useEffect, useState } from 'react'
import {
  asset,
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
import { Art, BlendedArt } from '../components/Art'

export function useRoundTime(round: Round | null, offset: number, reduced: boolean) {
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const update = () => { if (!document.hidden) setClock(Date.now()) }
    setClock(Date.now())
    if (!round || Date.now() + offset >= round.start + round.duration) return
    const end = round.start + round.duration - offset
    if (reduced) {
      // Keep results hidden until the shared server deadline.
      const timeout = setTimeout(() => setClock(Math.max(end,Date.now())), Math.max(0,end-Date.now()))
      return () => clearTimeout(timeout)
    }
    const id = setInterval(() => {
      update()
      if (Date.now() + offset >= round.start + round.duration) clearInterval(id)
    }, 55)
    document.addEventListener('visibilitychange',update)
    return () => {
      document.removeEventListener('visibilitychange',update)
      clearInterval(id)
    }
  }, [round?.id, offset, reduced])
  const progress = round ? Math.max(0, Math.min(1, (clock + offset - round.start) / round.duration)) : 1
  const display = reduced && progress < 1 ? 0 : progress
  return { active: progress < 1, frame: Math.floor(11 * (1 - (1 - display) ** 1.65)), progress:display }
}
function frameHero(round:Round, id:string, frame:number) {
  const lane = round.targets.indexOf(id)
  return heroes[(round.seed + lane * 29 + frame * 17) % heroes.length]
}
export function HeroGrid({
  round,
  players,
  frame,
  active,
}: {
  round: Round
  players: Member[]
  frame: number
  active: boolean
}) {
  const highlighted = players.map(p =>
    active ? frameHero(round,p.id,frame).id : p.hero,
  )
  return (
    <div className="party-grid" aria-label="Совместный выбор героев">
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
}: {
  p: Member
  index: number
  host: boolean
  me: boolean
  round: Round | null
  frame: number
  progress: number
}) {
  const rolling = round && progress < 1 && round.targets.includes(p.id)
  const moving = (kind: string) => rolling && (round.kind === kind || round.kind === 'all')
  const seed = (round?.seed || 0) + index * 31
  const winner = heroes.find((h) => h.id === p.hero)
  const hero = moving('hero') ? frameHero(round!,p.id,frame) : winner
  const role = moving('role') ? roles[(seed + frame) % 5] : roles.find((r) => r.id === p.role)
  const build = p.build.map((id) => items.find((i) => i.id === id)!).filter(Boolean)
  return (
    <article
      className={'party-player player-' + index}
      data-member={p.id}
      data-hero={p.hero}
      data-role={p.role}
      data-build={p.build.join(',')}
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
        <div className="party-hero" data-moving={moving('hero')}>
          <BlendedArt src={moving('hero') ? hero.image : hero.portrait || hero.image} />
          <div>
            <small>{attributes[hero.attribute].name}</small>
            <h3>{hero.name}</h3>
          </div>
        </div>
      )}
      <div className={'party-role ' + (moving('role') ? 'rolling' : '')}>
        <small>Позиция</small>
        <strong>
          {role ? '0' + role.id + ' · ' + role.name : 'Ещё не выбрана'}
        </strong>
      </div>
      <div className="party-inventory">
        {slotLabels.map((s, i) => {
          const spinning = moving('build') && progress < 0.75 + i * 0.05
          const pool = spinning
            ? itemPools[i].filter((item) => item.id !== build[i]?.id && build.every((b, j) => i === j || areItemsCompatible(item, b)))
            : []
          const item = spinning && pool.length ? pool[(seed + frame + i * 7) % pool.length] : build[i]
          return (
            <div
              key={i}
              className={spinning ? 'rolling' : ''}
              title={item ? displayItem(item) + ' · ' + gold(item.cost) : s}
            >
              {item ? (
                <div className="rolling-art">
                  <BlendedArt src={item.image} />
                </div>
              ) : (
                <span>{s}</span>
              )}
              {item && <small>{spinning ? s : displayItem(item)}</small>}
            </div>
          )
        })}
      </div>
      <footer>
        <span>
          {p.client ? 'Клиент подключён' : 'Клиент офлайн'} ·{' '}
          {p.armed && p.consent ? 'Испытания активны' : 'Испытания выключены'}
        </span>
        {build.length === 6 && !moving('build') && <b>{gold(totalCost(build))} ◈</b>}
      </footer>
    </article>
  )
}
