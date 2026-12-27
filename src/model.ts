import gameData from './data/game.json' with { type: 'json' }

export type Attribute = 'str' | 'agi' | 'int' | 'all'
export type ItemCategory = 'boots' | 'damage' | 'farm' | 'utility'
export type Hero = {
  id: number
  key: string
  name: string
  attribute: Attribute
  image: string
  portrait?: string
  large: string
  aliases: string[]
}
export type Item = {
  id: number
  key: string
  name: string
  ru: string
  image: string
  cost: number
  categories: ItemCategory[]
  available: boolean
  eligible: boolean
  consumable: boolean
  component: boolean
  randomSlot: boolean
  patch: string
  upgradeFrom: string[]
  effectGroups: string[]
  incompatible: string[]
  description: string
  stats: string[]
  abilities: { type: string; name: string; description: string }[]
}

export const heroes = gameData.heroes as Hero[]
export const items = gameData.items as Item[]
export const patch = gameData.patch
export const attributes = {
  str: { name: 'Сила', color: '#e65e52' },
  agi: { name: 'Ловкость', color: '#89ae62' },
  int: { name: 'Интеллект', color: '#71a7d2' },
  all: { name: 'Универсальные', color: '#c4a878' },
} satisfies Record<Attribute, {name: string; color: string}>

export const roles = [
  { id: 1, name: 'Керри', short: 'Лёгкая линия', icon: 'sword' },
  { id: 2, name: 'Мид', short: 'Центральная линия', icon: 'target' },
  { id: 3, name: 'Оффлейн', short: 'Сложная линия', icon: 'shield' },
  { id: 4, name: 'Частичная поддержка', short: 'Поддержка', icon: 'bolt' },
  { id: 5, name: 'Полная поддержка', short: 'Поддержка', icon: 'cross' },
] as const
export type Role = typeof roles[number]

export const slotLabels = ['Ботинки', 'Урон', 'Урон', 'Фарм', 'Рандом', 'Рандом']
const byId = new Map(items.map(item => [item.id, item]))
const conflicts = new Map(items.map(item => [item.id, new Set(item.incompatible)]))
const categoriesBySlot = ['boots', 'damage', 'damage', 'farm', 'random', 'random'] as const

function eligible(item: Item): boolean {
  const known = byId.get(item?.id)
  return !!known && known.key === item.key && item.cost === known.cost && Number.isSafeInteger(item.cost)
    && item.cost > 0 && known.available && known.eligible && !known.consumable && !known.component
    && item.available && item.eligible && !item.consumable && !item.component
    && known.patch === patch && item.patch === patch
}

export const itemPools = categoriesBySlot.map(category => items.filter(item => {
  if (!eligible(item)) return false
  if (item.categories.includes('boots')) return category === 'boots'
  if (category === 'random') return item.randomSlot && item.cost >= 2000 && item.cost <= 6000
  return item.categories.includes(category)
}))
const allowedIds = itemPools.map(pool => new Set(pool.map(item => item.id)))

function compatibleKnown(a: Item, b: Item): boolean {
  return a.id !== b.id && !conflicts.get(a.id)!.has(b.key) && !conflicts.get(b.id)!.has(a.key)
}

export function areItemsCompatible(a: Item, b: Item): boolean {
  return eligible(a) && eligible(b) && compatibleKnown(a, b)
}

export function validateBuild(build: readonly Item[], expectedCost?: number): boolean {
  if (build.length !== 6) return false
  let cost = 0
  for (let slot = 0; slot < build.length; slot++) {
    const item = build[slot]
    if (!eligible(item) || !allowedIds[slot].has(item.id)) return false
    for (let previous = 0; previous < slot; previous++) {
      if (!compatibleKnown(build[previous], item)) return false
    }
    cost += item.cost
  }
  return Number.isSafeInteger(cost) && (expectedCost === undefined || cost === expectedCost)
}

const uint32Range = 2 ** 32
export type RandomIndex = (length: number) => number

export function randomIndex(length: number): number {
  if (!Number.isSafeInteger(length) || length < 1 || length > uint32Range) {
    throw new RangeError('Размер пула должен быть положительным целым числом')
  }

  const limit = uint32Range - uint32Range % length
  const buffer = new Uint32Array(1)
  do {
    globalThis.crypto.getRandomValues(buffer)
  } while (buffer[0] >= limit)
  return buffer[0] % length
}

export function pick<T>(pool: readonly T[], index: RandomIndex = randomIndex): T {
  return pool[index(pool.length)]
}

// Each upgrade line shares a budget within a slot. Farm is the scarcest
// primary category. Secondary draws stay possible but carry less weight.
function family(key: string) {
  if (key.startsWith('dagon')) return 'dagon'
  if (key.endsWith('_blink')) return 'blink'
  if (key === 'starforge') return 'meteor_hammer'
  if (key === 'mjollnir') return 'maelstrom'
  return key
}
const weights = itemPools.map((pool, slot) => new Map(pool.map(item => {
  const size = pool.filter(other => family(other.key) === family(item.key)).length
  const farm = item.categories.includes('farm')
  const budget = farm && slot !== 3 ? 5 : slot >= 4 && item.categories.includes('damage') ? 15 : 60
  return [item.id, Math.round(12 * budget / size)]
})))

function draw(pool: Item[], slot: number, index: RandomIndex) {
  const weight = weights[slot]
  let ticket = index(pool.reduce((sum, item) => sum + weight.get(item.id)!, 0))
  return pool.findIndex(item => (ticket -= weight.get(item.id)!) < 0)
}

export function rollBuild(pools = itemPools, index: RandomIndex = randomIndex, previous: readonly Item[] = []): Item[] {
  if (pools.length !== 6) throw new Error('В данных должно быть шесть пулов предметов.')
  const candidates = pools === itemPools ? itemPools : pools.map((pool, slot) =>
    pool.filter(item => eligible(item) && allowedIds[slot].has(item.id)).map(item => byId.get(item.id)!))
  const result: Item[] = []
  let attempts = 0
  const maxAttempts = 4096

  const excluded = new Set(previous.map(item => item.id))
  function fill(slot: number, repeats: number): boolean {
    if (slot === 6) return validateBuild(result)
    const remaining = candidates[slot].filter(item => (repeats || !excluded.has(item.id)) && result.every(other => compatibleKnown(other, item)))
    while (remaining.length && attempts < maxAttempts) {
      // Draw without replacement. A dead end tries another candidate at this slot.
      const position = draw(remaining, slot, index)
      result.push(remaining[position])
      remaining[position] = remaining[remaining.length - 1]
      remaining.pop()
      attempts++
      if (fill(slot + 1, repeats - Number(excluded.has(result[slot].id)))) return true
      result.pop()
    }
    return false
  }

  for (let repeats = 0; repeats <= Math.min(5, excluded.size); repeats++) {
    attempts = 0
    if (fill(0, repeats)) return result
  }
  throw new Error('Не удалось подобрать шесть совместимых предметов. Проверьте игровые данные.')
}

export type Result = { hero: Hero; role: Role; build: Item[]; date: number }
export type HistoryEntry = { hero: number; role: number; items: number[]; date: number; cost: number }
export const gold = (amount: number) => new Intl.NumberFormat('ru-RU').format(amount)
export const totalCost = (items: Item[]) => items.reduce((total, item) => total + item.cost, 0)
export const displayItem = (item: Item) => item.ru || item.name

export function packResult(result: Result): HistoryEntry {
  return { hero: result.hero.id, role: result.role.id, items: result.build.map(item => item.id),
    date: result.date, cost: totalCost(result.build) }
}

export function unpackResult(entry: HistoryEntry): Result | null {
  if (!entry || !Array.isArray(entry.items) || entry.items.length !== 6 || !Number.isFinite(new Date(entry.date).getTime()) || !Number.isSafeInteger(entry.date) || entry.date < 0) return null
  const hero = heroes.find(candidate => candidate.id === entry.hero)
  const role = roles.find(candidate => candidate.id === entry.role)
  const build = entry.items.map(id => byId.get(id))
  if (!hero || !role || !validateBuild(build as Item[], entry.cost) || !Number.isSafeInteger(entry.cost)) return null
  return { hero, role, build: build as Item[], date: entry.date }
}

export function resultText(result: Result): string {
  return [
    'СЛАДКИЙ РАНДОМ · DOTA 2',
    result.hero.name,
    `Позиция ${result.role.id} — ${result.role.name}`,
    ...result.build.map((item, index) => `${index + 1}. ${displayItem(item)} — ${gold(item.cost)} золота`),
    `Всего: ${gold(totalCost(result.build))} золота`,
  ].join('\n')
}

export function asset(path: string): string {
  return path.startsWith('https://') ? path : import.meta.env.BASE_URL + path
}
