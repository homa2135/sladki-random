import { chromium } from 'playwright'
import { access, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { serve } from '../apps/server/index.ts'
import { items, validateBuild } from '../src/model.ts'
const base = process.env.TEST_URL || 'http://127.0.0.1:3000/'
const server = serve({ host: '127.0.0.1', port: 0, origins: [new URL(base).origin] })
await once(server.server, 'listening')
const host = 'ws://127.0.0.1:' + server.server.address().port + '/party'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (await access('/usr/bin/chromium').then(
      () => '/usr/bin/chromium',
      () => undefined,
    )),
  args: ['--no-sandbox'],
})
const dir = 'test-results/party'
await mkdir(dir, { recursive: true })
const contexts = await Promise.all(
  [0, 1].map(() =>
    browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
      viewport: { width: 1366, height: 900 },
    }),
  ),
)
const [a, b] = await Promise.all(contexts.map((c) => c.newPage()))
const errors = []
for (const p of [a, b]) p.on('pageerror', (err) => errors.push(err.message))
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function ready(page) {
  await page.waitForFunction(() => document.querySelectorAll('.party-player header .is-ready').length === 2)
}
async function snapshot(page) {
  return page
    .locator('.party-player')
    .evaluateAll((nodes) =>
      nodes.map((n) => ({
        member: n.dataset.member,
        hero: n.dataset.hero,
        role: n.dataset.role,
        build: n.dataset.build,
      })),
    )
}
try {
  await a.goto(base + '#party')
  await a.getByLabel('Ваш ник').fill('Луна')
  const box = a.getByLabel('Адрес WebSocket')
  if (!(await box.isVisible())) await a.locator('summary').filter({ hasText: 'Сервер пати' }).click()
  await box.fill(host)
  await a.getByLabel('Название пати').fill('Вечерний стак')
  await a.screenshot({ path: dir + '/entry.png' })
  await button(a, 'Создать пати').click()
  await a.locator('.room-code').waitFor()
  await button(a, 'Скопировать приглашение').click()
  const invitation = await a.evaluate(() => navigator.clipboard.readText())
  assert.ok(invitation.includes('#party/'))
  await b.goto(invitation)
  await b.getByLabel('Ваш ник').fill('Тайд')
  await button(b, 'Войти в пати').click()
  await a.waitForFunction(() => document.querySelectorAll('.party-player').length === 2)
  await Promise.all([button(a, 'Я готов').click(), button(b, 'Я готов').click()])
  await ready(a)
  for (const [name, signal] of [
    ['Зарандомить героев', '.party-grid .track-one'],
    ['Зарандомить позиции', '.party-role.rolling'],
    ['Зарандомить билды', '.party-inventory .rolling'],
  ]) {
    await button(a, name).click()
    await Promise.all([a, b].map((p) => p.locator(signal).first().waitFor()))
    if (name.includes('героев')) {
      assert.ok(await a.evaluate(()=>[...document.querySelectorAll('.party-player .party-hero h3')].every((label,i)=>
        label.textContent===document.querySelector(i?'.track-two':'.track-one')?.title)))
    }
    if (name.includes('билды')) {
      assert.equal(await b.locator('.party-player footer b').count(),0)
      assert.equal(await b.locator(signal).count(), 12)
      await b.screenshot({ path: dir + '/rolling.png' })
    }
    await a.waitForFunction(() => !document.querySelector('.party-toolbar .primary')?.disabled)
  }
  await Promise.all([a, b].map((p) => p.getByRole('heading', { name: 'Пати готово к матчу' }).waitFor()))
  const previous = await snapshot(a)
  assert.deepEqual(previous, await snapshot(b))
  assert.notEqual(previous[0].hero, previous[1].hero)
  assert.notEqual(previous[0].role, previous[1].role)
  for (const member of previous)
    assert.ok(validateBuild(member.build.split(',').map((id) => items.find((i) => i.id === +id))))
  await a.screenshot({ path: dir + '/team.png', fullPage: true })
  // One observer can turn motion off without changing the other player's clock.
  await a.emulateMedia({ reducedMotion: 'reduce' })
  await a.locator('.reduce-motion').waitFor()
  await button(b, 'Перероллить свой билд').click()
  await b.locator('.party-inventory .rolling').first().waitFor()
  const stillSlots = a.locator('.party-inventory .rolling .art-blend img:first-child')
  await stillSlots.last().waitFor()
  const sources = () => stillSlots.evaluateAll(images => images.map(img => img.src))
  await a.waitForTimeout(150)
  const initial = await sources()
  assert.equal(initial.length, 6)
  await a.waitForTimeout(550)
  assert.deepEqual(await sources(), initial)
  await b.reload()
  await b.getByRole('heading', { name: 'Пати готово к матчу' }).waitFor()
  assert.deepEqual((await snapshot(b))[0], previous[0])
  assert.deepEqual(await snapshot(a), await snapshot(b))
  await button(a, 'Скопировать результаты пати').click()
  assert.match(await a.evaluate(() => navigator.clipboard.readText()), /Тайд/)
  const save = a.waitForEvent('download')
  await button(a, 'Сохранить общий результат').click()
  assert.match((await save).suggestedFilename(), /\.txt$/)
  await b.setViewportSize({ width: 390, height: 844 })
  await b.screenshot({ path: dir + '/mobile.png', fullPage: true })
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button(b, 'Перейти к испытаниям').click()
  await b.getByLabel('Активировать испытания').click()
  await b.waitForFunction(() => document.querySelector('.challenge-panel input')?.checked)
  await button(b, 'Подключить Sweet Client').click()
  await b.locator('.pair-controls strong').waitFor()
  assert.match(await b.locator('.pair-controls strong').innerText(), /^[A-Z2-9]{10}$/)
  await b.getByRole('link', { name: 'Пати', exact: true }).click()
  await button(b, 'Управление').click()
  await button(b, 'Выйти из пати').click()
  await a.locator('.party-seat').waitFor()
  await button(a, 'Управление').click()
  a.once('dialog', (d) => d.accept())
  await button(a, 'Закрыть комнату').click()
  await button(a, 'Создать пати').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Two independent browsers: invite, ready, three synchronized rounds, both builds, self reroll, reconnect, export, mobile, pairing code, leave and close passed.',
  )
} finally {
  await browser.close()
  server.close()
}
