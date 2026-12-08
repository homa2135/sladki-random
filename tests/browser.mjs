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

async function screenshot(page, file) {
  await page.screenshot({ path: `${screenshotDir}/${file}.png`, fullPage: true })
}

async function heading(page, text) {
  await page.getByRole('heading', { name: text, exact: true }).waitFor()
}

async function assertNoOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow')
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
  await screenshot(page, '03-hero-roll')
  const winner = await page.locator('.hero-winner').getAttribute('data-hero')
  await heading(page, 'Герой выбран')
  assert.equal(await page.locator('.hero-file').getAttribute('data-selected-hero'), winner)
  await screenshot(page, '04-hero-selected')

  await page.getByRole('button', { name: 'Зарандомить билд' }).click()
  await page.locator('.slot-spinning').last().waitFor()
  const buildExpected = await page.locator('.item-strip > div:last-child').evaluateAll(nodes => nodes.map(node => node.dataset.reelItem))
  assert.equal(buildExpected.length, 6)
  assert.ok(await page.getByRole('button', { name: 'Собираем билд…' }).isDisabled())
  await screenshot(page, '05-item-roulette')
  await page.locator('.slot-filled').last().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.slot-filled').length === 6)
  assert.deepEqual(await selectedItems(page), buildExpected)
  assert.equal(await page.getByTestId('role-result').count(), 0)
  await screenshot(page, '06-inventory')
  const expectedCost = buildExpected.reduce((total, id) => total + byItem.get(id).cost, 0)
  assert.equal(+(await page.locator('.build-total strong').textContent()).replace(/\D/g, ''), expectedCost)

  await page.getByRole('button', { name: 'Зарандомить роль' }).click()
  const expectedRole = await page.locator('.role-card').last().getAttribute('data-position')
  await screenshot(page, '07-role-roulette')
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
  await page.getByRole('button', { name: 'Зарандомить всё заново' }).click()
  assert.equal(await page.getByTestId('role-result').count(), 0)
  await startHero(page)
  await page.getByRole('button', { name: 'Новый рандом' }).click()
  await page.waitForTimeout(3000)
  await heading(page, 'Сладкий рандом')
  assert.equal(errors.length, 0, errors.join('\n'))
  await context.close()

  for (const [width, height] of [[1920,1080],[1440,900],[1366,768],[768,1024],[390,844],[360,800]]) {
    const mobile = width < 500
    const viewport = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' })
    await viewport.goto(site)
    await heading(viewport, 'Сладкий рандом')
    await assertNoOverflow(viewport)
    assert.equal(await viewport.locator('.portrait').count(), snapshot.heroes.length)
    if (mobile) {
      const button = await viewport.locator('.hero-roll').boundingBox()
      assert.ok(button.y >= 0 && button.y + button.height <= height)
      if (width === 390) await screenshot(viewport, '10-mobile-roster')
      await startHero(viewport)
      await heading(viewport, 'Герой выбран')
      await viewport.getByRole('button', { name: 'Зарандомить роль' }).tap()
      await viewport.getByRole('button', { name: 'Зарандомить билд' }).tap()
      await heading(viewport, 'Ты готов к матчу')
      await assertNoOverflow(viewport)
      const slots = await viewport.locator('.slot-art').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top))
      assert.ok(slots[0] === slots[1] && slots[1] === slots[2] && slots[3] === slots[4] && slots[4] === slots[5] && slots[0] < slots[3])
      const first = viewport.locator('.slot-filled').first()
      await first.tap()
      await viewport.locator('.item-popover-open').waitFor()
      await viewport.getByRole('button', { name: 'Закрыть подсказку' }).filter({ visible: true }).click()
      assert.equal(await viewport.locator('.item-popover-open').count(), 0)
      if (width === 390) await screenshot(viewport, '11-mobile-match')
    }
    console.log(`Прошёл: ${width}×${height}`)
    await viewport.close()
  }
  console.log('Рулетки, история, повторный рандом, буфер обмена, PNG и адаптивность проверены.')
} finally {
  await browser.close()
}
