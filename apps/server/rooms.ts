import { randomBytes, randomInt, createHash, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, renameSync, existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { heroes, roles, pick, rollBuild } from '../../src/model.ts'
import { debuffs, roomState, type Room, type Member, type Kind } from '../../shared/party.ts'

export const secret = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export function code(size: number) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: size }, () => alphabet[randomInt(alphabet.length)]).join('')
}

export function member(nickname: string): Member {
  return {
    id: randomUUID(), nickname, ready: false, web: false, client: false,
    armed: false, consent: false, minInterval: 5, nextSend: 0, nextReceive: 0,
    hero: 0, role: 0, build: [],
  }
}

export function newRoom(key: string, name: string, owner: Member): Room {
  return {
    id: randomUUID(), code: key, name, host: owner.id, members: [owner],
    uniqueHeroes: true, uniqueRoles: true, cooldown: debuffs.charge.cooldownSeconds,
    round: null, reset: null, history: [], created: Date.now(), revision: 1,
  }
}

export function startRound(r: Room, actor: Member, kind: Kind, scope: 'self' | 'party') {
  if (r.members.length < 2 || !r.members.every((p) => p.ready && p.web))
    throw Error('Оба участника должны открыть сайт и подтвердить готовность.')
  if (scope === 'party' && r.host !== actor.id) throw Error('Совместный выбор запускает создатель.')
  if (r.round && Date.now() < r.round.start + r.round.duration) throw Error('Дождитесь окончания раунда.')
  const targets = scope === 'self' ? [actor] : r.members
  const rest = r.members.filter((p) => !targets.includes(p))
  const usedHeroes = new Set(rest.map((p) => p.hero))
  const usedRoles = new Set(rest.map((p) => p.role))
  const results = targets.map((p) => {
    const next = { hero: p.hero, role: p.role, build: p.build }
    if (kind === 'hero' || kind === 'all') {
      const pool = heroes.filter((h) => !r.uniqueHeroes || !usedHeroes.has(h.id))
      next.hero = pick(pool).id
      usedHeroes.add(next.hero)
    }
    if (kind === 'role' || kind === 'all') {
      const pool = roles.filter((role) => !r.uniqueRoles || !usedRoles.has(role.id))
      next.role = pick(pool).id
      usedRoles.add(next.role)
    }
    if (kind === 'build' || kind === 'all') next.build = rollBuild().map((item) => item.id)
    return next
  })
  targets.forEach((p, index) => Object.assign(p, results[index]))
  r.reset = null
  r.round = {
    id: randomUUID(), kind, targets: targets.map((p) => p.id),
    start: Date.now() + 350, duration: 2600, seed: randomInt(1_000_000),
  }
}

export type Entry = {
  state: Room
  credentials: Record<string, { web: string; desk: string }>
  touched: number
}

/** Small atomic JSON store with debounced presence writes and immediate critical saves. */
export class Store {
  entries = new Map<string, Entry>()
  path?: string
  private dirty = false
  private timer?: ReturnType<typeof setTimeout>

  constructor(path?: string) {
    this.path = path
    if (!path || !existsSync(path)) return
    try {
      const saved: unknown = JSON.parse(readFileSync(path, 'utf8'))
      if (!Array.isArray(saved)) throw Error('Store root must be an array')
      for (const value of saved) {
        if (!value || typeof value !== 'object') throw Error('Invalid room entry')
        const raw = value as Partial<Entry>
        const state = roomState.parse(raw.state)
        if (!raw.credentials || typeof raw.credentials !== 'object') throw Error('Missing credentials')
        const credentials: Entry['credentials'] = {}
        for (const person of state.members) {
          const pair = raw.credentials[person.id]
          if (!pair || !['web', 'desk'].every((key) => {
            const hash = pair[key as 'web' | 'desk']
            return hash === '' || /^[a-f0-9]{64}$/.test(hash)
          })) throw Error('Invalid room credentials')
          credentials[person.id] = { web: pair.web, desk: pair.desk }
        }
        const touched = Number.isFinite(raw.touched) ? Number(raw.touched) : state.created
        if (Date.now() - touched > 86_400_000) continue
        state.members.forEach((person) => Object.assign(person, { web: false, client: false, armed: false }))
        state.history
          .filter((h) => h.status === 'accepted' || h.status === 'received')
          .forEach((h) => Object.assign(h, { status: 'rejected' as const, reason: 'Сервер перезапущен', updated: Date.now() }))
        this.entries.set(state.code, { state, credentials, touched })
      }
    } catch (error) {
      const backup = `${path}.corrupt-${Date.now()}`
      renameSync(path, backup)
      console.error(`Party store was invalid; original preserved at ${backup}`, error)
    }
  }

  save(immediate = false) {
    if (!this.path) return
    this.dirty = true
    if (immediate) this.flush()
    else if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = undefined
        try { this.flush() } catch (error) {
          console.error('Could not persist party store; retrying', error)
          this.save()
        }
      }, 250)
      this.timer.unref()
    }
  }

  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    if (!this.path || !this.dirty) return
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    writeFileSync(`${this.path}.tmp`, JSON.stringify([...this.entries.values()]), { mode: 0o600 })
    renameSync(`${this.path}.tmp`, this.path)
    this.dirty = false
  }

  close() { this.flush() }
}
