import { randomBytes, randomInt, createHash, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, renameSync, existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { heroes, roles, pick, rollBuild } from '../../src/model.ts'
import { debuffs, type Room, type Member, type Kind } from '../../shared/party.ts'

export const secret = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export function code(size: number) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: size }, () => alphabet[randomInt(alphabet.length)]).join('')
}
export function member(nickname: string): Member {
  return {
    id: randomUUID(),
    nickname,
    ready: false,
    web: false,
    client: false,
    armed: false,
    consent: false,
    minInterval: 5,
    nextSend: 0,
    nextReceive: 0,
    hero: 0,
    role: 0,
    build: [],
  }
}
export function newRoom(key: string, name: string, owner: Member): Room {
  return {
    id: randomUUID(),
    code: key,
    name,
    host: owner.id,
    members: [owner],
    uniqueHeroes: true,
    uniqueRoles: true,
    cooldown: debuffs.charge.cooldownSeconds,
    round: null,
    reset: null,
    history: [],
    created: Date.now(),
  }
}
export function startRound(r: Room, actor: Member, kind: Kind, scope: 'self' | 'party') {
  if (r.members.length < 2 || !r.members.every((p) => p.ready && (p.web || p.client)))
    throw Error('Оба участника должны быть на связи и готовы.')
  if (scope === 'party' && r.host !== actor.id) throw Error('Совместный выбор запускает создатель.')
  if (r.round && Date.now() < r.round.start + r.round.duration) throw Error('Дождитесь окончания раунда.')
  const targets = scope === 'self' ? [actor] : r.members
  const rest = r.members.filter((p) => !targets.includes(p))
  const usedHeroes = new Set(rest.map((p) => p.hero)),
    usedRoles = new Set(rest.map((p) => p.role))
  const results = targets.map((p) => {
    const next = { hero: p.hero, role: p.role, build: p.build }
    if (kind === 'hero' || kind === 'all') {
      next.hero = pick(heroes.filter((h) => !r.uniqueHeroes || !usedHeroes.has(h.id))).id
      usedHeroes.add(next.hero)
    }
    if (kind === 'role' || kind === 'all') {
      next.role = pick(roles.filter((role) => !r.uniqueRoles || !usedRoles.has(role.id))).id
      usedRoles.add(next.role)
    }
    if (kind === 'build' || kind === 'all') next.build = rollBuild().map((i) => i.id)
    return next
  })
  targets.forEach((p, i) => Object.assign(p, results[i]))
  r.reset = null
  r.round = {
    id: randomUUID(),
    kind,
    targets: targets.map((p) => p.id),
    start: Date.now() + 350,
    duration: 2600,
    seed: randomInt(1_000_000),
  }
}
export type Entry = {
  state: Room
  credentials: Record<string, { web: string; desk: string }>
  touched: number
}
export class Store {
  entries = new Map<string, Entry>()
  path?: string
  constructor(path?: string) {
    this.path = path
    if (!path || !existsSync(path)) return
    const saved: Entry[] = JSON.parse(readFileSync(path, 'utf8'))
    for (const e of saved) {
      if (Date.now() - e.touched > 86400000) continue
      e.state.members.forEach((p) => Object.assign(p, { web: false, client: false, armed: false }))
      e.state.history
        .filter((h) => h.status === 'accepted' || h.status === 'received')
        .forEach((h) => Object.assign(h, { status: 'rejected', reason: 'Сервер перезапущен' }))
      this.entries.set(e.state.code, e)
    }
  }
  save() {
    if (!this.path) return
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    writeFileSync(this.path + '.tmp', JSON.stringify([...this.entries.values()]), { mode: 0o600 })
    renameSync(this.path + '.tmp', this.path)
  }
}
