import assert from 'node:assert/strict'
import { access, mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const site = process.env.TEST_URL ?? 'http://localhost:3000/'
const screenshotDir = process.env.SCREENSHOT_DIR ?? 'test-results/screenshots'
const systemChrome = '/usr/bin/chromium'
const executablePath = process.env.CHROMIUM_PATH ?? await access(systemChrome).then(() => systemChrome, () => undefined)
const snapshot = JSON.parse(await readFile(new URL('../src/data/game.json', import.meta.url), 'utf8'))
const byItem = new Map(snapshot.items.map(item => [String(item.id), item]))
await mkdir(screenshotDir, { recursive: true })
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] })

async function screenshot(page, file, inMotion = false) {
  await page.screenshot({ path: `${screenshotDir}/${file}.png`, fullPage: true, animations: inMotion ? 'allow' : 'disabled' })
}

async function heading(page, text) {
  await page.getByRole('heading', { name: text, exact: true }).waitFor()
}

async function assertNoOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow')
}

async function assertMatchLayout(page) {
  await assertNoOverflow(page)
  const issues = await page.evaluate(() => {
    const problems = []
    const box = selector => document.querySelector(selector)?.getBoundingClientRect()
    const near = (a, b) => Math.abs(a - b) < 1
    const inside = (inner, outer) => inner && outer &&
      inner.left >= outer.left - 1 && inner.right <= outer.right + 1 &&
      inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1
    const hero = box('.hero-file')
    const portrait = document.querySelector('.hero-still img')
    const portraitBox = portrait?.getBoundingClientRect()
    const role = box('.role-panel')
    const inventory = box('.build-panel')
    const actions = box('.result-actions')
    if (innerWidth === 1366 && innerHeight === 768 && actions.bottom > innerHeight) {
      problems.push('result controls require scrolling on a laptop')
    }
    if (!portrait?.naturalWidth || !portraitBox || portraitBox.width < 100 || portraitBox.height < 100 ||
      !inside(portraitBox, hero) || getComputedStyle(portrait).objectFit !== 'contain') {
      problems.push('hero art is missing or clipped')
    }
    if (!inside(box('.hero-file-name'), hero) || box('.hero-art').bottom > box('.hero-file-name').top + 1 ||
      inventory.top < role.bottom || actions.top < inventory.bottom) {
      problems.push('hero, role, inventory or action blocks overlap')
    }
    if (innerWidth > 880 ? !(near(role.top, hero.top) && role.left >= hero.right) : role.top < hero.bottom) {
      problems.push('main columns are out of position')
    }
    const cells = [...document.querySelectorAll('.slot-filled')]
    if (cells.length !== 6) return [...problems, 'inventory requires exactly six filled slots']
    const tiles = cells.map(cell => cell.getBoundingClientRect())
    for (let index = 0; index < cells.length; index++) {
      const tile = cells[index]
      const rect = tiles[index]
      const art = tile.querySelector('.slot-art')
      const image = art.querySelector('img, .art-fallback')
      const name = tile.querySelector('.slot-name')
      const price = tile.querySelector('.item-price')
      if (!near(rect.width, tiles[0].width) || !near(rect.height, tiles[0].height) ||
        !near(rect.top, tiles[index < 3 ? 0 : 3].top) || !near(rect.left, tiles[index % 3].left)) {
        problems.push(`slot ${index + 1} is outside the 3×2 grid`)
      }
      if (!inside(image?.getBoundingClientRect(), art.getBoundingClientRect()) ||
        (image.tagName === 'IMG' && getComputedStyle(image).objectFit !== 'contain')) {
        problems.push(`slot ${index + 1} image is clipped`)
      }
      if (!inside(price.getBoundingClientRect(), rect) ||
        price.getBoundingClientRect().top < name.getBoundingClientRect().bottom ||
        name.getBoundingClientRect().top < art.getBoundingClientRect().bottom) {
        problems.push(`slot ${index + 1} label, price and image overlap`)
      }
    }
    return problems
  })
  assert.deepEqual(issues, [])
}

async function selectedItems(page) {
  return page.locator('.slot-filled').evaluateAll(nodes => nodes.map(node => node.dataset.item))
}

async function startHero(page) {
  await page.getByRole('button', { name: 'Зарандомить героя', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Выбираем героя…' }).isDisabled(), true)
  assert.equal(await page.locator('.portrait').count(), snapshot.heroes.length)
}

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(site)
  await heading(page, 'Сладкий рандом')
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('.portrait').count(), snapshot.heroes.length)
  assert.equal(await page.locator('.hero-group').count(), 4)
  assert.ok((await page.locator('.hero-roll').boundingBox()).y < 900)
  await screenshot(page, '01-roster')

  await page.getByRole('button', { name: 'Axe', exact: true }).hover()
  assert.equal(await page.locator('.scan-name strong').textContent(), 'Axe')
  await screenshot(page, '02-hero-hover')
  const search = page.getByRole('textbox', { name: 'Найти героя' })
  await search.fill('Largo')
  assert.equal(await page.locator('.portrait').count(), 1)
  await startHero(page)
  await page.locator('.hero-tick').waitFor()
  await screenshot(page, '03-hero-roll', true)
  const winner = await page.locator('.hero-winner').getAttribute('data-hero')
  await heading(page, 'Герой выбран')
  assert.equal(await page.locator('.hero-file').getAttribute('data-selected-hero'), winner)
  await screenshot(page, '04-hero-selected')

  await page.getByRole('button', { name: 'Зарандомить билд' }).click()
  await page.locator('.slot-spinning').last().waitFor()
  const buildExpected = await page.locator('.item-strip > div:last-child').evaluateAll(nodes => nodes.map(node => node.dataset.reelItem))
  assert.equal(buildExpected.length, 6)
  const strips = await page.locator('.item-strip').evaluateAll(nodes =>
    nodes.map(node => [...node.children].map(card => card.dataset.reelItem)))
  for (const [slot, strip] of strips.entries()) {
    for (const id of strip) {
      const item = byItem.get(id)
      assert.ok(item?.eligible && !item.component && !item.consumable)
      if (slot < 4) assert.ok(item.categories.includes(['boots', 'damage', 'damage', 'farm'][slot]))
      else assert.ok(item.randomSlot && item.cost >= 2000 && item.cost <= 6000)
      for (const [position, winner] of buildExpected.entries()) {
        if (position === slot) continue
        assert.notEqual(winner, id)
        assert.ok(!item.incompatible.includes(byItem.get(winner).key))
      }
    }
  }
  assert.ok(await page.getByRole('button', { name: 'Собираем билд…' }).isDisabled())
  await screenshot(page, '05-item-roulette', true)
  await page.locator('.slot-filled').last().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.slot-filled').length === 6)
  assert.deepEqual(await selectedItems(page), buildExpected)
  assert.equal(await page.getByTestId('role-result').count(), 0)
  await screenshot(page, '06-inventory')
  const expectedCost = buildExpected.reduce((total, id) => total + byItem.get(id).cost, 0)
  assert.equal(+(await page.locator('.build-total strong').textContent()).replace(/\D/g, ''), expectedCost)

  await page.getByRole('button', { name: 'Зарандомить роль' }).click()
  const expectedRole = await page.locator('.role-card').last().getAttribute('data-position')
  await screenshot(page, '07-role-roulette', true)
  const chosenRole = page.getByTestId('role-result')
  assert.equal(await chosenRole.getAttribute('data-position'), expectedRole)
  await screenshot(page, '08-role-result')
  await heading(page, 'Ты готов к матчу')
  assert.deepEqual(await selectedItems(page), buildExpected)
  await screenshot(page, '09-match-ready')

  await page.getByRole('button', { name: 'Копировать результат' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.match(copied, /СЛАДКИЙ РАНДОМ/)
  assert.match(copied, new RegExp(`Позиция ${expectedRole}`))
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить билд' }).click()
  const download = await downloadEvent
  assert.match(download.suggestedFilename(), /^sladki-random-.*\.png$/)
  const png = await readFile(await download.path())
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16), 1200)
  await download.saveAs(`${screenshotDir}/build-export.png`)

  await page.getByRole('button', { name: 'Переролл роли' }).click()
  await heading(page, 'Ты готов к матчу')
  assert.deepEqual(await selectedItems(page), buildExpected)
  assert.equal(await page.locator('.hero-file').getAttribute('data-selected-hero'), winner)
  const keptRole = await chosenRole.getAttribute('data-position')
  await page.getByRole('button', { name: 'Переролл билда' }).click()
  await heading(page, 'Ты готов к матчу')
  assert.equal(await chosenRole.getAttribute('data-position'), keptRole)
  assert.equal(await page.locator('.hero-file').getAttribute('data-selected-hero'), winner)

  await page.getByRole('button', { name: 'Настройки' }).click()
  await page.getByLabel('Скорость рулеток').selectOption('fast')
  await page.getByLabel('Интенсивность фона').selectOption('low')
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Настройки' }).click()
  assert.equal(await page.getByLabel('Скорость рулеток').inputValue(), 'fast')
  assert.equal(await page.getByLabel('Интенсивность фона').inputValue(), 'low')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'История', exact: true }).click()
  assert.equal(await page.locator('.history-entry').count(), 3)
  await page.locator('.history-entry').last().click()
  await heading(page, 'Ты готов к матчу')
  assert.deepEqual(await selectedItems(page), buildExpected)
  await page.getByRole('button', { name: 'Выбрать другого героя' }).click()
  assert.equal(await page.getByTestId('role-result').count(), 0)
  await startHero(page)
  await page.getByRole('button', { name: 'Новый рандом' }).click()
  await page.waitForTimeout(3000)
  await heading(page, 'Сладкий рандом')
  assert.equal(errors.length, 0, errors.join('\n'))
  await context.close()

  const preparedSizes = [[320, 568], [430, 932], [2560, 1440], [1920, 1080], [1600, 900], [1440, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844], [360, 800]]
  const hero = snapshot.heroes.find(hero => hero.key === 'keeper_of_the_light')
  const layoutItems = ['travel_boots_2', 'monkey_king_bar', 'silver_edge', 'radiance', 'ultimate_scepter', 'heavens_halberd']
    .map(key => snapshot.items.find(item => item.key === key))
  const example = {
    hero: hero.id, role: 4, items: layoutItems.map(item => item.id),
    cost: layoutItems.reduce((sum, item) => sum + item.cost, 0), date: Date.now(),
  }
  for (const [width, height] of preparedSizes) {
    const mobile = width < 500
    const viewport = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' })
    await viewport.addInitScript(record => localStorage.setItem('sweet-history', JSON.stringify([record])), example)
    await viewport.goto(site)
    await heading(viewport, 'Сладкий рандом')
    await assertNoOverflow(viewport)
    assert.equal(await viewport.locator('.portrait').count(), snapshot.heroes.length)
    if (mobile) {
      const button = await viewport.locator('.hero-roll').boundingBox()
      assert.ok(button.y >= 0 && button.y + button.height <= height)
      if (width === 390) await screenshot(viewport, '10-mobile-roster')
    }
    await viewport.getByRole('button', { name: 'История', exact: true }).click()
    await viewport.locator('.history-entry').first().click()
    await heading(viewport, 'Ты готов к матчу')
    await viewport.evaluate(() => document.fonts.ready)
    await viewport.locator('.hero-still img').evaluate(image => image.decode())
    await assertMatchLayout(viewport)
    await screenshot(viewport, `match-${width}x${height}`)
    if (mobile) {
      await viewport.locator('.slot-filled').first().tap()
      await viewport.locator('.item-popover-open').waitFor()
      await viewport.getByRole('button', { name: 'Закрыть подсказку' }).filter({ visible: true }).click()
      assert.equal(await viewport.locator('.item-popover-open').count(), 0)
      await viewport.getByRole('button', { name: 'Выбрать другого героя' }).click()
      await viewport.getByRole('button', { name: 'Зарандомить героя', exact: true }).tap()
      assert.equal(await viewport.locator('.skip').count(),0)
      await heading(viewport, 'Герой выбран')
      await viewport.getByRole('button', { name: 'Зарандомить роль' }).tap()
      await viewport.getByRole('button', { name: 'Зарандомить билд' }).tap()
      await heading(viewport, 'Ты готов к матчу')
      await viewport.locator('.hero-still img').evaluate(image => image.decode())
      await assertMatchLayout(viewport)
    }
    console.log(`Прошёл: ${width}×${height}`)
    await viewport.close()
  }
  console.log('Рулетки, история, повторный рандом, буфер обмена, PNG и адаптивность проверены.')
} finally {
  await browser.close()
}
