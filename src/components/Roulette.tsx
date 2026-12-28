import { localStat, missingDescriptions } from '../data/ru'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animate } from 'motion/mini'
import { displayItem, gold, slotLabels, type Item, type Role } from '../model'
import { Icon } from './Icon'
import { Art } from './Art'

export type RoleRoll = { strip: Role[]; duration: number; key: number }
export type ItemRoll = { winner: Item[]; strips: Item[][]; durations: number[]; stopped: number; key: number }
const easing: [number, number, number, number] = [.3, .04, .35, 1]

function ReelTrack({ className, start, end, duration, onFinish, children }: {
  className: string; start: string; end: string; duration: number; onFinish: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const finish = useRef(onFinish)
  finish.current = onFinish
  useLayoutEffect(() => {
    if (!ref.current) return
    const node = ref.current
    let done = false
    const complete = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      finish.current()
    }
    const timer = window.setTimeout(complete, duration + 180)
    let animation: ReturnType<typeof animate> | undefined
    try {
      const offset = (card: Element | null) => {
        const el = card as HTMLElement
        return `translateX(-${el.offsetLeft + el.offsetWidth / 2}px)`
      }
      const frames = className === 'role-strip'
        ? [offset(node.firstElementChild), offset(node.lastElementChild)] : [start,end]
      animation = animate(node, { transform: frames }, { duration: duration / 1000, ease: easing })
      void animation.finished.then(complete,complete)
    } catch { complete() }
    return () => {
      done = true
      clearTimeout(timer)
      animation?.stop()
    }
  }, [start, end, duration])
  return <div ref={ref} className={className} style={{ transform: start }}>{children}</div>
}

export function RoleRoulette({ role, roll, onFinish }: { role: Role | null; roll: RoleRoll | null; onFinish: (key: number) => void }) {
  if (roll) {
    return <div className="role-window" aria-label="Рулетка ролей">
      <ReelTrack key={roll.key} className="role-strip" start="none" end="none" duration={roll.duration} onFinish={() => onFinish(roll.key)}>
        {roll.strip.map((candidate, index) => <div className="role-card" key={index} data-position={candidate.id}>
          <div><span>0{candidate.id}</span><Icon name={candidate.icon} /></div><strong>{candidate.name}</strong><small>{candidate.short}</small>
        </div>)}
      </ReelTrack>
      <span className="role-indicator" />
    </div>
  }
  if (!role) return <div className="role-pending">
    <div className="role-symbol"><Icon name="target" /></div>
    <div><span>Игровая позиция</span><strong>Ещё не выбрана</strong></div>
  </div>
  return <div className="role-result" data-position={role.id} data-testid="role-result">
    <div className="role-symbol"><Icon name={role.icon} /></div>
    <div><span>Позиция {role.id}</span><strong>{role.name}</strong></div>
  </div>
}

export function ItemDetails({ item, close }: { item: Item; close: () => void }) {
  const description = item.description || missingDescriptions[item.key]
  return <div className="item-details">
    <div className="item-details-head">
      <Art src={item.image} eager /><div><strong>{displayItem(item)}</strong>{item.ru !== item.name && <span>{item.name}</span>}</div>
      <button className="icon-button" aria-label="Закрыть подсказку" onClick={close}><Icon name="close" /></button>
    </div>
    <div className="item-details-meta"><span>{item.categories.map(category => ({ boots: 'Ботинки', damage: 'Урон', farm: 'Фарм', utility: 'Универсальный' })[category]).join(' / ') || 'Случайный предмет'}</span><span className="gold"><Icon name="coin" />{gold(item.cost)}</span></div>
    {!!item.stats.length && <ul>{item.stats.map((stat, index) => <li key={index}>{localStat(stat)}</li>)}</ul>}
    {description ? <p>{description}</p> : item.abilities.map((ability, index) => <p key={index}>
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
      const close = () => { setDetail(null); setDismissed(index) }
      return <div className="slot" data-dismissed={dismissed === index}
        onPointerLeave={() => setDismissed(null)} onKeyDown={event => {
          if (event.key === 'Escape' && detail === index) {
            event.currentTarget.querySelector('button')?.focus()
            close()
          }
        }} key={index}>
        {strip && !locked && roll ? <div className="slot-face slot-spinning" aria-label={`Выбираем предмет · ${label}`}>
          <div className="slot-art">
            <ReelTrack className="item-strip" start="translateY(0%)" end={`translateY(-${(strip.length - 1) * 100}%)`}
              duration={roll.durations[index]} onFinish={() => onFinish(roll.key, index)}>
              {strip.map((candidate, stripIndex) => <div key={stripIndex} data-reel-item={candidate.id}><Art src={candidate.image} eager /></div>)}
            </ReelTrack>
          </div>
          <div className="slot-information"><span className="slot-name">{label}</span></div>
        </div> : item ? <>
          <button type="button" className={`slot-face slot-filled ${roll ? 'slot-lock' : ''}`}
            data-item={item.id} aria-label={`${displayItem(item)}, ${gold(item.cost)} золота`}
            aria-expanded={detail === index} onClick={() => {
              if (detail === index) close()
              else { setDismissed(null); setDetail(index) }
            }}>
            <span className="slot-art"><Art src={item.image} eager /></span>
            <span className="slot-information">
              <strong className="slot-name">{displayItem(item)}</strong>
              <span className="item-price"><Icon name="coin" />{gold(item.cost)}</span>
            </span>
          </button>
          <div className={`item-popover ${detail === index ? 'item-popover-open' : ''}`}>
            <ItemDetails item={item} close={close} />
          </div>
        </> : <div className="slot-face slot-empty">
          <div className="slot-art"><Icon name={index === 0 ? 'arrow' : index < 3 ? 'sword' : index === 3 ? 'flame' : 'dice'} /></div>
          <div className="slot-information"><span className="slot-name">{label}</span></div>
        </div>}
      </div>
    })}
  </div>
}
