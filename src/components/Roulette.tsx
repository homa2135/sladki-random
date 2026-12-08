import { useEffect, useRef, useState, type ReactNode } from 'react'
import { animate } from 'motion/mini'
import { displayItem, gold, slotLabels, type Item, type Role } from '../model'
import { Icon } from './Icon'
import { Art } from './Art'

export type RoleRoll = { strip: Role[]; duration: number; key: number }
export type ItemRoll = { strips: Item[][]; durations: number[]; stopped: number; key: number }
const easing: [number, number, number, number] = [.35, .02, .12, 1]

function ReelTrack({ className, start, end, duration, onFinish, children }: {
  className: string; start: string; end: string; duration: number; onFinish: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const finish = useRef(onFinish)
  finish.current = onFinish
  useEffect(() => {
    if (!ref.current) return
    const animation = animate(ref.current, { transform: [start, end] }, { duration: duration / 1000, ease: easing })
    let mounted = true
    void animation.finished.then(() => {
      if (mounted) finish.current()
    }).catch(() => undefined)
    return () => {
      mounted = false
      animation.stop()
    }
  }, [start, end, duration])
  return <div ref={ref} className={className} style={{ transform: start }}>{children}</div>
}

export function RoleRoulette({ role, roll, onFinish }: { role: Role | null; roll: RoleRoll | null; onFinish: (key: number) => void }) {
  if (roll) {
    const position = (roll.strip.length - 1) * -124 - 58
    return <div className="role-window" aria-label="Рулетка ролей">
      <ReelTrack key={roll.key} className="role-strip" start="translateX(-58px)" end={`translateX(${position}px)`} duration={roll.duration} onFinish={() => onFinish(roll.key)}>
        {roll.strip.map((candidate, index) => <div className="role-card" key={index} data-position={candidate.id}>
          <div><span>0{candidate.id}</span><Icon name={candidate.icon} /></div><strong>{candidate.name}</strong><small>{candidate.short}</small>
        </div>)}
      </ReelTrack>
      <span className="role-indicator" />
    </div>
  }
  if (!role) return <div className="role-pending"><Icon name="target" /><span>Позиция ещё не выбрана</span></div>
  return <div className="role-result" data-position={role.id} data-testid="role-result">
    <div className="role-symbol"><Icon name={role.icon} /></div>
    <div><span>Позиция {role.id} · {role.short}</span><strong>{role.name}</strong></div>
    <Icon className="role-confirm" name="check" />
  </div>
}

export function ItemDetails({ item, close }: { item: Item; close: () => void }) {
  return <div className="item-details">
    <div className="item-details-head">
      <Art src={item.image} eager /><div><strong>{displayItem(item)}</strong>{item.ru !== item.name && <span>{item.name}</span>}</div>
      <button className="icon-button" aria-label="Закрыть подсказку" onClick={close}><Icon name="close" /></button>
    </div>
    <div className="item-details-meta"><span>{item.categories.map(category => ({ boots: 'Ботинки', damage: 'Урон', farm: 'Фарм' })[category]).join(' / ') || 'Случайный предмет'}</span><span className="gold"><Icon name="coin" />{gold(item.cost)}</span></div>
    {!!item.stats.length && <ul>{item.stats.map((stat, index) => <li key={index}>{stat}</li>)}</ul>}
    {item.description ? <p>{item.description}</p> : item.abilities.map((ability, index) => <p key={index}>
      <strong>{ability.type === 'active' ? 'Активная способность' : ability.type === 'passive' ? 'Пассивная способность' : 'Свойство'}{ability.name && ` · ${ability.name}`}</strong>{ability.description}
    </p>)}
  </div>
}

export function Inventory({ build, roll, onFinish }: { build: Item[] | null; roll: ItemRoll | null; onFinish: (key: number, slot: number) => void }) {
  const [detail, setDetail] = useState<number | null>(null)
  const [dismissed, setDismissed] = useState<number | null>(null)
  return <div className="inventory" aria-label="Инвентарь">
    {slotLabels.map((label, index) => {
      const strip = roll?.strips[index]
      const locked = !roll || index < roll.stopped
      const item = strip ? strip.at(-1) : build?.[index]
      return <div className="slot" data-dismissed={dismissed === index} onPointerLeave={() => setDismissed(null)} key={`${roll?.key ?? 'held'}-${index}`}>
        <span className="slot-label"><span>0{index + 1}</span>{label}</span>
        {strip && !locked && roll ? <div className="slot-art slot-spinning" aria-label={`Выбираем предмет · ${label}`}>
          <ReelTrack className="item-strip" start="translateY(0%)" end={`translateY(-${(strip.length - 1) * 100}%)`} duration={roll.durations[index]} onFinish={() => onFinish(roll.key, index)}>
            {strip.map((candidate, stripIndex) => <div key={stripIndex} data-reel-item={candidate.id}><Art src={candidate.image} eager /></div>)}
          </ReelTrack>
        </div> : item ? <>
          <button type="button" className={`slot-art slot-filled ${roll ? 'slot-lock' : ''}`}
            data-item={item.id} aria-label={`${displayItem(item)}, ${gold(item.cost)} золота`}
            aria-expanded={detail === index} onClick={() => { setDismissed(detail === index ? index : null); setDetail(detail === index ? null : index) }}>
            <Art src={item.image} eager /><span className="item-price">{gold(item.cost)}</span>
          </button>
          <span className="slot-name">{displayItem(item)}</span>
          <div className={`item-popover ${detail === index ? 'item-popover-open' : ''}`}>
            <ItemDetails item={item} close={() => { setDetail(null); setDismissed(index) }} />
          </div>
        </> : <div className="slot-art slot-empty"><Icon name={index === 0 ? 'arrow' : index < 3 ? 'sword' : index === 3 ? 'flame' : 'dice'} /></div>}
      </div>
    })}
  </div>
}
