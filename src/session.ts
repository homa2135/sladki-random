import { useEffect, useRef, useState } from 'react'
import { areItemsCompatible, heroes, itemPools, pick, roles, rollBuild, validateBuild, type Hero, type Item, type Result, type Role } from './model'
import { sound, type Settings } from './preferences'
import type { ItemRoll, RoleRoll } from './components/Roulette'

const localReelPools = itemPools.map(pool => pool.filter(item => !item.image.startsWith("https://")))

export function useSession(settings: Settings, reduced: boolean, onError: (message: string) => void) {
  const [hero, setHero] = useState<Hero | null>(null)
  const [role, setRole] = useState<Role | null>(null)
  const [build, setBuild] = useState<Item[] | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [roleRoll, setRoleRoll] = useState<RoleRoll | null>(null)
  const [itemRoll, setItemRoll] = useState<ItemRoll | null>(null)
  const [revision, setRevision] = useState(0)
  const timers = useRef(new Set<number>())
  const active = useRef({ hero: false, role: false, build: false })
  const highlighted = useRef<HTMLElement | null>(null)
  const counter = useRef(0)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  function clearTimers() {
    timers.current.forEach(id => window.clearTimeout(id))
    timers.current.clear()
    active.current = { hero: false, role: false, build: false }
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

  const timeScale = reduced ? .09 : settings.speed === 'fast' ? .48 : 1
  const play = (cue: Parameters<typeof sound>[1]) => sound(settingsRef.current, cue)
  const bump = () => setRevision(value => value + 1)

  function newHero() {
    if (active.current.hero) return
    const winner = pick(heroes)
    active.current.hero = true
    setSpinning(true)
    play('start')

    const steps = reduced ? 3 : 32
    let time = 0

    function illuminate(candidate: Hero, final: boolean) {
      highlighted.current?.classList.remove('hero-tick', 'hero-winner')
      const card = document.querySelector<HTMLElement>(`[data-hero="${candidate.id}"]`)
      highlighted.current = card
      card?.classList.add(final ? 'hero-winner' : 'hero-tick')
      if (final && card) {
        const bounds = card.getBoundingClientRect()
        if (bounds.top < 80 || bounds.bottom > innerHeight - 80) {
          card.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' })
        }
      }
      play(final ? 'lock' : 'tick')
    }

    for (let step = 0; step < steps; step++) {
      const ending = step === steps - 1
      const candidate = ending ? winner : pick(heroes)
      time += (34 + 346 * (step / (steps - 1)) ** 3) * timeScale
      later(() => illuminate(candidate, ending), time)
    }
    later(() => {
      active.current.hero = false
      setHero(winner)
      setSpinning(false)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }, time + (reduced ? 95 : 620 * timeScale))
  }

  function newRole() {
    if (active.current.role) return
    const winner = pick(roles)
    const duration = Math.max(130, 3000 * timeScale)
    const strip = [...Array.from({ length: reduced ? 4 : 27 }, () => pick(roles)), winner]
    active.current.role = true
    setRoleRoll({ strip, duration, key: ++counter.current })
    play('start')
    for (const fraction of [.09, .16, .26, .4, .58, .77, .91]) later(() => play('tick'), duration * fraction)
  }

  function finishRole(key: number) {
    if (!active.current.role || roleRoll?.key !== key) return
    active.current.role = false
    setRole(roleRoll.strip[roleRoll.strip.length - 1])
    setRoleRoll(null)
    bump()
    play('lock')
  }

  function newBuild() {
    if (active.current.build) return
    const winner = rollBuild()
    const durations = winner.map((_, slot) => Math.max(170, (2260 + 520 * slot) * timeScale))
    const strips = winner.map((item, slot) => {
      const pool = localReelPools[slot].filter(candidate => winner.every((other, position) =>
        position === slot || areItemsCompatible(candidate, other)))
      const frames = Array.from({ length: reduced ? 3 : 16 }, () => pool.length ? pick(pool) : item)
      return [...frames, item]
    })
    active.current.build = true
    setItemRoll({ winner, strips, durations, stopped: 0, key: ++counter.current })
    play('start')
    for (const fraction of [.13, .22, .32, .42, .53, .66, .78]) later(() => play('tick'), durations[0] * fraction)
  }

  function finishItem(key: number, slot: number) {
    if (!active.current.build || itemRoll?.key !== key) return
    play(slot === 5 ? 'finish' : 'lock')
    if (slot < 5) {
      setItemRoll(current => current && { ...current, stopped: Math.max(current.stopped, slot + 1) })
    } else {
      active.current.build = false
      const displayed = itemRoll.strips.map(strip => strip[strip.length - 1])
      setItemRoll(null)
      if (!validateBuild(displayed) || !displayed.every((item, i) => item.id === itemRoll.winner[i].id)) {
        onError('Результат рулетки не прошёл проверку. Попробуйте ещё раз.')
        return
      }
      setBuild(itemRoll.winner)
      bump()
    }
  }

  function reset() {
    clearTimers()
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
    setHero(result.hero)
    setRole(result.role)
    setBuild(result.build)
  }

  return { hero, role, build, spinning, roleRoll, itemRoll, revision, newHero, newRole, newBuild, finishRole, finishItem, reset, restore }
}
