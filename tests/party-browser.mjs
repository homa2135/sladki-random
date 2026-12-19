import { chromium } from 'playwright'
import { access, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { serve } from '../apps/server/index.ts'
import { items, validateBuild } from '../src/model.ts'
import { HttpClient } from './http-client.mjs'
const base = process.env.TEST_URL || 'http://127.0.0.1:3000/'
const server = serve({ host: '127.0.0.1', port: 0, origins: [new URL(base).origin] })
await once(server.server, 'listening')
const host = 'http://127.0.0.1:' + server.server.address().port + '/api/party'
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
let expectedAborts = 0
for (const p of [a, b]) {
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text(), url = message.location().url
    // Offline recovery is deliberate; optional Steam videos may be unavailable
    // in the sandbox. Application errors and missing same-origin assets are not ignored.
    if (text.includes('ERR_INTERNET_DISCONNECTED')) return
    if (expectedAborts > 0 && text.includes('ERR_FAILED')) {
      expectedAborts--
      return
    }
    if (url.startsWith('https://cdn.fastly.steamstatic.com/') && text.includes('Failed to load resource')) return
    errors.push(text)
  })
}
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
  const box = a.getByLabel('Адрес HTTP-сервера')
  if (!(await box.isVisible())) await a.locator('summary').filter({ hasText: 'Сервер пати' }).click()
  await box.fill(host)
  await a.getByLabel('Название пати').fill('Вечерний стак')
  await a.screenshot({ path: dir + '/entry.png' })
  let dropCreate = true, processedCreate = false
  await a.route('**/api/party/command', async (route) => {
    const type = route.request().postDataJSON()?.command?.type
    if (dropCreate && type === 'party.create') {
      dropCreate = false
      const response = await route.fetch()
      processedCreate = response.ok()
      await response.body()
      expectedAborts++
      await route.abort('failed')
      return
    }
    await route.continue()
  })
  await button(a, 'Создать пати').click()
  await a.locator('.room-code').waitFor()
  assert.equal(processedCreate, true, 'the first create reached the server before its response was dropped')
  await a.unroute('**/api/party/command')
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
    ['Зарандомить героев', '.party-grid.rolling .track-one'],
    ['Зарандомить позиции', '.party-role.rolling'],
    ['Зарандомить билды', '.party-inventory .rolling'],
  ]) {
    const builds = name.includes('билды')
    if (builds) {
      await b.emulateMedia({ reducedMotion: 'reduce' })
      await b.waitForFunction(() => document.querySelector('.app')?.classList.contains('reduce-motion'))
    }
    await button(a, name).click()
    await Promise.all([a, b].map((p) => p.locator(signal).first().waitFor()))
    const styled = name.includes('героев') ? a.locator('.party-grid') : a.locator(signal).first()
    assert.match(await styled.evaluate((node) => node.style.getPropertyValue('--drum-y')), /%$/, 'server-phase drum offset')
    if (builds) {
      assert.equal(await b.locator(signal).count(), 12)
      assert.equal(await b.locator('.party-inventory .rolling .rolling-art').first().evaluate((node) => getComputedStyle(node).transform), 'none')
      await b.screenshot({ path: dir + '/rolling.png' })
    }
    await a.waitForFunction(() => !document.querySelector('.party-toolbar .primary')?.disabled)
    if (builds) {
      await a.locator('.party-player.result-landed').first().waitFor()
      assert.equal(await button(a, name).isEnabled(), true, 'landing must not extend the round lock')
      await a.screenshot({ path: dir + '/landing.png' })
      await a.waitForFunction(() => !document.querySelector('.result-landed'))
      await b.emulateMedia({ reducedMotion: 'no-preference' })
      await b.waitForFunction(() => !document.querySelector('.app')?.classList.contains('reduce-motion'))
    }
  }
  await Promise.all([a, b].map((p) => p.getByRole('heading', { name: 'Пати готово к матчу' }).waitFor()))
  const previous = await snapshot(a)
  assert.deepEqual(previous, await snapshot(b))
  assert.notEqual(previous[0].hero, previous[1].hero)
  assert.notEqual(previous[0].role, previous[1].role)
  for (const member of previous)
    assert.ok(validateBuild(member.build.split(',').map((id) => items.find((i) => i.id === +id))))
  await a.screenshot({ path: dir + '/team.png', fullPage: true })
  await button(b, 'Перероллить свой билд').click()
  await b.locator('.party-inventory .rolling').first().waitFor()
  await b.reload()
  await b.getByRole('heading', { name: 'Пати готово к матчу' }).waitFor()
  assert.deepEqual((await snapshot(b))[0], previous[0])
  assert.deepEqual(await snapshot(a), await snapshot(b))
  await b.reload()
  await b.getByRole('heading', { name: 'Пати готово к матчу' }).waitFor()
  assert.equal(await b.locator('.result-landed').count(), 0, 'a restored finished round must not replay landing')
  await b.context().setOffline(true)
  await b.locator('.party-online').filter({ hasText: 'Связь потеряна' }).waitFor()
  await b.context().setOffline(false)
  await b.waitForFunction(() => document.querySelector('.party-online')?.textContent?.startsWith('На связи'))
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
  await button(b, 'Войти в пати').click()
  await a.waitForFunction(() => document.querySelectorAll('.party-player').length === 2)
  await button(b, 'Управление').click()
  await button(b, 'Выйти из пати').click()
  await a.locator('.party-seat').waitFor()
  await button(a, 'Управление').click()
  a.once('dialog', (d) => d.accept())
  await button(a, 'Закрыть комнату').click()
  await button(a, 'Создать пати').waitFor()

  const owners = [new HttpClient(host), new HttpClient(host)]
  try {
    await owners[0].command('party.create', { nickname: 'Owner A', name: 'Room A' })
    await owners[0].wait('session.ok')
    await owners[1].command('party.create', { nickname: 'Owner B', name: 'Room B' })
    await owners[1].wait('session.ok')
    const codeA = owners[0].auth.room, codeB = owners[1].auth.room
    const invitation = (code) => base + '#party/' + code + '?server=' + encodeURIComponent(host)
    await a.goto(invitation(codeA))
    await a.getByLabel('Ваш ник').fill('Switching guest')
    await button(a, 'Войти в пати').click()
    await a.locator('.room-code').waitFor()
    assert.equal((await a.locator('.room-code').innerText()).trim(), codeA)
    await a.evaluate(() => { location.hash = 'about' })
    await a.getByRole('heading', { name: 'Сделано из упрямства', exact: true }).waitFor()
    await a.evaluate(() => { location.hash = 'party' })
    await a.locator('.room-code').waitFor()
    assert.equal((await a.locator('.room-code').innerText()).trim(), codeA)
    await a.evaluate((hash) => { location.hash = hash }, new URL(invitation(codeB)).hash)
    await button(a, 'Войти в пати').waitFor()
    assert.equal(await a.getByLabel('Код комнаты').inputValue(), codeB)
    await button(a, 'Войти в пати').click()
    await a.locator('.room-code').waitFor()
    assert.equal((await a.locator('.room-code').innerText()).trim(), codeB)
    await owners[0].state((room) => room.members.length === 1)
    await owners[1].state((room) => room.members.length === 2)
  } finally {
    await Promise.all(owners.map((owner) => owner.command('party.close').catch(() => undefined)))
    await Promise.all(owners.map((owner) => owner.close()))
  }
  assert.deepEqual(errors, [])
  console.log(
    'Two independent browsers: lost-create retry, invite, ready, synchronized rounds, reroll, reload, offline recovery, export, mobile, pairing, leave/rejoin, close and invitation switching passed; console clean.',
  )
} finally {
  await browser.close()
  server.close()
  server.server.closeAllConnections()
}
