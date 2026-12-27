import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const site = process.env.TEST_URL ?? 'http://localhost:3000/'
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args:['--no-sandbox']})
const dir = 'test-results/revenge'
await mkdir(dir,{recursive:true})
try {
  const page = await browser.newPage({viewport:{width:1366,height:768}})
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if(m.type()==='error') errors.push(m.text()) })
  await page.addInitScript(()=>{
    window.framesDrawn = 0
    const clear = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function(...args){
      if(this.canvas.closest('.revenge')) window.framesDrawn++
      return clear.apply(this,args)
    }
  })
  const frames = () => page.evaluate(()=>window.framesDrawn)
  const scene = page.locator('.revenge')
  const last = page.locator('.revenge-quote span').last()
  const settled = () => page.waitForFunction(()=>getComputedStyle(document.querySelector('.revenge-caption')).opacity==='1')
  const stop = async()=>{
    const n = await frames()
    await page.waitForTimeout(300)
    assert.equal(await frames(),n)
  }
  await page.goto(site)
  await page.locator('.hero-roll').waitFor()
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('revenge.webp'))),false)
  await page.locator('a[href="#about"]').click()
  await page.locator('.revenge.is-active').waitFor()
  assert.equal(await page.locator('blockquote').textContent(),'Однажды я попал в ЛП и решил отомстить Габену, создав этот сайт')
  assert.equal(await last.evaluate(el=>getComputedStyle(el).opacity),'0')
  const start = await frames()
  const begin = Date.now()
  await settled()
  const fps = ((await frames())-start)*1000/(Date.now()-begin)
  console.log('Scene fps',fps.toFixed(1))
  assert.ok(fps>10 && fps<33)
  await page.getByTitle('Приостановить сцену').click()
  await stop()
  for(const [width,height] of [[320,568],[360,800],[390,844],[430,932],[760,920],[761,900],[768,1024],[1024,768],[1366,768],[1440,900],[1920,1080],[2560,1440]]){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await scene.evaluate(el=>{
      const r=el.getBoundingClientRect()
      return document.documentElement.scrollWidth<=innerWidth &&
        [...el.querySelectorAll('h2,blockquote span,p,button')].every(node=>{
          const rect=node.getBoundingClientRect()
          return rect.left>=r.left && rect.right<=r.right && rect.top>=r.top && rect.bottom<=r.bottom && node.scrollWidth<=node.clientWidth+1
        })
    }),String(width))
    if([320,390,768,1366].includes(width)) await page.screenshot({path:dir+'/'+width+'.png'})
  }
  await page.setViewportSize({width:1366,height:768})
  await page.getByTitle('Повторить сцену').click()
  await page.locator('.revenge.is-active').waitFor()
  assert.equal(await last.evaluate(el=>getComputedStyle(el).opacity),'0')
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight))
  await page.locator('.revenge.is-active').waitFor({state:'detached'})
  await stop()
  await scene.scrollIntoViewIfNeeded()
  await page.locator('.revenge.is-active').waitFor()
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.locator('.revenge.still').waitFor()
  await settled()
  assert.equal(await scene.locator('canvas').count(),0)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.locator('.revenge.is-active').waitFor()
  await page.getByRole('button',{name:'Настройки'}).click()
  await page.getByLabel('Интенсивность фона').selectOption('off')
  await page.locator('.revenge.still').waitFor()
  await settled()
  await page.getByLabel('Интенсивность фона').selectOption('low')
  await page.keyboard.press('Escape')
  await page.locator('.revenge.is-active').waitFor()
  await page.locator('a[href="#solo"]').first().click()
  await scene.waitFor({state:'detached'})
  await stop()
  assert.deepEqual(errors,[])
  console.log('Replay, pause, viewport, motion preferences, cleanup and console passed')
} finally { await browser.close() }
