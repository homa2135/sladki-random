import gameData from './data/game.json' with { type: 'json' }

export type Attribute = 'str' | 'agi' | 'int' | 'all'
export type ItemCategory = 'boots' | 'damage' | 'farm'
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
export const itemPools = [
  items.filter(item => item.available && item.categories.includes('boots')),
  items.filter(item => item.available && !item.categories.includes('boots') && item.categories.includes('damage')),
  items.filter(item => item.available && !item.categories.includes('boots') && item.categories.includes('damage')),
  items.filter(item => item.available && !item.categories.includes('boots') && item.categories.includes('farm')),
  items.filter(item => item.available && !item.categories.includes('boots') && item.cost >= 2000 && item.cost <= 6000),
  items.filter(item => item.available && !item.categories.includes('boots') && item.cost >= 2000 && item.cost <= 6000),
]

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

function shuffle<T>(values: readonly T[], index: RandomIndex): T[] {
  const result = values.slice()
  for (let position = result.length - 1; position > 0; position--) {
    const other = index(position + 1)
    const value = result[position]
    result[position] = result[other]
    result[other] = value
  }
  return result
}

export function rollBuild(pools = itemPools, index: RandomIndex = randomIndex): Item[] {
  if (pools.length !== 6) throw new Error('В данных должно быть шесть пулов предметов.')
  const candidates = pools.map(pool => shuffle(pool, index))
  const result: Item[] = []
  const used = new Set<number>()

  function fill(slot: number): boolean {
    if (slot === candidates.length) return true
    for (const item of candidates[slot]) {
      if (used.has(item.id)) continue
      result.push(item)
      used.add(item.id)
      if (fill(slot + 1)) return true
      used.delete(item.id)
      result.pop()
    }
    return false
  }

  if (!fill(0)) throw new Error('В игровых данных не хватает предметов для шести уникальных слотов.')
  return result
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
  if (!entry || !Array.isArray(entry.items) || entry.items.length !== 6 || !Number.isFinite(entry.date)) return null
  const hero = heroes.find(candidate => candidate.id === entry.hero)
  const role = roles.find(candidate => candidate.id === entry.role)
  const build = entry.items.map(id => items.find(candidate => candidate.id === id))
  if (!hero || !role || build.some(item => !item)) return null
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
