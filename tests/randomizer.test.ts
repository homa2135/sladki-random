import assert from 'node:assert/strict'
import { test } from 'node:test'
import reviewed from '../src/data/categories.json' with { type: 'json' }
import { areItemsCompatible, validateBuild, heroes, items, itemPools, packResult, pick, randomIndex, roles, rollBuild, totalCost, unpackResult } from '../src/model.ts'

test('all catalog entries are selectable with their exact uniform index', () => {
  for (const pool of [heroes, roles]) {
    const ids = new Set<number>()
    for (let index = 0; index < pool.length; index++) {
      const result = pick<{ id: number }>(pool, size => {
        assert.equal(size, pool.length)
        return index
      })
      ids.add(result.id)
    }
    assert.equal(ids.size, pool.length)
  }
  assert.throws(() => randomIndex(0), RangeError)
})

test('secure generator rejects the biased remainder of the 32-bit range', (context) => {
  const values = [0xffffffff, 7]
  const mock = context.mock.method(globalThis.crypto, 'getRandomValues', (buffer: Uint32Array) => {
    buffer[0] = values.shift()!
    return buffer
  })
  assert.equal(randomIndex(5), 2)
  assert.equal(mock.mock.callCount(), 2)
})

test('large samples of heroes and roles are consistent with a uniform distribution', () => {
  for (const pool of [heroes, roles]) {
    const expected = 600
    const counts = Array.from({ length: pool.length }, () => 0)
    for (let sample = 0; sample < pool.length * expected; sample++) counts[randomIndex(pool.length)]++
    const chiSquare = counts.reduce((total, count) => total + (count - expected) ** 2 / expected, 0)
    const degrees = pool.length - 1
    assert.ok(chiSquare < degrees + 8 * Math.sqrt(2 * degrees), `chi-square = ${chiSquare}`)
    assert.ok(counts.every(count => count > 0))
  }
})

const catalog = new Map(items.map(item => [item.key, item]))
function gear(key: string) {
  const item = catalog.get(key)
  assert.ok(item, key)
  return item
}
const example = ['travel_boots_2', 'monkey_king_bar', 'silver_edge', 'radiance', 'ultimate_scepter', 'heavens_halberd'].map(gear)

test('100,000 builds meet slot, equipment, price, recipe and effect rules for all 15 pairs', () => {
  const whitelist = new Set(Object.values(reviewed).flat())
  const coverage = itemPools.map(() => new Set<number>())
  for (let sample = 0; sample < 100_000; sample++) {
    const build = rollBuild()
    assert.equal(build.length, 6)
    assert.equal(new Set(build.map(item => item.id)).size, 6)
    assert.equal(build.filter(item => reviewed.boots.includes(item.key)).length, 1)
    assert.ok(reviewed.boots.includes(build[0].key))
    assert.ok(build.slice(1, 3).every(item => reviewed.damage.includes(item.key)))
    assert.ok(reviewed.farm.includes(build[3].key))
    assert.ok(build.slice(4).every(item => item.randomSlot && item.cost >= 2000 && item.cost <= 6000))
    let price = 0
    for (const [slot, item] of build.entries()) {
      assert.ok(whitelist.has(item.key) && item.available && item.eligible)
      assert.ok(!item.component && !item.consumable && !item.key.startsWith('recipe_'))
      coverage[slot].add(item.id)
      price += gear(item.key).cost
      for (let j = 0; j < slot; j++) {
        const previous = build[j]
        assert.ok(!item.upgradeFrom.includes(previous.key) && !previous.upgradeFrom.includes(item.key))
        assert.ok(!item.effectGroups.some(group => previous.effectGroups.includes(group)))
        assert.ok(areItemsCompatible(previous, item))
      }
    }
    assert.equal(totalCost(build), price)
    assert.ok(validateBuild(build, price))
  }
  coverage.forEach((ids, slot) => assert.equal(ids.size, itemPools[slot].length))
})

test('forbidden objects cannot enter any slot, including from old saves or injected pools', () => {
  const rejected = [
    'relic', 'demon_edge', 'mystic_staff', 'reaver', 'eagle', 'ultimate_orb', 'hyperstone', 'platemail',
    'claymore', 'broadsword', 'javelin', 'mithril_hammer', 'ogre_axe', 'blade_of_alacrity', 'staff_of_wizardry',
    'point_booster', 'energy_booster', 'vitality_booster', 'void_stone', 'ring_of_health', 'pers', 'oblivion_staff',
    'soul_booster', 'ultimate_scepter_2', 'aghanims_shard', 'moon_shard', 'refresher_shard', 'cheese', 'aegis',
    'gem', 'dust', 'ward_observer', 'ward_sentry', 'smoke_of_deceit', 'tpscroll', 'flask', 'clarity', 'tango',
    'enchanted_mango', 'vampire_fangs', 'recipe_rapier', 'necronomicon', 'wraith_pact', 'trident', 'angels_demise',
  ]
  for (const key of rejected) {
    assert.ok(!catalog.has(key), key)
    for (let slot = 0; slot < 6; slot++) {
      const bad = example.with(slot, { ...example[slot], key })
      assert.ok(!validateBuild(bad))
      assert.throws(() => rollBuild(bad.map(item => [item])), /совместимых/)
    }
  }
})

test('specific incompatible and allowed pairs are symmetric', () => {
  const forbidden = [
    ['maelstrom', 'mjollnir'], ['orchid', 'bloodthorn'], ['blink', 'swift_blink'], ['swift_blink', 'arcane_blink'],
    ['force_staff', 'hurricane_pike'], ['lesser_crit', 'greater_crit'], ['invis_sword', 'silver_edge'],
    ['diffusal_blade', 'disperser'], ['dagon', 'dagon_5'], ['dagon_2', 'dagon_4'], ['kaya', 'starforge'],
    ['berserkers_sabatons', 'armlet'], ['phase_boots', 'power_treads'], ['radiance', 'radiance'],
    ['caduceus', 'hurricane_pike'], ['ethereal_blade', 'crellas_crozier'], ['aether_lens', 'dagon_3'],
    ['gungir', 'shivas_guard'], ['harpoon', 'abyssal_blade'], ['vladmir', 'ristuls_devotion'],
    ['sange_and_yasha', 'manta'], ['kaya_and_sange', 'yasha_and_kaya'], ['skypiercer', 'sange_and_yasha'],
    ['meteor_hammer', 'yasha_and_kaya'], ['sange', 'yasha'], ['echo_sabre', 'dragon_lance'],
  ]
  const allowed = [
    ['maelstrom', 'gungir'], ['silver_edge', 'lesser_crit'], ['monkey_king_bar', 'greater_crit'],
    ['desolator', 'assault'], ['butterfly', 'radiance'], ['satanic', 'mask_of_madness'],
    ['pipe', 'mage_slayer'], ['skadi', 'diffusal_blade'], ['bfury', 'maelstrom'],
    ['yasha_and_kaya', 'skypiercer'], ['manta', 'kaya_and_sange'], ['harpoon', 'hydras_breath'],
    ['abyssal_blade', 'hurricane_pike'], ['ultimate_scepter', 'blink'],
  ]
  for (const [pairs, expected] of [[forbidden, false], [allowed, true]] as const) {
    for (const [a, b] of pairs) {
      assert.equal(areItemsCompatible(gear(a), gear(b)), expected, a + ' / ' + b)
      assert.equal(areItemsCompatible(gear(b), gear(a)), expected, b + ' / ' + a)
    }
  }
})

test('validator checks every position, boundary prices, totals and distant conflicts', () => {
  assert.ok(validateBuild(example))
  assert.ok(!validateBuild(example.slice(1)))
  assert.ok(!validateBuild(example, totalCost(example) + 1))
  assert.ok(!validateBuild(example.with(1, example[0])))
  assert.ok(!validateBuild(example.with(2, example[1])))
  assert.ok(!validateBuild(example.with(3, gear('blink'))))
  assert.ok(!validateBuild(example.with(0, gear('berserkers_sabatons')).with(5, gear('armlet'))))
  for (const slot of [4, 5]) {
    assert.ok(!validateBuild(example.with(slot, gear('mask_of_madness'))))
    assert.ok(!validateBuild(example.with(slot, gear('bloodthorn'))))
    assert.ok(validateBuild(example.with(slot, gear('kaya'))))
    assert.ok(validateBuild(example.with(slot, gear('starforge'))))
  }
  assert.ok(!validateBuild(example.with(4, { ...example[4], cost: 2222 })))
  assert.ok(!validateBuild(example.with(4, { ...example[4], available: false })))
})

test('backtracks from an upgrade conflict and stops if every branch fails', () => {
  const pools = example.map(item => [item])
  pools[1] = ['orchid', 'witch_blade'].map(gear)
  pools[2] = [gear('bloodthorn')]
  assert.deepEqual(rollBuild(pools, () => 0), example.with(1, gear('witch_blade')).with(2, gear('bloodthorn')))
  pools[1] = [gear('orchid')]
  assert.throws(() => rollBuild(pools), /совместимых/)
})

test('history stores the chosen IDs, total and date and restores the same result', () => {
  const result = { hero: heroes[0], role: roles[2], build: rollBuild(), date: 1_800_000_000_000 }
  const packed = packResult(result)
  assert.equal(packed.cost, totalCost(result.build))
  assert.deepEqual(unpackResult(packed), result)
  assert.equal(unpackResult({ ...packed, hero: -1 }), null)
  assert.equal(unpackResult({ ...packed, cost: packed.cost + 1 }), null)
  assert.equal(unpackResult({ ...packed, items: packed.items.with(5, packed.items[0]) }), null)
})

test('item details have resolved stats and use current category rules', () => {
  const gleipnir = items.find(item => item.key === 'gungir')!
  assert.match(gleipnir.description, /радиусом 400/)
  assert.match(gleipnir.description, /Длительность: 2/)
  assert.ok(!gleipnir.categories.includes('farm'))
  assert.ok(!itemPools[1].some(item => item.key === 'skypiercer'))
  assert.ok(items.every(item => item.stats.every(stat => !stat.includes('{value}'))))
})

test('repeat protection relaxes only required slots and never repeats an entire set', () => {
  const pools = example.map(item => [item])
  assert.throws(()=>rollBuild(pools,undefined,example),/совместимых/)
  pools[0].push(gear('phase_boots'))
  const next = rollBuild(pools,()=>0,example)
  assert.equal(next[0].key,'phase_boots')
  assert.ok(validateBuild(next))
  assert.deepEqual(rollBuild(pools,()=>0),example)
  let previous = example
  for(let i=0;i<2000;i++){
    const build = rollBuild(itemPools,undefined,previous)
    assert.ok(validateBuild(build))
    assert.ok(build.every(item=>!previous.includes(item)))
    previous = build
  }
})

test('old and malformed dates cannot crash the history drawer',()=>{
  const entry=packResult({hero:heroes[0],role:roles[0],build:example,date:1e30})
  assert.equal(unpackResult(entry),null)
})
