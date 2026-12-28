import { useEffect, useRef, useState } from 'react'
import { areItemsCompatible, heroes, itemPools, pick, roles, rollBuild, type Hero, type Item, type Result, type Role } from './model'
import { sound, type Settings } from './preferences'
import type { ItemRoll, RoleRoll } from './components/Roulette'

const unlocked = { hero: false, role: false, build: false }
export type Locks = typeof unlocked
type Plan = { hero?: Hero; role?: Role; build?: Item[] }

// Shuffle in cycles so a small pool cannot dominate the visible frames.
function strip<T>(pool: readonly T[], winner: T, count: number) {
  const available = pool.filter(x => x !== winner)
  const frames: T[] = []
  let bag: T[] = []
  while (frames.length < count && available.length) {
    if (!bag.length) bag = [...available]
    const next = pick(bag.length > 1 ? bag.filter(x => x !== frames.at(-1)) : bag)
    bag.splice(bag.indexOf(next), 1)
    frames.push(next)
    if (available.length === 1) break
  }
  return [...frames, winner]
}

export function useSession(settings: Settings, reduced: boolean, onError: (message: string) => void, preview: (hero: Hero) => void) {
  const [hero, setHero] = useState<Hero | null>(null)
  const [role, setRole] = useState<Role | null>(null)
  const [build, setBuild] = useState<Item[] | null>(null)
  const [locks, setLocks] = useState(unlocked)
  const [spinning, setSpinning] = useState(false)
  const [roleRoll, setRoleRoll] = useState<RoleRoll | null>(null)
  const [itemRoll, setItemRoll] = useState<ItemRoll | null>(null)
  const [revision, setRevision] = useState(0)
  const timers = useRef(new Set<number>())
  const pending = useRef<Plan>({})
  const previous = useRef<Plan>({})
  const highlighted = useRef<HTMLElement | null>(null)
  const counter = useRef(0)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const play = (cue: Parameters<typeof sound>[1]) => sound(settingsRef.current, cue)
  const scale = settings.speed === 'fast' ? .48 : 1
  const busy = spinning || !!roleRoll || !!itemRoll

  function clearTimers() {
    timers.current.forEach(id => window.clearTimeout(id))
    timers.current.clear()
    highlighted.current?.classList.remove('hero-tick', 'hero-winner')
    highlighted.current = null
  }
  useEffect(() => clearTimers, [])

  function later(fn: () => void, delay: number) {
    const id = window.setTimeout(() => {
      timers.current.delete(id)
      fn()
    }, delay)
    timers.current.add(id)
  }

  function commit(part: Plan) {
    Object.assign(previous.current, part)
    if (part.hero) {
      setHero(part.hero)
      setSpinning(false)
      if (!document.querySelector('.hero-file')) window.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (part.role) { setRole(part.role); setRoleRoll(null) }
    if (part.build) { setBuild(part.build); setItemRoll(null) }
    for (const key of Object.keys(part) as (keyof Plan)[]) delete pending.current[key]
    if (!Object.keys(pending.current).length) {
      clearTimers()
      setRevision(value => value + 1)
      play('finish')
    }
  }

  function skip() {
    if (Object.keys(pending.current).length) commit({ ...pending.current })
  }
  useEffect(() => {
    const settle = () => { if (document.hidden) skip() }
    document.addEventListener('visibilitychange', settle)
    if (reduced) skip()
    return () => document.removeEventListener('visibilitychange', settle)
  }, [reduced])

  function reels(plan: Plan) {
    if (plan.role) {
      const duration = 3000 * scale
      setRoleRoll({ strip: strip(roles, plan.role, scale < 1 ? 8 : 15), duration, key: ++counter.current })
      for (const fraction of [.09,.16,.22,.28,.34,.4,.48,.58,.72,.88]) later(() => play('tick'), duration * fraction)
    }
    if (plan.build) {
      const winner = plan.build
      const durations = winner.map((_, slot) => (1800 + 400 * slot) * scale)
      const strips = winner.map((item, slot) => strip(itemPools[slot].filter(candidate =>
        winner.every((other, position) => position === slot || areItemsCompatible(candidate, other))), item, Math.round((9 + slot * 1.6) * (scale < 1 ? .6 : 1))))
      setItemRoll({ winner, strips, durations, stopped: 0, key: ++counter.current })
      if (!plan.role) for (let i=1;i<12;i++) later(() => play('tick'), (70*i + i*i*6)*scale)
    }
  }

  function start(kind: 'hero'|'role'|'build'|'all', manual?: Hero) {
    const active = pending.current
    if (active.hero || (kind === 'all' && (active.role || active.build))) return
    const wants = (key: keyof Plan) => (kind === key || kind === 'all') && !locks[key] && !active[key]
    const last = settings.protect ? previous.current : {}
    const plan: Plan = {}
    try {
      if (wants('hero')) plan.hero = manual ?? pick(heroes.filter(x => x !== last.hero))
      if (wants('role')) plan.role = pick(roles.filter(x => x !== last.role))
      if (wants('build')) plan.build = rollBuild(itemPools, undefined, last.build)
    } catch {
      onError('Не удалось собрать совместимый билд.')
      return
    }
    if (!Object.keys(plan).length) return
    Object.assign(active, plan)
    if (manual) setLocks({ ...unlocked, hero:true })
    if (reduced) return skip()
    play('start')
    const winner = plan.hero
    if (!winner || hero) {
      if (winner) commit({ hero:winner })
      reels(plan)
      return
    }
    setSpinning(true)
    const visible = new Set([...document.querySelectorAll<HTMLElement>('[data-hero]')].filter(el => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.bottom < innerHeight - 60
    }).map(el => Number(el.dataset.hero)))
    // A mobile viewport may contain only part of the roster. Keep the
    // highlighted hero visible in the preview without scrolling the page.
    const candidates = heroes.filter(h => visible.has(h.id))
    const steps = scale < 1 ? 8 : 14
    const frames = manual ? [winner] : strip(candidates.length >= 4 ? candidates : heroes,winner,steps)
    let time = 0
    frames.forEach((candidate,i) => {
      const final = candidate === winner
      time += manual ? 0 : (110 + 270 * (i / steps) ** 3) * scale * 14 / steps
      later(() => {
        highlighted.current?.classList.remove('hero-tick','hero-winner')
        const card = document.querySelector<HTMLElement>(`[data-hero="${candidate.id}"]`)
        highlighted.current = card
        card?.classList.add(final ? 'hero-winner' : 'hero-tick')
        preview(candidate)
        play(final ? 'lock' : 'tick')
      }, time)
    })
    later(() => {
      commit({hero:winner})
      reels(plan)
    }, time + (manual ? 370 : 790 * scale))
  }

  function finishRole(key: number) {
    if (!pending.current.role || roleRoll?.key !== key) return
    play('lock')
    commit({role:pending.current.role})
  }
  function finishItem(key: number, slot: number) {
    if (!pending.current.build || itemRoll?.key !== key) return
    if (slot === 5) commit({build:pending.current.build})
    else {
      play('lock')
      setItemRoll(current => current && { ...current, stopped: Math.max(current.stopped, slot + 1) })
    }
  }

  function reset() {
    clearTimers()
    pending.current = {}
    setLocks(unlocked)
    setHero(null)
    setRole(null)
    setBuild(null)
    setSpinning(false)
    setRoleRoll(null)
    setItemRoll(null)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function restore(result: Result) {
    reset()
    previous.current = { hero:result.hero, role:result.role, build:result.build }
    setHero(result.hero)
    setRole(result.role)
    setBuild(result.build)
  }
  return { hero, role, build, spinning, roleRoll, itemRoll, revision, busy, skip, locks,
    toggle:(key:keyof Locks) => setLocks(old => ({...old,[key]:!old[key]})),
    newHero:(manual?:Hero) => start('hero',manual), newRole:()=>start('role'), newBuild:()=>start('build'),
    all:()=>start('all'), finishRole, finishItem, reset, restore }
}
