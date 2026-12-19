import assert from 'node:assert/strict'
import { access, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.TEST_URL || 'http://127.0.0.1:3000/'
const output = 'test-results/pages'
await mkdir(output, { recursive: true })
const executablePath = process.env.CHROMIUM_PATH || await access('/usr/bin/chromium').then(() => '/usr/bin/chromium', () => undefined)
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] })
const errors = []
const expected = {
  faq: 'Вопросы и ответы', about: 'Сделано из упрямства', guide: 'От хаоса к матчу',
  updates: 'Проект продолжает гореть', contacts: 'Связаться с кузнецом',
}
const quote = 'Однажды я попал в ЛП и решил отомстить Габену, создав этот сайт'

async function noOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow')
}
async function open(page, route) {
  await page.goto(base + '#' + route)
  await page.getByRole('heading', { name: expected[route], exact: true }).waitFor()
  await page.waitForTimeout(650)
  await noOverflow(page)
  assert.match(await page.title(), /Сладкий рандом/)
  assert.equal(await page.locator('.mode-nav [aria-current="page"]:visible').count(), 1, `current navigation for ${route}`)
  const invalid = await page.locator('a[href^="#"]').evaluateAll((links) => links.map((link) => link.getAttribute('href'))
    .filter((href) => !/^#(solo|party|challenges|faq|about|guide|updates|contacts|main-content)$/.test(href)))
  assert.deepEqual(invalid, [])
  const unnamed = await page.locator('button:visible').evaluateAll((buttons) => buttons.filter((button) =>
    !(button.getAttribute('aria-label') || button.getAttribute('title') || button.textContent.trim())).length)
  assert.equal(unnamed, 0)
}
async function countRevengeDraws(page) {
  await page.addInitScript(() => {
    window.__revengeDraws = 0
    const clear = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas?.classList.contains('revenge-canvas')) window.__revengeDraws++
      return clear.apply(this, args)
    }
  })
}
async function animationTime(locator) {
  return locator.evaluate((node) => node.getAnimations()[0]?.currentTime ?? null)
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await countRevengeDraws(page)

  await open(page, 'faq')
  assert.equal(await page.locator('.faq-item').count(), 9)
  await page.locator('.faq-item summary').first().click()
  await page.locator('.faq-item').first().locator('.faq-answer').waitFor({ state: 'visible' })
  await page.locator('.nav-more > summary').click()
  await page.locator('.nav-more-menu a[href="#updates"]').click()
  await page.getByRole('heading', { name: expected.updates, exact: true }).waitFor()
  assert.equal(await page.locator('.nav-more').evaluate((node) => node.open), false)

  await open(page, 'about')
  assert.equal(await page.getByText(quote, { exact: true }).textContent(), quote)
  const scene = page.locator('.revenge')
  await scene.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('.revenge')?.classList.contains('is-active'))
  await page.evaluate(() => { window.__revengeDraws = 0 })
  const drawStarted = Date.now()
  await page.waitForTimeout(5700)
  const drawFps = await page.evaluate((seconds) => window.__revengeDraws / seconds, (Date.now() - drawStarted) / 1000)
  assert.ok(drawFps >= 24 && drawFps <= 32, `desktop scene should sustain about 30 fps, got ${drawFps}`)
  assert.ok(await scene.locator('canvas').evaluate((canvas) => canvas.width > 0 && canvas.height > 0))
  assert.ok(+(await scene.locator('.revenge-smile').evaluate((node) => getComputedStyle(node).opacity)) > .2)
  const smileTime = await animationTime(scene.locator('.revenge-smile'))
  const flameTime = await animationTime(scene.locator('.revenge-flames i').first())
  const quoteTime = await animationTime(scene.locator('.revenge-quote > span').first())
  assert.equal(typeof smileTime, 'number', 'smile entrance is running')
  assert.equal(typeof flameTime, 'number', 'flame animation is running')
  assert.equal(typeof quoteTime, 'number', 'quote entrance is running')
  assert.equal(await scene.locator('.revenge-flames i').first().evaluate((node) => getComputedStyle(node).filter), 'none')
  await scene.screenshot({ path: output + '/revenge-desktop.png' })
  await page.setViewportSize({ width: 1440, height: 500 })
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(350)
  assert.equal(await scene.evaluate((node) => node.classList.contains('is-active')), false, 'canvas pauses off screen')
  assert.equal(await scene.evaluate((node) => node.classList.contains('is-seen')), true, 'entrance state survives leaving viewport')
  assert.equal(await scene.locator('.revenge-smile').evaluate((node) => getComputedStyle(node).animationPlayState), 'paused')
  assert.equal(await scene.locator('.revenge-flames i').first().evaluate((node) => getComputedStyle(node).animationPlayState), 'paused')
  await page.setViewportSize({ width: 1440, height: 960 })
  await scene.scrollIntoViewIfNeeded()
  await page.waitForTimeout(150)
  assert.equal(await scene.evaluate((node) => node.classList.contains('is-active')), true)
  // CSS pause/resume clears startTime in Chromium; currentTime is the continuity signal.
  assert.ok(await animationTime(scene.locator('.revenge-smile')) >= smileTime, 'smile must not restart on re-entry')
  assert.ok(await animationTime(scene.locator('.revenge-flames i').first()) >= flameTime, 'flames must resume without jerking')
  assert.ok(await animationTime(scene.locator('.revenge-quote > span').first()) >= quoteTime, 'quote must not restart on re-entry')

  await open(page, 'guide')
  assert.equal(await page.locator('.mechanics-table tbody tr').count(), 6)
  assert.equal(await page.locator('.role-guide article').count(), 5)
  assert.match(await page.locator('.connection-card').textContent(), /HTTP long-poll/)
  await open(page, 'updates')
  assert.equal(await page.locator('.update-entry').count(), 3)
  assert.match(await page.locator('.update-entry').first().textContent(), /HTTP long-poll/)
  await open(page, 'contacts')
  assert.equal(await page.locator('.contact-card h2').textContent(), 'Сладки — @Httrogl')
  assert.equal(await page.locator('.contact-links a').count(), 3)
  assert.equal(await page.locator('.contact-links a').first().getAttribute('href'), 'https://github.com/homa2135/sladki-random/issues')
  assert.ok(await page.locator('.contact-links a').evaluateAll((links) => links.every((link) => link.href.startsWith('https://'))))
  await page.screenshot({ path: output + '/contacts-desktop.png', fullPage: true })
  for (const route of ['faq', 'about', 'guide', 'contacts']) {
    await page.evaluate((next) => { location.hash = next }, route)
    await page.waitForTimeout(30)
  }
  await page.getByRole('heading', { name: expected.contacts, exact: true }).waitFor()
  await page.waitForTimeout(400)
  await context.close()

  for (const [effects, calm] of [['off', false], ['low', false], ['full', true]]) {
    const settingsContext = await browser.newContext({
      viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2,
    })
    const settingsPage = await settingsContext.newPage()
    settingsPage.on('pageerror', (error) => errors.push(error.message))
    await countRevengeDraws(settingsPage)
    await settingsPage.addInitScript((value) => {
      try { localStorage.setItem('sweet-settings', JSON.stringify(value)) } catch { /* storage can be unavailable */ }
    }, { effects, calm })
    await open(settingsPage, 'about')
    const settingsScene = settingsPage.locator('.revenge')
    await settingsScene.scrollIntoViewIfNeeded()
    await settingsPage.waitForFunction(() => document.querySelector('.revenge')?.classList.contains('is-seen'))
    await settingsPage.waitForTimeout(120)
    assert.equal(await settingsPage.locator('.app').evaluate((node, value) => node.classList.contains(`effects-${value}`), effects), true)
    assert.equal(await settingsPage.locator('.app').evaluate((node) => node.classList.contains('reduce-motion')), calm)
    if (effects === 'low') {
      await settingsPage.waitForFunction(() => document.querySelector('.revenge')?.classList.contains('is-active'))
      assert.equal(await settingsScene.locator('.revenge-flames i').nth(1).evaluate((node) => getComputedStyle(node).display), 'none')
      assert.ok(await settingsScene.locator('canvas').evaluate((canvas) =>
        canvas.width <= canvas.parentElement.getBoundingClientRect().width * 1.25 + 1), 'low effects caps canvas DPR')
      await settingsPage.evaluate(() => { window.__revengeDraws = 0 })
      await settingsPage.waitForTimeout(350)
      assert.ok(await settingsPage.evaluate(() => window.__revengeDraws > 0), 'low effects keeps a lightweight canvas')
    } else {
      assert.equal(await settingsScene.evaluate((node) => node.classList.contains('is-active')), false)
      assert.equal(await settingsScene.locator('.revenge-smile').evaluate((node) => getComputedStyle(node).animationName), 'none')
      assert.equal(await settingsScene.locator('.revenge-quote > span').first().evaluate((node) => getComputedStyle(node).opacity), '1')
      if (effects === 'off') assert.equal(await settingsScene.locator('.revenge-flames').evaluate((node) => getComputedStyle(node).display), 'none')
      await settingsPage.evaluate(() => { window.__revengeDraws = 0 })
      await settingsPage.waitForTimeout(300)
      assert.equal(await settingsPage.evaluate(() => window.__revengeDraws), 0, `${effects}/${calm} stops the canvas`)
    }
    await settingsContext.close()
  }

  const mobileMotion = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const movingMobile = await mobileMotion.newPage()
  movingMobile.on('pageerror', (error) => errors.push(error.message))
  await open(movingMobile, 'about')
  const mobileScene = movingMobile.locator('.revenge')
  await mobileScene.scrollIntoViewIfNeeded()
  await movingMobile.waitForFunction(() => document.querySelector('.revenge')?.classList.contains('is-active'))
  await movingMobile.waitForTimeout(1400)
  assert.ok(+(await mobileScene.locator('.revenge-smile').evaluate((node) => getComputedStyle(node).opacity)) > .2)
  assert.equal(await mobileScene.locator('.revenge-quote > span').first().evaluate((node) => getComputedStyle(node).opacity), '1')
  assert.equal(await mobileScene.locator('.revenge-flames i').first().evaluate((node) => getComputedStyle(node).animationPlayState), 'running')
  await noOverflow(movingMobile)
  await movingMobile.screenshot({ path: output + '/about-390-motion.png', fullPage: true })
  await mobileMotion.close()

  for (const width of [360, 390, 768]) {
    const mobile = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500, reducedMotion: 'reduce' })
    const small = await mobile.newPage()
    small.on('pageerror', (error) => errors.push(error.message))
    for (const route of Object.keys(expected)) {
      await open(small, route)
      if (route === 'about') {
        assert.equal(await small.locator('.revenge-smile').evaluate((node) => getComputedStyle(node).animationName), 'none')
        assert.ok(await small.locator('.revenge-canvas').evaluate((canvas) => {
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          for (let index = 3; index < data.length; index += 40) if (data[index] !== 0) return true
          return false
        }), 'reduced-motion scene still has a static frame')
        await small.screenshot({ path: `${output}/about-${width}.png`, fullPage: true })
      }
    }
    await open(small, 'faq')
    await small.locator('.nav-more > summary').click()
    const menu = await small.locator('.nav-more-menu').boundingBox()
    assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= width, `menu fits ${width}px`)
    await small.keyboard.press('Escape')
    assert.equal(await small.locator('.nav-more').evaluate((node) => node.open), false)
    await mobile.close()
    console.log(`Info pages and navigation passed at ${width}px`)
  }
  assert.deepEqual(errors, [])
  console.log('FAQ, story scene, guide, updates, contacts, rapid navigation, reduced motion and off-screen canvas pause passed; console clean.')
} finally {
  await browser.close()
}
