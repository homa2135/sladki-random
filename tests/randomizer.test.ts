import assert from 'node:assert/strict'
import { test } from 'node:test'
import { heroes, items, itemPools, packResult, pick, randomIndex, roles, rollBuild, totalCost, unpackResult } from '../src/model.ts'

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

test('10,000 builds respect all six slots, price bounds and item availability', () => {
  for (let sample = 0; sample < 10_000; sample++) {
    const build = rollBuild()
    assert.equal(build.length, 6)
    assert.equal(new Set(build.map(item => item.id)).size, 6)
    assert.equal(build.filter(item => item.categories.includes('boots')).length, 1)
    assert.ok(build[0].categories.includes('boots'))
    assert.ok(build.slice(1, 3).every(item => item.categories.includes('damage')))
    assert.ok(build[3].categories.includes('farm'))
    assert.ok(build.slice(4).every(item => item.cost >= 2000 && item.cost <= 6000))
    assert.ok(build.every(item => item.available && !item.key.startsWith('recipe_')))
    assert.equal(totalCost(build), build[0].cost + build[1].cost + build[2].cost + build[3].cost + build[4].cost + build[5].cost)
  }
  const rejected = ['ward_observer', 'tango', 'vampire_fangs', 'aegis', 'necronomicon', 'wraith_pact', 'trident']
  assert.ok(rejected.every(key => !items.some(item => item.key === key)))
})

test('overlapping pools backtrack and invalid pools produce an error', () => {
  const [boot] = itemPools[0]
  const [damage1, damage2] = itemPools[1]
  const [farm] = itemPools[3]
  const [wild1, wild2] = itemPools[4].filter(item => item.id !== farm.id && item.id !== damage1.id && item.id !== damage2.id)
  const pools = [[boot], [damage1, damage2], [damage1], [farm], [wild1], [wild2]]
  assert.deepEqual(rollBuild(pools, length => length - 1), [boot, damage2, damage1, farm, wild1, wild2])
  assert.throws(() => rollBuild([[boot], ...pools.slice(1, 5), [wild1]]), /не хватает/)
})

test('history stores the chosen IDs, total and date and restores the same result', () => {
  const result = { hero: heroes[0], role: roles[2], build: rollBuild(), date: 1_800_000_000_000 }
  const packed = packResult(result)
  assert.equal(packed.cost, totalCost(result.build))
  assert.deepEqual(unpackResult(packed), result)
  assert.equal(unpackResult({ ...packed, hero: -1 }), null)
})

test('item details have resolved stats and use current category rules', () => {
  const gleipnir = items.find(item => item.key === 'gungir')!
  assert.match(gleipnir.description, /радиусом 400/)
  assert.match(gleipnir.description, /Длительность: 2/)
  assert.ok(!gleipnir.categories.includes('farm'))
  assert.ok(!itemPools[1].some(item => item.key === 'skypiercer'))
  assert.ok(items.every(item => item.stats.every(stat => !stat.includes('{value}'))))
})
